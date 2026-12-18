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

# One action of one persona on one day, or nothing when its roll is not below its chance.
function Get-LabUsageDayAction {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Date, [Parameter(Mandatory)][string]$Upn, [Parameter(Mandatory)]$Action)
    $chance = if ($null -ne $Action.chance) { [double]$Action.chance } else { 1.0 }
    $roll = Get-LabUsageRoll -Date $Date -Upn $Upn -ActionKey (Get-LabUsageActionKey -Action $Action)
    if ($roll -ge $chance) { return }
    [pscustomobject]@{
        upn = $Upn; do = $Action.do; site = $Action.site; list = $Action.list; action = $Action
        count = if ($Action.count) { [int]$Action.count } else { 1 }
    }
}

# The actions that happen on one day: each persona's own actions plus the ones everybody has,
# each kept when its roll is below its chance.
function Get-LabUsageActions {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Plan, [Parameter(Mandatory)][string]$Date, [string[]]$Only = @())
    $shared = @(if ($Plan.everyone) { $Plan.everyone.actions })
    $personas = @($Plan.personas) | Where-Object { $Only.Count -eq 0 -or ($_.upn ?? $_.who) -in $Only }
    foreach ($persona in $personas) {
        $who = $persona.upn ?? $persona.who
        foreach ($action in @(@($persona.actions) + $shared | Where-Object { $_ })) {
            Get-LabUsageDayAction -Date $Date -Upn $who -Action $action
        }
    }
}

# What is wrong with one action: its verb, its site, its list and its chance.
function Test-LabUsageAction {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Who, [Parameter(Mandatory)]$Action, [Parameter(Mandatory)][hashtable]$Lists, [string[]]$Idle = @())
    $at = "$Who $($Action.do) $($Action.site)"
    if ($Action.do -notin $script:LabUsageVerbs) { return "${at}: unknown action '$($Action.do)'" }
    if (-not $Lists.ContainsKey($Action.site)) { return "${at}: no such site in the lab plan" }
    if ($Action.site -in $Idle) { "${at}: the site is listed as idle" }
    $needsList = $Action.do -in 'read', 'edit', 'create'
    if ($needsList -and $Action.list -notin $Lists[$Action.site]) { "${at}: no list '$($Action.list)' on that site" }
    if (-not $needsList -and $Action.list) { "${at}: '$($Action.do)' takes no list" }
    $chanceGiven = $null -ne $Action.chance
    if ($chanceGiven -and ([double]$Action.chance -le 0 -or [double]$Action.chance -gt 1)) { "${at}: chance must be above 0 and at most 1" }
}

# What is wrong with a persona as such: listed twice, or idle and yet acting.
function Test-LabUsagePersona {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Who, $Actions, [Parameter(Mandatory)][hashtable]$Seen, [string[]]$Idle = @())
    if ($Seen.ContainsKey($Who)) { "$Who is listed twice" }
    $Seen[$Who] = $true
    if ($Who -in $Idle -and @($Actions | Where-Object { $_ }).Count -gt 0) { "$Who is idle but has actions" }
}

# What is wrong with one actor of the plan (a persona, or 'everyone'): itself and its actions.
function Test-LabUsageActor {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Who, $Actions, [Parameter(Mandatory)][hashtable]$Lists, [Parameter(Mandatory)][hashtable]$Seen, [string[]]$Idle = @())
    if ($Who -ne 'everyone') { Test-LabUsagePersona -Who $Who -Actions $Actions -Seen $Seen -Idle $Idle }
    foreach ($action in @($Actions | Where-Object { $_ })) { Test-LabUsageAction -Who $Who -Action $action -Lists $Lists -Idle $Idle }
}

# What is wrong with a usage plan, given the lab plan it runs against. Empty = fine.
# The idle entries are a promise ("nobody uses this"), so an action that breaks one is an error.
function Test-LabUsagePlan {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Plan, [Parameter(Mandatory)]$LabPlan)
    $lists = @{}
    foreach ($site in @($LabPlan.sites)) { $lists[$site.url] = @(@($site.lists) | ForEach-Object { $_.title }) }
    [string[]]$idle = @(@($Plan.idle) | ForEach-Object { $_.what })
    $seen = @{}

    $owners = @(@($Plan.personas) | ForEach-Object { , @($_.upn, $_.actions) }) + , @('everyone', $(if ($Plan.everyone) { $Plan.everyone.actions }))
    [string[]]$errors = @(foreach ($entry in $owners) { Test-LabUsageActor -Who $entry[0] -Actions $entry[1] -Lists $lists -Seen $seen -Idle $idle })
    return $errors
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
