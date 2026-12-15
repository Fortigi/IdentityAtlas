<#
.SYNOPSIS
    Synchronise persons and the org structure from an Odoo HR database to Identity Atlas.

.DESCRIPTION
    Reads Odoo's HR model over the JSON-2 API (Odoo 19 and later) and maps it onto
    the Identity Atlas universal data model:

      hr.employee (one person, possibly several employments) → Identities
      hr.department                                          → Contexts (Department, OrganizationalUnit)
      employee.department_id                                 → ContextMembers
      hr.version (an employee's history)                     → EmploymentPeriods

    The HR system is the source of PERSONS. It holds no accounts, so it writes no
    IdentityMembers: Account Linking attaches the accounts of other systems
    (Entra ID, Active Directory, …) to these persons by employee number.

    IDS — every batch is sent with idGeneration='deterministic' and
    idPrefix='odoo-sys<systemId>'. A person's externalId is their employee number
    (or "employee:<odoo id>" without one); a department's is "department:<odoo id>".

    NO DELTA — every run is a full sync, scoped to this crawler's own system.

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
# The shared ingest helpers (Invoke-CrawlerIngest.ps1) read $JobId and $ApiKey
# from the script scope when they run; the analyzer cannot follow that.
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSReviewUnusedParameter', 'JobId', Justification = 'Used by Invoke-CrawlerIngest.ps1 via the script scope')]
[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSReviewUnusedParameter', 'ApiKey', Justification = 'Used by Invoke-CrawlerIngest.ps1 via the script scope')]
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
. (Join-Path $PSScriptRoot 'OdooCrawler.Functions.ps1')
. (Join-Path $PSScriptRoot 'OdooCrawler.Transform.ps1')
. (Join-Path $PSScriptRoot 'OdooCrawler.History.ps1')
. (Join-Path $PSScriptRoot 'OdooCrawler.Phases.ps1')

$OdooCfg = Resolve-OdooConfig -ConfigPath $ConfigPath
$Cfg     = $OdooCfg.cfg
#endregion Configuration

#region Main
$Script:phaseErrors = [System.Collections.Generic.List[string]]::new()

Write-Host "`n=== Odoo HR Crawler ===" -ForegroundColor Cyan
Write-Host "Base URL:    $($Cfg.baseUrl)" -ForegroundColor Gray
if ($OdooCfg.requestedMode -ne 'full') {
    Write-Host "Sync mode:   $($OdooCfg.requestedMode) requested — running a FULL sync (the crawler has no change feed)" -ForegroundColor Yellow
}

Update-CrawlerProgress -Step 'Connecting to Odoo' -Pct 2
$UrlPolicy = Get-FGUrlPolicyParam -Cfg $Cfg
Connect-OdooAPI @UrlPolicy -BaseUrl $Cfg.baseUrl -ApiKey ([string]$Cfg.apiToken) -Database ([string]$Cfg.database)

$SystemId = Register-OdooSystem -BaseUrl $script:OdooSession.BaseUrl -Database $script:OdooSession.Database -SystemName $OdooCfg.systemName

Invoke-OdooSyncPhases -SystemId $SystemId -OdooCfg $OdooCfg

Complete-OdooRun
#endregion Main
