<#
.SYNOPSIS
    Synchronise a ServiceNow instance's access to Identity Atlas.

.DESCRIPTION
    Reads users, groups, roles, group memberships, role grants (direct and inherited)
    and group managers through the REST Table API, and links each account that was
    provisioned from Entra ID to its Entra account — see ServiceNowCrawler.Transform.ps1
    for the mapping and CLAUDE.md in this folder for the design notes.

    Full sync only: the Table API shows no deletions, so every run reads everything and
    lets the full-sync reconcile remove what is gone. A delta request runs as a full sync.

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
. (Join-Path $PSScriptRoot 'ServiceNowCrawler.Functions.ps1')
. (Join-Path $PSScriptRoot 'ServiceNowCrawler.Transform.ps1')
. (Join-Path $PSScriptRoot 'ServiceNowCrawler.Phases.ps1')

$Settings = Resolve-ServiceNowConfig -ConfigPath $ConfigPath
$Cfg = $Settings.cfg
#endregion Configuration

#region Main
Write-Host "`n=== ServiceNow Crawler ===" -ForegroundColor Cyan
Write-Host "Instance: $($Settings.baseUrl) ($($Settings.authMethod))" -ForegroundColor Gray
if ($Settings.requestedMode -ne 'full') {
    Write-Host "Sync mode: $($Settings.requestedMode) requested - running a FULL sync (no delta for ServiceNow yet)" -ForegroundColor Yellow
}

Update-CrawlerProgress -Step 'Connecting to the instance' -Pct 2
$session = Connect-ServiceNowInstance -Settings $Settings
$systemName = Get-CrawlerSystemName -TypeDefault "ServiceNow ($(([Uri]$Settings.baseUrl).Host))" `
    -ConfigName ([string]$Cfg._configName) -SystemName ([string]$Cfg.systemName)
$systemId = Register-ServiceNowSystem -BaseUrl $Settings.baseUrl -SystemName $systemName
Invoke-ServiceNowSyncPhases -SystemId $systemId -Session $session -Settings $Settings | Out-Null
Complete-ServiceNowRun
#endregion Main
