<#
.SYNOPSIS
    Integration test for the file-share crawler against the LIVE ingest API.

.DESCRIPTION
    CI has no file server, so the SMB tools — and only those — are replaced:
    Invoke-FsSmbTool answers from the canned server in Test-FileShareFixtures.ps1,
    in the exact formats the real tools print. Everything downstream is real: the
    crawler's phases, the directory link to an Active Directory system, the
    /ingest/directory-sids lookup, the shared ingest helpers and the API's
    validation and full-sync reconcile.

    Setup writes a small Active Directory system (the accounts and groups the ACLs
    name, keyed by objectGUID with their objectSid). Run 1 crawls the server and
    checks the grants land on those AD rows. Run 2 leaves Bob's ACE out and checks
    the reconcile removes exactly his grant and the capability only he held. The
    base DN carries a per-run tag, so repeated runs never share a directory.
#>
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSReviewUnusedParameter', 'ApiKey', Justification = 'Read by Invoke-Api and the ingest helpers.')]
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseDeclaredVarsMoreThanAssignments', 'JobId', Justification = 'Read by the shared ingest helpers (Update-CrawlerProgress).')]
[CmdletBinding()]
Param(
    [Parameter(Mandatory)] [string]$ApiBaseUrl,
    [Parameter(Mandatory)] [string]$ApiKey
)

$ErrorActionPreference = 'Stop'
$ApiBaseUrl = $ApiBaseUrl.TrimEnd('/')
$JobId = 0

. (Join-Path $PSScriptRoot '..' 'shared' 'Invoke-CrawlerIngest.ps1')
. (Join-Path $PSScriptRoot '..' 'shared' 'Get-CapabilityId.ps1')
. (Join-Path $PSScriptRoot 'FileShareCrawler.Parse.ps1')
. (Join-Path $PSScriptRoot 'FileShareCrawler.Transform.ps1')
. (Join-Path $PSScriptRoot 'FileShareCrawler.Functions.ps1')
. (Join-Path $PSScriptRoot 'FileShareCrawler.Phases.ps1')
. (Join-Path $PSScriptRoot 'Test-FileShareFixtures.ps1')

# The SMB boundary, answered by the canned server.
function Invoke-FsSmbTool {
    [CmdletBinding()]
    param([string]$Tool, [string[]]$Arguments)
    return Get-FsFixtureToolOutput -Tool $Tool -Arguments $Arguments
}

$script:failures = [System.Collections.Generic.List[string]]::new()

function Write-Result {
    param([string]$Name, [bool]$Pass, [string]$Detail = '')
    if ($Pass) { Write-Host "  PASS  $Name" -ForegroundColor Green }
    else {
        Write-Host "  FAIL  $Name $Detail" -ForegroundColor Red
        $script:failures.Add("$Name $Detail")
    }
}

function Invoke-Api {
    param([string]$Path, [string]$Method = 'Get', $Body)
    $p = @{ Uri = "$ApiBaseUrl$Path"; Method = $Method; Headers = @{ Authorization = "Bearer $ApiKey" }; ContentType = 'application/json' }
    if ($null -ne $Body) { $p.Body = ($Body | ConvertTo-Json -Depth 10) }
    return Invoke-RestMethod @p
}

function Test-Count {
    param([string]$Name, [string]$Entity, [int]$SystemId, [hashtable]$Scope, [int]$Expected)
    $n = [int](Invoke-Api -Path '/ingest/count' -Method Post -Body @{ entity = $Entity; systemId = $SystemId; scope = $Scope; before = '1970-01-01T00:00:00.000Z' }).count
    Write-Result $Name ($n -eq $Expected) "(expected $Expected, got $n)"
}

#region Directory
$runTag = ([guid]::NewGuid().ToString('N')).Substring(0, 8)
$domain = "fstest$runTag.local"
$baseDn = "dc=fstest$runTag,dc=local"
$fsHost = "fs01.$domain"

Write-Host "`n=== File share crawler integration test ($fsHost) ===" -ForegroundColor Cyan
$ad = Invoke-Api -Path '/ingest/systems' -Method Post -Body @{ syncMode = 'delta'; records = @(@{ systemType = 'ActiveDirectory'; displayName = "AD $domain"; tenantId = $baseDn; enabled = $true }) }
$adId = if ($ad.systemIds) { [int]$ad.systemIds[0] } else { [int]$ad.systemId }

$sid = $script:FsFixtureSid
$adIds = @{}
foreach ($k in $sid.Keys) { $adIds[$k] = [guid]::NewGuid().ToString() }
$users = @('bob', 'carol', 'crawler') | ForEach-Object { @{ id = $adIds[$_]; displayName = $_; principalType = 'User'; extendedAttributes = @{ objectSid = $sid[$_] } } }
$groups = @('admins', 'financeRw', 'financeRo', 'payroll', 'domainUsers') | ForEach-Object { @{ id = $adIds[$_]; displayName = $_; resourceType = 'Group'; extendedAttributes = @{ objectSid = $sid[$_] } } }
Invoke-Api -Path '/ingest/principals' -Method Post -Body @{ systemId = $adId; syncMode = 'full'; scope = @{ principalType = 'User' }; records = $users } | Out-Null
Invoke-Api -Path '/ingest/resources' -Method Post -Body @{ systemId = $adId; syncMode = 'full'; scope = @{ resourceType = 'Group' }; records = $groups } | Out-Null
#endregion Directory

#region Run 1
$settings = ConvertTo-FsSettings -Cfg ([pscustomobject]@{ host = $fsHost; excludeTrusteeSids = @($sid.crawler) })
$fsId = Register-FsSystem -SystemName "File server $fsHost" -TenantKey $settings.directoryBaseDn
$model = Invoke-FsSyncPhases -SystemId $fsId -Settings $settings -AuthFile 'unused'

$lookup = Invoke-Api -Path '/ingest/directory-sids' -Method Post -Body @{ systemId = $fsId; sids = @($sid.bob, $sid.deleted) }
Write-Result 'the file server is linked to the Active Directory with its base DN' ($lookup.directoryLinked -and [int]$lookup.directorySystemId -eq $adId)
Write-Result 'a SID resolves to the AD row' ($lookup.matches.($sid.bob).id -eq $adIds.bob)
Write-Result 'a deleted account does not resolve' ($null -eq $lookup.matches.($sid.deleted))

Test-Count 'file server node' 'resources' $fsId @{ resourceType = 'FileServer' } 1
Test-Count 'shares (NETLOGON and Hidden$ skipped)' 'resources' $fsId @{ resourceType = 'FileShare' } 2
Test-Count 'folders' 'resources' $fsId @{ resourceType = 'Folder' } 3
Test-Count 'Contains edges' 'resource-relationships' $fsId @{ relationshipType = 'Contains' } 5
Test-Count 'share permissions' 'resources' $fsId @{ resourceType = 'SharePermission' } 4
Test-Count 'share grants' 'resource-assignments' $fsId @{ resourceType = 'SharePermission' } 4
$ntfsCaps = @($model.capabilities | Where-Object resourceType -eq 'NtfsPermission').Count
$ntfsGrants = @($model.grants | Where-Object { $_.resourceId -in @($model.capabilities | Where-Object resourceType -eq 'NtfsPermission').id }).Count
Test-Count 'NTFS permissions' 'resources' $fsId @{ resourceType = 'NtfsPermission' } $ntfsCaps
Test-Count 'NTFS grants' 'resource-assignments' $fsId @{ resourceType = 'NtfsPermission' } $ntfsGrants
Test-Count 'well-known trustees (Everyone, Authenticated Users)' 'resources' $fsId @{ resourceType = 'Group' } 2
Test-Count 'unresolved SID stub' 'principals' $fsId @{ principalType = 'User' } 1
Write-Result 'grants point at the AD rows' (@($model.grants | Where-Object principalId -eq $adIds.bob).Count -eq 1 -and @($model.grants | Where-Object principalId -eq $adIds.financeRw).Count -eq 2)
Write-Result 'the crawler account is left out' (@($model.grants | Where-Object principalId -eq $adIds.crawler).Count -eq 0)
#endregion Run 1

#region Run 2 — Bob's ACE is gone
$settings2 = ConvertTo-FsSettings -Cfg ([pscustomobject]@{ host = $fsHost; excludeTrusteeSids = @($sid.crawler, $sid.bob) })
Invoke-FsSyncPhases -SystemId $fsId -Settings $settings2 -AuthFile 'unused' | Out-Null
Test-Count 'run 2: Bob''s Modify on Budgets is removed' 'resource-assignments' $fsId @{ resourceType = 'NtfsPermission' } ($ntfsGrants - 1)
Test-Count 'run 2: the capability only Bob held is removed' 'resources' $fsId @{ resourceType = 'NtfsPermission' } ($ntfsCaps - 1)
Test-Count 'run 2: folders unchanged' 'resources' $fsId @{ resourceType = 'Folder' } 3
#endregion Run 2

if ($script:failures.Count -gt 0) {
    Write-Host "`n$($script:failures.Count) check(s) failed" -ForegroundColor Red
    exit 1
}
Write-Host "`nAll file share crawler checks passed" -ForegroundColor Green
