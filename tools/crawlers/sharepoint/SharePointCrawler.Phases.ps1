<#
.SYNOPSIS
    Orchestration for the SharePoint Online crawler: read every site, resolve who the
    holders are, then write.

.DESCRIPTION
    READ first, WRITE second: every batch is a full sync scoped to this system, so a
    half-read tenant must never reach the ingest. A site that fails to read stops the
    run before anything is written.

    Dot-sourced into Start-SharePointCrawler.ps1's scope, so $ApiBaseUrl / $ApiKey /
    $JobId (read by the shared ingest helpers) resolve from the caller.
#>

function Read-SpoTenant {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Session, [Parameter(Mandatory)][hashtable]$Settings)
    Update-CrawlerProgress -Step 'Finding site collections' -Pct 5
    $plans = Get-SpoSitePlans -Session $Session -Settings $Settings
    Write-Host "  $($plans.Count) site collection(s) to read" -ForegroundColor Green
    $model = New-SpoModel -TenantId $Settings.tenantId
    $i = 0
    foreach ($p in $plans) {
        $i++
        Update-CrawlerProgress -Step "Reading site $i of $($plans.Count)" -Pct (5 + [int](55 * $i / [Math]::Max(1, $plans.Count)))
        $read = Read-SpoSite -Session $Session -Settings $Settings -SiteUrl $p.url -Include $p.include
        Add-SpoSiteToModel -Model $model -Read $read -IncludeLimitedAccess $Settings.includeLimitedAccess
        $only = if (@($p.include).Count) { " (only $($p.include -join ', '))" } else { '' }
        Write-Host "  $($p.url)$only — $($read.webs.Count) web(s)" -ForegroundColor Gray
    }

    return $model
}

# Which of the referenced Entra users / groups the directory crawler has loaded.
# RETURNS a HashSet of present ids, or $null when no directory data exists yet.
function Get-SpoDirectoryPresence {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, [Parameter(Mandatory)][string]$TenantId, [string[]]$Ids = @())
    if ($Ids.Count -eq 0) { return ,[System.Collections.Generic.HashSet[string]]::new() }
    $r = Invoke-IngestAPI -Endpoint 'ingest/principals-presence' -Body @{ tenantId = $TenantId; systemId = $SystemId; ids = $Ids }
    if (-not $r.crawlerDataAvailable) { return $null }
    # The comma keeps the set whole: a returned collection is unrolled otherwise.
    return ,[System.Collections.Generic.HashSet[string]]::new([string[]]@($r.present), [System.StringComparer]::OrdinalIgnoreCase)
}

# Stubs for the Entra users and groups the directory has not loaded: a stub asserts
# only that the objectId exists (and, for a group, what SharePoint calls it).
# RETURNS @{ users; groups }.
function Get-SpoDirectoryStubs {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Holders, $Present)
    $users = [System.Collections.Generic.List[object]]::new()
    $groups = [System.Collections.Generic.List[object]]::new()
    foreach ($id in $Holders.directoryIds.Keys) {
        if ($null -ne $Present -and $Present.Contains($id)) { continue }
        if ($Holders.directoryIds[$id] -eq 'User') { $users.Add(@{ id = $id; principalType = 'User' }) }
        else {
            $title = if ($Holders.groupTitles[$id]) { $Holders.groupTitles[$id] } else { $id }
            $groups.Add(@{ id = $id; displayName = $title; resourceType = 'Group'; extendedAttributes = @{ source = 'SharePoint'; notInDirectory = $true } })
        }
    }

    return @{ users = $users; groups = $groups }
}

function Send-SpoModel {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, [Parameter(Mandatory)][hashtable]$Model, [Parameter(Mandatory)][hashtable]$Holders, [Parameter(Mandatory)][hashtable]$Stubs)
    Update-CrawlerProgress -Step 'Writing sites, subsites and lists' -Pct 70
    foreach ($t in 'SharePointSite', 'SharePointWeb', 'SharePointList') {
        Send-SpoBatch -Endpoint 'ingest/resources' -SystemId $SystemId -Scope @{ resourceType = $t } -Records @($Model.nodes | Where-Object { $_.resourceType -eq $t })
    }

    Send-SpoBatch -Endpoint 'ingest/resources' -SystemId $SystemId -Scope @{ resourceType = 'SharePointGroup' } -Records @($Model.spGroups)
    Send-SpoBatch -Endpoint 'ingest/resources' -SystemId $SystemId -Scope @{ resourceType = 'SharePointRoleAssignment' } -Records @($Model.capabilities.Values)
    # Group-shaped rows this system owns: tenant-wide claims and groups Entra has not loaded.
    Send-SpoBatch -Endpoint 'ingest/resources' -SystemId $SystemId -Scope @{ resourceType = 'Group' } -Records (@($Holders.claims.Values) + @($Stubs.groups))
    $users = @($Holders.userStubs.Values) + @($Stubs.users)
    if ($users.Count -gt 0) { Send-SpoBatch -Endpoint 'ingest/principals' -SystemId $SystemId -SyncMode 'delta' -Scope @{ principalType = 'User' } -Records $users }

    Update-CrawlerProgress -Step 'Writing inheritance and permissions' -Pct 85
    Send-SpoBatch -Endpoint 'ingest/resource-relationships' -SystemId $SystemId -Scope @{ relationshipType = 'Contains' } -Records @($Model.edges)
    Send-SpoBatch -Endpoint 'ingest/resource-assignments' -SystemId $SystemId -Scope @{ resourceType = 'SharePointRoleAssignment' } -Records @($Holders.grants)
    Send-SpoBatch -Endpoint 'ingest/resource-assignments' -SystemId $SystemId -Scope @{ resourceType = 'SharePointGroup' } -Records @($Holders.memberships)
}

function Write-SpoSummary {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Model, [Parameter(Mandatory)][hashtable]$Holders)
    Write-Host "`nSharePoint:" -ForegroundColor Cyan
    Write-Host "  $($Model.sites) site collection(s), $($Model.webs) subsite(s), $($Model.lists) list(s); $($Model.brokenInheritance) break inheritance" -ForegroundColor Green
    Write-Host "  $($Model.capabilities.Count) permission level(s) at a node, $($Holders.grants.Count) grant(s)" -ForegroundColor Green
    Write-Host "  $($Model.spGroups.Count) SharePoint group(s), $($Holders.memberships.Count) member(s)" -ForegroundColor Green
    if ($Holders.userStubs.Count -gt 0) { Write-Host "  $($Holders.userStubs.Count) user(s) Entra ID does not know (deleted?) — kept as orphaned accounts" -ForegroundColor Yellow }
    if ($Holders.claims.Count -gt 0) { Write-Host "  $($Holders.claims.Count) tenant-wide claim(s) (Everyone …) hold access" -ForegroundColor Yellow }
}

function Invoke-SpoSyncPhases {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, [Parameter(Mandatory)][hashtable]$Session, [Parameter(Mandatory)][hashtable]$Settings)
    Write-Host "`nReading SharePoint:" -ForegroundColor Cyan
    $model = Read-SpoTenant -Session $Session -Settings $Settings
    Update-CrawlerProgress -Step 'Resolving users' -Pct 62
    # Both return one whole array (the leading comma), so they are added, not wrapped again.
    [string[]]$upns = (Get-SpoPendingUpns -Model $model) + (Get-SpoActivityUpns -Model $model)
    $userIds = Resolve-SpoUserIds -Session $Session -Upns $upns
    $holders = ConvertTo-SpoHolderRecords -Model $model -UserIds $userIds
    $present = Get-SpoDirectoryPresence -SystemId $SystemId -TenantId $Settings.tenantId -Ids @($holders.directoryIds.Keys)
    if ($null -eq $present) { Write-Host '  No Entra ID data loaded for this tenant yet — run the Entra ID crawler too' -ForegroundColor Yellow }
    $stubs = Get-SpoDirectoryStubs -Holders $holders -Present $present
    Send-SpoModel -SystemId $SystemId -Model $model -Holders $holders -Stubs $stubs
    Write-SpoSummary -Model $model -Holders $holders
    $activity = $null
    if ($Settings.includeActivity) {
        # Written after the model: an observation names a list, and the list must exist first.
        $activity = ConvertTo-SpoActivityRecords -Model $model -UserIds $userIds -MeasuredAt ([datetime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ'))
        Send-SpoActivity -SystemId $SystemId -Activity $activity
        Write-Host "  usage: $($activity.observations.Count) last-writer observation(s) on $($activity.coverage.Count) list(s); $($model.activitySkipped) by system or app accounts left out" -ForegroundColor Green
    }
    return @{ model = $model; holders = $holders; stubs = $stubs; activity = $activity }
}

function Complete-SpoRun {
    [CmdletBinding()]
    param()
    Update-CrawlerProgress -Step 'Refreshing views' -Pct 95
    try { Invoke-IngestAPI -Endpoint 'ingest/refresh-views' -Body @{} | Out-Null }
    catch { Write-Host "  refresh-views failed (non-fatal): $($_.Exception.Message)" -ForegroundColor Yellow }
    Update-CrawlerProgress -Step 'Completed' -Pct 100
    Write-Host "`n=== SharePoint Online crawl complete ===" -ForegroundColor Green
}
