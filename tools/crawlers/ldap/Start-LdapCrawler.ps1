<#
.SYNOPSIS
    Synchronise an on-premises Active Directory to Identity Atlas over LDAP(S).

.DESCRIPTION
    Reads users, computers, (group) managed service accounts and groups below one
    base DN with a read-only bind account, and maps them onto the universal data
    model — see LdapCrawler.Transform.ps1 for the mapping and CLAUDE.md in this
    folder for the design notes.

    Full sync only: AD's change tracking (uSNChanged / DirSync) is per domain
    controller and needs extra rights, so v1 reads everything every run and lets
    the full-sync reconcile remove what is gone. A delta request runs as a full sync.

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
# $ApiKey and $JobId are read from this scope by the shared ingest helpers
# (Invoke-CrawlerIngest.ps1) at call time, which the analyzer cannot see.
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
. (Join-Path $PSScriptRoot 'LdapCrawler.Functions.ps1')
. (Join-Path $PSScriptRoot 'LdapCrawler.Transform.ps1')
. (Join-Path $PSScriptRoot 'LdapCrawler.Phases.ps1')

$Settings = Resolve-LdapConfig -ConfigPath $ConfigPath
$Cfg = $Settings.cfg
#endregion Configuration

#region Main
Write-Host "`n=== Active Directory (LDAP) Crawler ===" -ForegroundColor Cyan
Write-Host "Server:   $($Settings.host):$($Settings.port) ($($Settings.security))" -ForegroundColor Gray
Write-Host "Base DN:  $($Settings.baseDn)" -ForegroundColor Gray
if ($Settings.requestedMode -ne 'full') {
    Write-Host "Sync mode: $($Settings.requestedMode) requested — running a FULL sync (no delta for LDAP yet)" -ForegroundColor Yellow
}

Update-CrawlerProgress -Step 'Connecting to the directory' -Pct 2
$session = Connect-LdapDirectory -Settings $Settings -Credential (New-LdapCredential -Cfg $Cfg)
try {
    Write-Host "  Bound as $($Cfg.username)" -ForegroundColor Green
    $systemName = Get-CrawlerSystemName -TypeDefault "Active Directory ($($Settings.baseDn))" `
        -ConfigName ([string]$Cfg._configName) -SystemName ([string]$Cfg.systemName)
    $systemId = Register-LdapSystem -TenantKey $Settings.baseDn.ToLowerInvariant() -SystemName $systemName
    Invoke-LdapSyncPhases -SystemId $systemId -Connection $session.connection -Settings $Settings | Out-Null
    Complete-LdapRun
}
finally {
    $session.connection.Dispose()
    if ($session.caFile) { Remove-Item -LiteralPath $session.caFile -Force -ErrorAction SilentlyContinue }
}
#endregion Main
