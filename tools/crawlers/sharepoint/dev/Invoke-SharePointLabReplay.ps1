<#
.SYNOPSIS
    Loads the SharePoint lab (lab-plan.json) into an Identity Atlas stack WITHOUT a
    SharePoint tenant, linked to the real Entra ID directory.

.DESCRIPTION
    For a demo or test stack while the tenant has no SharePoint licence (or before the
    seeder has run). The crawler's own phases run unchanged; only the SharePoint wire is
    replaced by the canned tenant (Test-SharePointFixtures.ps1) built from the lab plan.

    Users and groups in the plan are looked up in the real Entra ID directory first
    (Graph, with the lab app's certificate), so their ids are the ones the Entra ID
    crawler wrote: the system registers under the real tenant id, links to that
    directory, and access shows on the same people and groups. A name Graph does not
    know stays unknown, exactly as a deleted account would on a real tenant.

    Once the tenant is licensed and seeded, delete this system and run the real crawler.

.EXAMPLE
    ./Invoke-SharePointLabReplay.ps1 -ApiBaseUrl http://localhost:3001/api -ApiKey fgc_... `
        -TenantId <guid> -ClientId <appId> -CertificatePath ./lab.pem
#>
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSReviewUnusedParameter', 'ApiKey', Justification = 'Read by the shared ingest helpers.')]
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseDeclaredVarsMoreThanAssignments', 'JobId', Justification = 'Read by the shared ingest helpers (Update-CrawlerProgress).')]
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$ApiBaseUrl,
    [Parameter(Mandatory)][string]$ApiKey,
    [Parameter(Mandatory)][string]$TenantId,
    [Parameter(Mandatory)][string]$ClientId,
    [Parameter(Mandatory)][string]$CertificatePath,
    [securestring]$CertificatePassword = [securestring]::new(),
    [string]$PlanPath = (Join-Path $PSScriptRoot 'lab-plan.json'),
    [string]$SystemName = 'SharePoint Online (lab replay)'
)

$ErrorActionPreference = 'Stop'
$ApiBaseUrl = $ApiBaseUrl.TrimEnd('/')
$JobId = 0
$crawler = Join-Path $PSScriptRoot '..'
. (Join-Path $crawler '..' 'shared' 'Invoke-CrawlerIngest.ps1')
. (Join-Path $crawler '..' 'shared' 'Get-CrawlerSystemName.ps1')
. (Join-Path $crawler '..' 'shared' 'Get-CapabilityId.ps1')
foreach ($f in 'Functions', 'Transform', 'Read', 'Model', 'Phases') { . (Join-Path $crawler "SharePointCrawler.$f.ps1") }
. (Join-Path $crawler 'Test-SharePointFixtures.ps1')

$plan = Get-Content -LiteralPath $PlanPath -Raw | ConvertFrom-Json
$raw = [IO.File]::ReadAllBytes((Resolve-Path $CertificatePath))
$cert = if ($CertificatePath -match '\.pem$') { [Text.Encoding]::UTF8.GetString($raw) } else { [Convert]::ToBase64String($raw) }
$settings = @{ tenantId = $TenantId; tenantName = $plan.tenantName; rootUrl = "https://$($plan.tenantName).sharepoint.com"; siteUrls = @(); excludeUrls = @()
               includeSubsites = $true; includeLists = $true; includeLimitedAccess = $false; maxSubsiteDepth = 5; configName = $SystemName; systemName = $SystemName
               clientId = $ClientId; certificate = $cert; password = [System.Net.NetworkCredential]::new('', $CertificatePassword).Password }
$session = New-SpoSession -Settings $settings

# ── Every user and group the plan names, looked up in the real directory ──
$json = Get-Content -LiteralPath $PlanPath -Raw
$users = @{}; $groups = @{}
foreach ($upn in ([regex]::Matches($json, '"user:([^"]+)"') | ForEach-Object { $_.Groups[1].Value }) + @($plan.sites.owner) + @($plan.sites.admins) | Sort-Object -Unique) {
    try { $users[$upn] = (Invoke-SpoGraph -Session $session -Path "/users/$([uri]::EscapeDataString($upn))?`$select=id").id }
    catch { Write-Host "  not in the directory: $upn" -ForegroundColor Yellow }
}
foreach ($name in [regex]::Matches($json, '"group:([^"]+)"') | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique) {
    $filter = [uri]::EscapeDataString("displayName eq '$($name.Replace("'", "''"))'")
    $id = @((Invoke-SpoGraph -Session $session -Path "/groups?`$filter=$filter&`$select=id").value)[0].id
    if ($id) { $groups[$name] = $id } else { Write-Host "  group not in the directory: $name" -ForegroundColor Yellow }
}
Write-Host "Directory: $($users.Count) user(s), $($groups.Count) group(s) found" -ForegroundColor Gray

# ── From here on the SharePoint wire is the canned lab tenant ──
$script:fx = New-SpoFixtureTenant -Plan $plan -TenantId $TenantId -Directory @{ users = $users; groups = $groups }
function Invoke-SpoHttp {
    [Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSReviewUnusedParameter', '', Justification = 'Replacement keeps the real signature.')]
    param([string]$Method = 'GET', [string]$Uri, [hashtable]$Headers, [hashtable]$Form, $Body, [int]$MaxRetries)
    Invoke-SpoFixtureRequest -Tenant $script:fx -Method $Method -Uri $Uri -Body $Body
}

$systemId = Register-SpoSystem -Settings $settings
$run = Invoke-SpoSyncPhases -SystemId $systemId -Session $session -Settings $settings
Complete-SpoRun
$inv = Get-SpoFixtureInventory -Tenant $script:fx
Write-Host "`nReplayed into system $systemId : $($inv.siteIds.Count) sites, $($inv.subwebIds.Count) subsites, $($inv.listIds.Count) lists, $($inv.groups) SharePoint groups, $($run.holders.grants.Count) grants" -ForegroundColor Green
