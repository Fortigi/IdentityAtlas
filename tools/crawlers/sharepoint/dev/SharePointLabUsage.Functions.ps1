<#
.SYNOPSIS
  The pure part of the SharePoint usage simulator (Invoke-SharePointLabUsage.ps1): which
  persona does what on a given day, and whether the usage plan still fits the lab plan.
  No network, so it is unit-tested (test/unit/SharePointLabUsage.Tests.ps1).
#>

$script:LabUsageVerbs = @('read', 'edit', 'create', 'post', 'comment')

# A number in [0, 1) that is the same for the same day, persona and action. A re-run on the
# same day therefore repeats the same choices instead of adding a second day's worth.
function Get-LabUsageRoll {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Date, [Parameter(Mandatory)][string]$Upn, [Parameter(Mandatory)][string]$ActionKey)
    $bytes = [System.Text.Encoding]::UTF8.GetBytes("$Date|$($Upn.ToLowerInvariant())|$ActionKey")
    $hash = [System.Security.Cryptography.SHA256]::HashData($bytes)
    return [System.BitConverter]::ToUInt32($hash, 0) / 4294967296.0
}

# The key an action is rolled under: what it does and where, not its position in the list,
# so reordering the plan does not reshuffle the days.
function Get-LabUsageActionKey {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Action)
    # A file-share plan says share / folder where a SharePoint plan says site / list.
    return "$($Action.do)|$($Action.site ?? $Action.share)|$($Action.list ?? $Action.folder)"
}

# The actions that happen on one day: each persona's own actions plus the ones everybody has,
# each kept when its roll is below its chance.
function Get-LabUsageActions {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Plan, [Parameter(Mandatory)][string]$Date, [string[]]$Only = @())
    $shared = @(if ($Plan.everyone) { $Plan.everyone.actions })
    foreach ($persona in @($Plan.personas)) {
        $who = $persona.upn ?? $persona.who
        if ($Only.Count -gt 0 -and $who -notin $Only) { continue }
        foreach ($action in @(@($persona.actions) + $shared | Where-Object { $_ })) {
            $chance = if ($null -ne $action.chance) { [double]$action.chance } else { 1.0 }
            $roll = Get-LabUsageRoll -Date $Date -Upn $who -ActionKey (Get-LabUsageActionKey -Action $action)
            if ($roll -ge $chance) { continue }
            [pscustomobject]@{
                upn = $who; do = $action.do; site = $action.site; list = $action.list; action = $action
                count = if ($action.count) { [int]$action.count } else { 1 }
            }
        }
    }
}

# What is wrong with a usage plan, given the lab plan it runs against. Empty = fine.
# The idle entries are a promise ("nobody uses this"), so an action that breaks one is an error.
function Test-LabUsagePlan {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Plan, [Parameter(Mandatory)]$LabPlan)
    $errors = [System.Collections.Generic.List[string]]::new()
    $lists = @{}
    foreach ($site in @($LabPlan.sites)) { $lists[$site.url] = @(@($site.lists) | ForEach-Object { $_.title }) }
    $idle = @(@($Plan.idle) | ForEach-Object { $_.what })
    $seen = @{}

    $owners = @(@($Plan.personas) | ForEach-Object { , @($_.upn, $_.actions) }) + , @('everyone', $(if ($Plan.everyone) { $Plan.everyone.actions }))
    foreach ($entry in $owners) {
        $who = $entry[0]
        if ($who -ne 'everyone') {
            if ($seen.ContainsKey($who)) { $errors.Add("$who is listed twice") }
            $seen[$who] = $true
            if ($who -in $idle -and @($entry[1] | Where-Object { $_ }).Count -gt 0) { $errors.Add("$who is idle but has actions") }
        }
        foreach ($action in @($entry[1] | Where-Object { $_ })) {
            $at = "$who $($action.do) $($action.site)"
            if ($action.do -notin $script:LabUsageVerbs) { $errors.Add("${at}: unknown action '$($action.do)'"); continue }
            if (-not $lists.ContainsKey($action.site)) { $errors.Add("${at}: no such site in the lab plan"); continue }
            if ($action.site -in $idle) { $errors.Add("${at}: the site is listed as idle") }
            $needsList = $action.do -in 'read', 'edit', 'create'
            if ($needsList -and $action.list -notin $lists[$action.site]) { $errors.Add("${at}: no list '$($action.list)' on that site") }
            if (-not $needsList -and $action.list) { $errors.Add("${at}: '$($action.do)' takes no list") }
            if ($null -ne $action.chance -and ([double]$action.chance -le 0 -or [double]$action.chance -gt 1)) { $errors.Add("${at}: chance must be above 0 and at most 1") }
        }
    }
    return $errors.ToArray()
}

# "tessa.jacobs@iidemos.com" -> "tj".
function Get-LabUsageInitials {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Upn)
    $parts = @($Upn.Split('@')[0].Split('.', [System.StringSplitOptions]::RemoveEmptyEntries))
    return (-join ($parts | ForEach-Object { $_.Substring(0, 1) })).ToLowerInvariant()
}

# The name of a file a persona adds on a day. One per persona, list and day, so a re-run
# overwrites it instead of piling up files.
function Get-LabUsageFileName {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Date, [Parameter(Mandatory)][string]$Upn, [Parameter(Mandatory)][string]$List)
    return "$Date $List note ($(Get-LabUsageInitials -Upn $Upn)).txt"
}

# Whether an edit can append a line (text) or has to store the same bytes again (anything else:
# appending to a .docx or .pdf would corrupt it; storing it again still makes a new version).
function Test-LabUsageTextFile {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Name)
    return [System.IO.Path]::GetExtension($Name).ToLowerInvariant() -in '.txt', '.md', '.csv'
}

# SharePoint REST wants a server-relative path inside single quotes: quotes doubled, then URL-encoded.
function ConvertTo-LabUsagePathLiteral {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Path)
    return [uri]::EscapeDataString($Path.Replace("'", "''"))
}
