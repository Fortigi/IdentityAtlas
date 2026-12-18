<#
.SYNOPSIS
  Make one day of SharePoint usage in the lab tenant: sign in as each persona of
  lab-usage-plan.json and read, edit and add files, post news and comment, as that persona.

.DESCRIPTION
  Identity Atlas can only collect usage that happened. This script makes it happen, with the
  real accounts, so the tenant's audit log, sign-in log, usage reports and "modified by"
  fields carry who did what. Run it once a day (or a few times a week) to build up a history.

  Which persona does what is decided per day (Get-LabUsageActions): the same day gives the
  same choices, so a second run on one day repeats them instead of doubling the day.

  Every run writes what it did to <StatePath>\runs\<date>.json. That file is the ground
  truth to hold next to what the crawler collected.

  Needs, once (see README.md, "Usage"):
    * the personas licensed for SharePoint, all with the password in <StatePath>\persona-password.txt;
    * a public-client app registration with the delegated SharePoint permission AllSites.Write,
      consented for the tenant; its application id in <StatePath>\app-id.txt.
  The accounts must be able to sign in with a password alone (no MFA): a lab, not production.

.EXAMPLE
  ./Invoke-SharePointLabUsage.ps1 -TenantId <tenant guid> -DryRun      # what today would do
  ./Invoke-SharePointLabUsage.ps1 -TenantId <tenant guid>
  ./Invoke-SharePointLabUsage.ps1 -TenantId <tenant guid> -Only tessa.jacobs@iidemos.com
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$TenantId,
    [string]$PlanPath = (Join-Path $PSScriptRoot 'lab-usage-plan.json'),
    [string]$LabPlanPath = (Join-Path $PSScriptRoot 'lab-plan.json'),
    [string]$StatePath = (Join-Path $HOME '.identityatlas-lab' 'usage'),
    [string]$ClientId,
    [string]$Date = ([datetime]::UtcNow.ToString('yyyy-MM-dd')),
    [string[]]$Only = @(),
    [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'SharePointLabUsage.Functions.ps1')

$plan = Get-Content -LiteralPath $PlanPath -Raw | ConvertFrom-Json
$labPlan = Get-Content -LiteralPath $LabPlanPath -Raw | ConvertFrom-Json
$planErrors = @(Test-LabUsagePlan -Plan $plan -LabPlan $labPlan)
if ($planErrors.Count -gt 0) { throw "lab-usage-plan.json does not fit lab-plan.json:`n  $($planErrors -join "`n  ")" }

$root = "https://$($plan.tenantName).sharepoint.com"
$actions = @(Get-LabUsageActions -Plan $plan -Date $Date -Only $Only)
if ($DryRun) {
    $actions | Format-Table upn, do, site, list, count -AutoSize
    Write-Host "$($actions.Count) actions by $(@($actions.upn | Select-Object -Unique).Count) personas on $Date (dry run, nothing done)."
    return
}

if (-not $ClientId) { $ClientId = (Get-Content -LiteralPath (Join-Path $StatePath 'app-id.txt') -Raw).Trim() }
$password = (Get-Content -LiteralPath (Join-Path $StatePath 'persona-password.txt') -Raw).Trim()
$done = [System.Collections.Generic.List[object]]::new()
$failed = [System.Collections.Generic.List[object]]::new()

function Get-PersonaToken {
    param([string]$Tenant, [string]$Upn)
    $body = @{ grant_type = 'password'; client_id = $ClientId; scope = "$root/AllSites.Write"; username = $Upn; password = $password }
    return (Invoke-RestMethod -Method POST -Uri "https://login.microsoftonline.com/$Tenant/oauth2/v2.0/token" -Body $body).access_token
}

function Invoke-Spo {
    param([string]$Token, [string]$Method = 'GET', [string]$Url, $Body, [string]$ContentType = 'application/json;odata=nometadata', [switch]$Raw)
    $headers = @{ Authorization = "Bearer $Token"; Accept = 'application/json;odata=nometadata' }
    $params = @{ Method = $Method; Uri = $Url; Headers = $headers }
    if ($null -ne $Body) { $params.Body = $Body; $params.ContentType = $ContentType }
    if ($Raw) { return , ([byte[]](Invoke-WebRequest @params).RawContentStream.ToArray()) }
    $result = Invoke-RestMethod @params
    # SharePoint answers a list item with both "Id" and "ID". PowerShell cannot turn that into
    # an object and hands back the raw text; read it as a hashtable instead.
    if ($result -is [string] -and $result.TrimStart().StartsWith('{')) { return ($result | ConvertFrom-Json -AsHashtable) }
    return $result
}

function Get-ListFiles {
    param([string]$Token, [string]$Site, [string]$List)
    $title = $List.Replace("'", "''")
    $url = "$root$Site/_api/web/lists/getbytitle('$title')/items?`$select=FileRef,FileLeafRef,FSObjType&`$filter=FSObjType eq 0&`$top=200"
    return @((Invoke-Spo -Token $Token -Url $url).value)
}

function Get-ListFolder {
    param([string]$Token, [string]$Site, [string]$List)
    $title = $List.Replace("'", "''")
    return (Invoke-Spo -Token $Token -Url "$root$Site/_api/web/lists/getbytitle('$title')/RootFolder?`$select=ServerRelativeUrl").ServerRelativeUrl
}

function Read-SpoFile {
    param([string]$Token, [string]$Site, [string]$FileRef)
    return Invoke-Spo -Token $Token -Raw -Url "$root$Site/_api/web/GetFileByServerRelativePath(decodedurl='$(ConvertTo-LabUsagePathLiteral $FileRef)')/`$value"
}

function Write-SpoFile {
    param([string]$Token, [string]$Site, [string]$Folder, [string]$Name, [byte[]]$Bytes)
    $url = "$root$Site/_api/web/GetFolderByServerRelativePath(decodedurl='$(ConvertTo-LabUsagePathLiteral $Folder)')/Files/AddUsingPath(decodedurl='$(ConvertTo-LabUsagePathLiteral $Name)',overwrite=true)"
    $null = Invoke-Spo -Token $Token -Method POST -Url $url -Body $Bytes -ContentType 'application/octet-stream'
}

# The files a persona touches on a day: a stable pick, so the same day touches the same files.
function Select-DayFiles {
    param([object[]]$Files, [string]$Upn, [string]$Key, [int]$Count)
    $rolled = foreach ($file in @($Files)) {
        [pscustomobject]@{ file = $file; roll = Get-LabUsageRoll -Date $Date -Upn $Upn -ActionKey "$Key|$($file.FileRef)" }
    }
    return @($rolled | Sort-Object roll | Select-Object -First $Count | ForEach-Object { $_.file })
}

function Invoke-UsageAction {
    param([string]$Token, $Action)
    $site = $Action.site
    $key = Get-LabUsageActionKey -Action $Action
    switch ($Action.do) {
        'read' {
            $files = Select-DayFiles -Files (Get-ListFiles -Token $Token -Site $site -List $Action.list) -Upn $Action.upn -Key $key -Count $Action.count
            foreach ($f in $files) { $null = Read-SpoFile -Token $Token -Site $site -FileRef $f.FileRef }
            return @($files.FileRef)
        }
        'edit' {
            $files = Select-DayFiles -Files (Get-ListFiles -Token $Token -Site $site -List $Action.list) -Upn $Action.upn -Key $key -Count $Action.count
            foreach ($f in $files) {
                [byte[]]$bytes = Read-SpoFile -Token $Token -Site $site -FileRef $f.FileRef
                # The lab's seeded files are empty, and an empty upload is refused: store a placeholder.
                if ($bytes.Length -eq 0) { $bytes = [System.Text.Encoding]::UTF8.GetBytes('placeholder') }
                if (Test-LabUsageTextFile -Name $f.FileLeafRef) {
                    $bytes = $bytes + [System.Text.Encoding]::UTF8.GetBytes("`n$Date reviewed by $($Action.upn)")
                }
                $folder = $f.FileRef.Substring(0, $f.FileRef.LastIndexOf('/'))
                Write-SpoFile -Token $Token -Site $site -Folder $folder -Name $f.FileLeafRef -Bytes $bytes
            }
            return @($files.FileRef)
        }
        'create' {
            # A plain list (not a document library) takes an item, not a file.
            $title = $Action.list.Replace("'", "''")
            $list = Invoke-Spo -Token $Token -Url "$root$site/_api/web/lists/getbytitle('$title')?`$select=BaseType"
            if ($list.BaseType -ne 1) {
                $item = Invoke-Spo -Token $Token -Method POST -Url "$root$site/_api/web/lists/getbytitle('$title')/items" -Body (@{ Title = "$Date note by $(Get-LabUsageInitials -Upn $Action.upn)" } | ConvertTo-Json)
                return @("item $($item.Id) in $($Action.list)")
            }
            $folder = Get-ListFolder -Token $Token -Site $site -List $Action.list
            $name = Get-LabUsageFileName -Date $Date -Upn $Action.upn -List $Action.list
            Write-SpoFile -Token $Token -Site $site -Folder $folder -Name $name -Bytes ([System.Text.Encoding]::UTF8.GetBytes("$Date note by $($Action.upn) in $($Action.list)."))
            return @("$folder/$name")
        }
        'post' {
            $title = "$Date update from $((Get-LabUsageInitials -Upn $Action.upn).ToUpperInvariant())"
            $page = Invoke-Spo -Token $Token -Method POST -Url "$root$site/_api/sitepages/pages" -Body (@{ PageLayoutType = 'Article'; Title = $title; PromotedState = 0 } | ConvertTo-Json)
            $null = Invoke-Spo -Token $Token -Method POST -Url "$root$site/_api/sitepages/pages($($page.Id))/PromoteToNews" -Body '{}'
            $null = Invoke-Spo -Token $Token -Method POST -Url "$root$site/_api/sitepages/pages($($page.Id))/Publish" -Body '{}'
            return @("news page $($page.Id): $title")
        }
        'comment' {
            $pages = Invoke-Spo -Token $Token -Method POST -Url "$root$site/_api/web/lists/EnsureSitePagesLibrary" -Body '{}'
            $newest = @((Invoke-Spo -Token $Token -Url "$root$site/_api/web/lists(guid'$($pages.Id)')/items?`$select=Id,PromotedState&`$filter=PromotedState eq 2&`$orderby=Id desc&`$top=1").value)
            if ($newest.Count -eq 0) { return @() }
            $null = Invoke-Spo -Token $Token -Method POST -Url "$root$site/_api/web/lists(guid'$($pages.Id)')/GetItemById($($newest[0].Id))/Comments" -Body (@{ text = 'Thanks for sharing.' } | ConvertTo-Json)
            return @("comment on news page $($newest[0].Id)")
        }
    }
}

# One persona's day: sign in, then each action, filed under done or failed.
function Invoke-PersonaDay {
    param([string]$Tenant, [string]$Upn, [object[]]$Actions)
    try { $token = Get-PersonaToken -Tenant $Tenant -Upn $Upn }
    catch {
        $failed.Add([pscustomobject]@{ upn = $Upn; do = 'sign-in'; error = "$($_.ErrorDetails.Message ?? $_.Exception.Message)" })
        Write-Warning "$Upn could not sign in; skipped."
        return
    }
    foreach ($action in $Actions) {
        try {
            $touched = @(Invoke-UsageAction -Token $token -Action $action)
            $done.Add([pscustomobject]@{ at = [datetime]::UtcNow.ToString('o'); upn = $Upn; do = $action.do; site = $action.site; list = $action.list; touched = $touched })
        }
        catch {
            $failed.Add([pscustomobject]@{ upn = $Upn; do = $action.do; site = $action.site; list = $action.list; error = "$($_.ErrorDetails.Message ?? $_.Exception.Message)" })
            Write-Warning "$Upn $($action.do) $($action.site) $($action.list) failed: $($_.Exception.Message)"
        }
    }
}

foreach ($group in ($actions | Group-Object upn)) { Invoke-PersonaDay -Tenant $TenantId -Upn $group.Name -Actions $group.Group }

$runs = Join-Path $StatePath 'runs'
$null = New-Item -ItemType Directory -Force -Path $runs
$log = Join-Path $runs "$Date.json"
$earlier = if (Test-Path -LiteralPath $log) { @((Get-Content -LiteralPath $log -Raw | ConvertFrom-Json).done) } else { @() }
@{ date = $Date; done = @($earlier) + $done.ToArray(); failed = $failed.ToArray() } | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $log -Encoding utf8
Write-Host "$($done.Count) actions done, $($failed.Count) failed. Log: $log"
