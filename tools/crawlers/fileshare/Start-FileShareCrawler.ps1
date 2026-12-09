<#
.SYNOPSIS
    Synchronise the shares, folders, share permissions and NTFS permissions of one
    Windows (or Samba) file server to Identity Atlas.

.DESCRIPTION
    Agentless: reads the server over SMB with the Samba client tools (smbclient,
    smbcacls, rpcclient) and an account that may read the permissions. Trustees are
    resolved against the Active Directory the LDAP crawler loaded, so a grant
    points at the same account or group the directory shows — run that crawler
    first. See CLAUDE.md in this folder for the model.

    Full sync only: a share's permissions have no change feed. A delta request runs
    as a full sync and says so.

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
. (Join-Path $PSScriptRoot 'FileShareCrawler.Parse.ps1')
. (Join-Path $PSScriptRoot 'FileShareCrawler.Transform.ps1')
. (Join-Path $PSScriptRoot 'FileShareCrawler.Functions.ps1')
. (Join-Path $PSScriptRoot 'FileShareCrawler.Phases.ps1')

$Settings = Resolve-FsConfig -ConfigPath $ConfigPath
$Cfg = $Settings.cfg
#endregion Configuration

#region Main
Write-Host "`n=== File Share Crawler ===" -ForegroundColor Cyan
Write-Host "Server:    \\$($Settings.host)" -ForegroundColor Gray
Write-Host "Directory: $(if ($Settings.directoryBaseDn) { $Settings.directoryBaseDn } else { '(not set)' })" -ForegroundColor Gray
if ($Settings.requestedMode -ne 'full') {
    Write-Host "Sync mode: $($Settings.requestedMode) requested — running a FULL sync (no delta for file shares)" -ForegroundColor Yellow
}

$account = Split-FsUserName -UserName ([string]$Cfg.username) -Domain ([string]$Cfg.domain)
$authFile = New-FsAuthFile -UserName $account.user -Password ([string]$Cfg.password) -Domain $account.domain
try {
    $systemName = Get-CrawlerSystemName -TypeDefault "File server ($($Settings.host))" `
        -ConfigName ([string]$Cfg._configName) -SystemName ([string]$Cfg.systemName)
    $systemId = Register-FsSystem -SystemName $systemName -TenantKey $Settings.directoryBaseDn
    Invoke-FsSyncPhases -SystemId $systemId -Settings $Settings -AuthFile $authFile | Out-Null
    Complete-FsRun
}
finally {
    Remove-Item -LiteralPath $authFile -Force -ErrorAction SilentlyContinue
}
#endregion Main
