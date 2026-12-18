<#
.SYNOPSIS
    Integration test for the SharePoint Online crawler against the LIVE ingest API.

.DESCRIPTION
    CI has no SharePoint tenant, so the wire — and only that — is replaced:
    Invoke-SpoHttp answers from the canned lab tenant (Test-SharePointFixtures.ps1,
    built from dev/lab-plan.json). Everything downstream is the real thing: the
    crawler's own phases, the shared ingest helpers and the running API with its
    validation and full-sync reconcile.

    Run 1 writes the whole lab: 15 site collections, their subsites, lists, groups,
    grants. Run 2 drops one site collection and lets one subsite inherit again, and
    checks the full-sync reconcile removes exactly those rows. Each run uses its own
    tenant id, so repeated runs never share a system.
#>
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSReviewUnusedParameter', 'ApiKey', Justification = 'Read by Invoke-TestApi and the shared ingest helpers.')]
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseDeclaredVarsMoreThanAssignments', 'JobId', Justification = 'Read by the shared ingest helpers (Update-CrawlerProgress).')]
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseDeclaredVarsMoreThanAssignments', 'WriteResult', Justification = 'Read by Write-Result in the shared Test-Helpers.ps1.')]
[CmdletBinding()]
Param([Parameter(Mandatory)] [string]$ApiBaseUrl, [Parameter(Mandatory)] [string]$ApiKey)

$JobId = 0                       # standalone: no crawler job to report progress to
$ApiBaseUrl = $ApiBaseUrl.TrimEnd('/')
$ErrorActionPreference = 'Stop'
$WriteResult = $null             # Write-Result (shared Test-Helpers.ps1) counts failures itself
$script:standaloneFailures = 0

foreach ($helper in 'Invoke-CrawlerIngest', 'Get-CrawlerSystemName', 'Get-CapabilityId', 'Test-Helpers') { . (Join-Path $PSScriptRoot '..' 'shared' "$helper.ps1") }
foreach ($f in 'Functions', 'Transform', 'Read', 'Model', 'Activity', 'Phases') { . (Join-Path $PSScriptRoot "SharePointCrawler.$f.ps1") }
. (Join-Path $PSScriptRoot 'Test-SharePointFixtures.ps1')

function Test-Count {
    param([string]$Name, [string]$Entity, [int]$SystemId, [hashtable]$Scope, [int]$Expected)
    $n = [int](Invoke-TestApi -Path '/ingest/count' -Method Post -Body @{ entity = $Entity; systemId = $SystemId; scope = $Scope; before = '1970-01-01T00:00:00.000Z' }).count
    Write-Result $Name ($n -eq $Expected) "(expected $Expected, got $n)"
}

# Replays one plan through the real phases; RETURNS the run (model + holders).
function Invoke-Run {
    param($Plan, [hashtable]$Settings, [int]$SystemId)
    $script:fx = New-SpoFixtureTenant -Plan $Plan -TenantId $Settings.tenantId -PageSize 3 -Directory @{ users = @{ 'alexis.martinez@iidemos.com' = [guid]::NewGuid().ToString() } }
    return Invoke-SpoSyncPhases -SystemId $SystemId -Session $script:session -Settings $Settings
}

function Invoke-SpoHttp {
    [Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSReviewUnusedParameter', '', Justification = 'Stub keeps the real signature.')]
    param([string]$Method = 'GET', [string]$Uri, [hashtable]$Headers, [hashtable]$Form, $Body, [int]$MaxRetries)
    Invoke-SpoFixtureRequest -Tenant $script:fx -Method $Method -Uri $Uri -Body $Body
}

Write-Host "`n=== Test-SharePointCrawler ===" -ForegroundColor Cyan
$tenantId = [guid]::NewGuid().ToString()
$settings = @{ tenantId = $tenantId; tenantName = 'iidemos'; rootUrl = 'https://iidemos.sharepoint.com'; siteUrls = @(); excludeUrls = @()
               includeSubsites = $true; includeLists = $true; includeLimitedAccess = $false; maxSubsiteDepth = 5; configName = "SharePoint test $($tenantId.Substring(0, 8))"; systemName = '' }
$cert = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=t', [System.Security.Cryptography.RSA]::Create(2048), 'SHA256', [System.Security.Cryptography.RSASignaturePadding]::Pkcs1).CreateSelfSigned([DateTimeOffset]::UtcNow.AddMinutes(-1), [DateTimeOffset]::UtcNow.AddDays(1))
$script:session = @{ tenantId = $tenantId; clientId = 'test'; rootUrl = $settings.rootUrl; certificate = $cert; tokens = @{}; calls = 0 }
$plan = Get-Content (Join-Path $PSScriptRoot 'dev' 'lab-plan.json') -Raw | ConvertFrom-Json

$systemId = Register-SpoSystem -Settings $settings
Write-Result 'system registered' ($systemId -gt 0)

# ── Run 1: the whole lab ─────────────────────────────────────────
$run1 = Invoke-Run -Plan $plan -Settings $settings -SystemId $systemId
$inv = Get-SpoFixtureInventory -Tenant $script:fx
Test-Count 'every site collection landed' 'resources' $systemId @{ resourceType = 'SharePointSite' } $inv.siteIds.Count
Test-Count 'every subsite landed' 'resources' $systemId @{ resourceType = 'SharePointWeb' } $inv.subwebIds.Count
Test-Count 'every list landed' 'resources' $systemId @{ resourceType = 'SharePointList' } $inv.listIds.Count
Test-Count 'every SharePoint group landed' 'resources' $systemId @{ resourceType = 'SharePointGroup' } $inv.groups
Test-Count 'every permission level at a node landed' 'resources' $systemId @{ resourceType = 'SharePointRoleAssignment' } $run1.model.capabilities.Count
Test-Count 'every grant landed' 'resource-assignments' $systemId @{ resourceType = 'SharePointRoleAssignment' } $run1.holders.grants.Count
Test-Count 'every group member landed' 'resource-assignments' $systemId @{ resourceType = 'SharePointGroup' } $run1.holders.memberships.Count
Test-Count 'every Contains edge landed' 'resource-relationships' $systemId @{ relationshipType = 'Contains' } $run1.model.edges.Count
Write-Result 'inheritance breaks match the plan' ($run1.model.brokenInheritance -eq $inv.brokenInheritance) "(plan $($inv.brokenInheritance), model $($run1.model.brokenInheritance))"

# ── Run 2: a site is gone and a subsite inherits again ───────────
$plan2 = Get-Content (Join-Path $PSScriptRoot 'dev' 'lab-plan.json') -Raw | ConvertFrom-Json
$plan2.sites = @($plan2.sites | Where-Object { $_.url -ne '/sites/facilities' })
$finance = @($plan2.sites | Where-Object { $_.url -eq '/sites/finance' })[0]
$treasury = @($finance.subsites | Where-Object { $_.url -eq 'treasury' })[0]
$treasury.unique = $false
$run2 = Invoke-Run -Plan $plan2 -Settings $settings -SystemId $systemId
Test-Count 'run 2: the removed site collection is gone' 'resources' $systemId @{ resourceType = 'SharePointSite' } ($inv.siteIds.Count - 1)
Test-Count 'run 2: its lists are gone' 'resources' $systemId @{ resourceType = 'SharePointList' } $run2.model.lists
Test-Count 'run 2: permission levels reconciled' 'resources' $systemId @{ resourceType = 'SharePointRoleAssignment' } $run2.model.capabilities.Count
Test-Count 'run 2: grants reconciled' 'resource-assignments' $systemId @{ resourceType = 'SharePointRoleAssignment' } $run2.holders.grants.Count
Write-Result 'run 2 wrote fewer permission levels' ($run2.model.capabilities.Count -lt $run1.model.capabilities.Count)

if ($script:standaloneFailures -gt 0) {
    Write-Host "`nTest-SharePointCrawler: $($script:standaloneFailures) failure(s)" -ForegroundColor Red
    exit 1
}

Write-Host "`nTest-SharePointCrawler: all checks passed" -ForegroundColor Green
