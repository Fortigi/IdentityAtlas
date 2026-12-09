<#
.SYNOPSIS
    Synchronise SharePoint Online permissions to Identity Atlas.

.DESCRIPTION
    Reads every site collection (or the configured ones), their subsites, lists and
    libraries, role assignments, SharePoint groups and site collection administrators,
    with an app-only certificate login. Users and groups are Entra ID's: this crawler
    references them by objectId and leaves owning them to the Entra ID crawler. See
    CLAUDE.md in this folder for the model.

    Full sync only. A delta request runs as a full sync.

.PARAMETER ApiBaseUrl
    Identity Atlas API base URL (e.g. http://web:3001/api).
.PARAMETER ApiKey
    Identity Atlas crawler API key (fgc_...).
.PARAMETER JobId
    Job ID for live progress reporting. 0 = standalone.
.PARAMETER ConfigPath
    Path to the JSON config file written by the dispatcher.
#>

#region Parameters
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSReviewUnusedParameter', 'ApiKey', Justification = 'Read by the shared ingest helpers from this scope')]
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSReviewUnusedParameter', 'JobId', Justification = 'Read by the shared ingest helpers from this scope')]
[CmdletBinding()]
Param(
    [Parameter(Mandatory)] [string]$ApiBaseUrl,
    [Parameter(Mandatory)] [string]$ApiKey,
    [Parameter(Mandatory)] [int]$JobId,
    [Parameter(Mandatory)] [string]$ConfigPath
)
#endregion Parameters

#region Configuration
$ErrorActionPreference = 'Stop'
$ApiBaseUrl = $ApiBaseUrl.TrimEnd('/')

. (Join-Path $PSScriptRoot '..' 'shared' 'Invoke-CrawlerIngest.ps1')
. (Join-Path $PSScriptRoot '..' 'shared' 'Get-CrawlerSystemName.ps1')
. (Join-Path $PSScriptRoot '..' 'shared' 'Get-CapabilityId.ps1')
. (Join-Path $PSScriptRoot 'SharePointCrawler.Functions.ps1')
. (Join-Path $PSScriptRoot 'SharePointCrawler.Transform.ps1')
. (Join-Path $PSScriptRoot 'SharePointCrawler.Read.ps1')
. (Join-Path $PSScriptRoot 'SharePointCrawler.Model.ps1')
. (Join-Path $PSScriptRoot 'SharePointCrawler.Phases.ps1')

$Settings = Resolve-SpoConfig -ConfigPath $ConfigPath
#endregion Configuration

#region Main
Write-Host "`n=== SharePoint Online Crawler ===" -ForegroundColor Cyan
Write-Host "Tenant:   $($Settings.rootUrl) ($($Settings.tenantId))" -ForegroundColor Gray
if ($Settings.requestedMode -ne 'full') {
    Write-Host "Sync mode: $($Settings.requestedMode) requested — running a FULL sync (no delta for SharePoint yet)" -ForegroundColor Yellow
}

Update-CrawlerProgress -Step 'Signing in' -Pct 1
$session = New-SpoSession -Settings $Settings
Get-SpoAccessToken -Session $session -Resource $session.rootUrl | Out-Null
Write-Host "  Signed in as app $($Settings.clientId)" -ForegroundColor Green
$systemId = Register-SpoSystem -Settings $Settings
Invoke-SpoSyncPhases -SystemId $systemId -Session $session -Settings $Settings | Out-Null
Write-Host "  $($session.calls) request(s)" -ForegroundColor Gray
Complete-SpoRun
#endregion Main
