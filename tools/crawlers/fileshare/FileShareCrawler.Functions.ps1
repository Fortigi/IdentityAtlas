<#
.SYNOPSIS
    Config, SMB access and ingest helpers for the file-share crawler.

.DESCRIPTION
    The only live I/O boundary is Invoke-FsSmbTool: it runs one Samba client tool
    (smbclient, smbcacls, rpcclient) with the run's credential file and returns its
    output lines and exit code. Tests replace that one function and run the rest.

    The credential goes to the tools through an authentication file (mode 0600,
    deleted at the end of the run), never on the command line, where every process
    on the host could read it.
#>

#region Configuration

function Resolve-FsConfig {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$ConfigPath)
    $cfg = Get-Content $ConfigPath -Raw | ConvertFrom-Json
    return (ConvertTo-FsSettings -Cfg $cfg)
}

# The Active Directory a host name belongs to, as the base DN the LDAP crawler
# registers that directory under: fs01.corp.local → dc=corp,dc=local. An address
# or a single-label name gives no domain, so the config must name it.
function Get-FsDirectoryBaseDn {
    [CmdletBinding()]
    param([string]$HostName, [string]$Configured)
    if ($Configured -and $Configured.Trim()) {
        return (($Configured.Trim() -split '\s*,\s*') -join ',').ToLowerInvariant()
    }
    $h = ([string]$HostName).Trim().ToLowerInvariant()
    if ($h -match '^[\d.]+$' -or $h -notmatch '\.') { return $null }
    $labels = $h.Split('.') | Select-Object -Skip 1
    return (($labels | ForEach-Object { "dc=$_" }) -join ',')
}

# DOMAIN\user → (DOMAIN, user); user@realm stays whole, which Samba's NTLM accepts.
function Split-FsUserName {
    [CmdletBinding()]
    param([string]$UserName, [string]$Domain)
    $u = ([string]$UserName).Trim()
    if ($u -match '^([^\\]+)\\(.+)$') { return @{ domain = $Matches[1]; user = $Matches[2] } }
    return @{ domain = ([string]$Domain).Trim(); user = $u }
}

function Get-FsStringList {
    [CmdletBinding()]
    param($Value)
    return @(@($Value) | Where-Object { $_ -and ([string]$_).Trim() } | ForEach-Object { ([string]$_).Trim() })
}

$script:FsDefaultExcludedShares = @('NETLOGON', 'SYSVOL', 'print$')

function ConvertTo-FsSettings {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Cfg)
    $hostName = ([string]$Cfg.host).Trim()
    if (-not $hostName) { throw 'host is required' }
    $excluded = Get-FsStringList $Cfg.excludeShares
    if (-not $Cfg.PSObject.Properties['excludeShares']) { $excluded = $script:FsDefaultExcludedShares }
    return @{
        cfg              = $Cfg
        host             = $hostName
        directoryBaseDn  = Get-FsDirectoryBaseDn -HostName $hostName -Configured ([string]$Cfg.directoryBaseDn)
        includeShares    = Get-FsStringList $Cfg.includeShares
        excludeShares    = $excluded
        includeHidden    = $Cfg.includeHiddenShares -eq $true
        maxDepth         = if ($null -ne $Cfg.maxDepth -and '' -ne $Cfg.maxDepth) { [int]$Cfg.maxDepth } else { 4 }
        maxFolders       = if ($Cfg.maxFolders) { [int]$Cfg.maxFolders } else { 5000 }
        excludeSids      = @(Get-FsStringList $Cfg.excludeTrusteeSids | ForEach-Object { $_.ToUpperInvariant() })
        # Usage: the share the server exports its counted file audit events to. Empty = no usage.
        usageShare       = ([string]$Cfg.usageShare).Trim()
        usageDays        = if ($Cfg.usageDays) { [int]$Cfg.usageDays } else { 35 }
        requestedMode    = if ($Cfg._syncMode) { [string]$Cfg._syncMode } else { 'full' }
    }
}

# Which shares to read: an include list wins; otherwise everything but the
# exclusions and (unless asked) the hidden $ shares, which are admin shares.
function Select-FsShares {
    [CmdletBinding()]
    param($Shares = @(), [string[]]$Include = @(), [string[]]$Exclude = @(), [bool]$IncludeHidden = $false)
    return @($Shares | Where-Object {
        $n = $_.name
        if ($Include.Count -gt 0) { return ($Include -contains $n) }
        if ($Exclude -contains $n) { return $false }
        return ($IncludeHidden -or -not $n.EndsWith('$'))
    })
}

#endregion Configuration

#region SMB

# Write the Samba authentication file (username / password / domain) readable by
# this user only. Returns its path; Remove-Item it when done.
# The account (user part of DOMAIN\user or user@domain) and the vaulted password the
# dispatcher injected, as a PSCredential, so the password is not passed around bare.
function New-FsCredential {
    [CmdletBinding()]
    [OutputType([PSCredential])]
    param([Parameter(Mandatory)][string]$UserName, [Parameter(Mandatory)]$Cfg)
    if (-not $Cfg.password) { throw 'password is required' }
    $secure = [System.Security.SecureString]::new()
    foreach ($ch in ([string]$Cfg.password).ToCharArray()) { $secure.AppendChar($ch) }
    $secure.MakeReadOnly()
    return [PSCredential]::new($UserName, $secure)
}

# The smbclient/rpcclient/smbcacls -A file (mode 0600). The tools read the password
# from it, so it never appears on a command line.
function New-FsAuthFile {
    [CmdletBinding()]
    param([Parameter(Mandatory)][PSCredential]$Credential, [string]$Domain)
    $path = Join-Path ([System.IO.Path]::GetTempPath()) ("ia-smb-" + [guid]::NewGuid().ToString('N'))
    $lines = @("username=$($Credential.UserName)", "password=$($Credential.GetNetworkCredential().Password)")
    if ($Domain) { $lines += "domain=$Domain" }
    [System.IO.File]::WriteAllText($path, ($lines -join "`n") + "`n")
    if (-not $IsWindows) { [System.IO.File]::SetUnixFileMode($path, [System.IO.UnixFileMode]'UserRead, UserWrite') }
    return $path
}

# THE I/O boundary. Runs one tool; returns @{ lines; exitCode }.
function Invoke-FsSmbTool {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Tool, [Parameter(Mandatory)][string[]]$Arguments)
    $out = & $Tool @Arguments 2>&1
    return @{ lines = @($out | ForEach-Object { [string]$_ }); exitCode = $LASTEXITCODE }
}

# True when a value can go inside a Samba client -c command string: no ';' (the
# command separator), no '"' (ends the quoted argument), no line break.
function Test-FsSafeCommandArgument {
    [CmdletBinding()]
    [OutputType([bool])]
    param([AllowEmptyString()][string]$Value)
    return -not ($Value -match '[;"\r\n]')
}

function Get-FsShareList {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$HostName, [Parameter(Mandatory)][string]$AuthFile)
    $r = Invoke-FsSmbTool -Tool 'smbclient' -Arguments @('-L', $HostName, '-A', $AuthFile, '-g')
    $shares = ConvertFrom-SmbShareList -Lines $r.lines
    if ($r.exitCode -ne 0 -and $shares.Count -eq 0) { throw "Listing the shares on $HostName failed: $(($r.lines | Select-Object -Last 2) -join ' ')" }
    return ,$shares
}

# Share path + share-level ACEs. Needs local administrator (on a domain controller:
# Server Operators) on the file server; without it the share is read without its
# share permissions and the run says so.
function Get-FsShareInfo {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$HostName, [Parameter(Mandatory)][string]$AuthFile, [Parameter(Mandatory)][string]$Share)
    # rpcclient splits -c on ';' whatever the quoting, so a share name that could end
    # the command is never put into it: that share is read without its share permissions.
    if (-not (Test-FsSafeCommandArgument $Share)) {
        Write-Warning "Share '$Share' has a name that cannot be passed to rpcclient safely; its share permissions are not read."
        return $null
    }
    $r = Invoke-FsSmbTool -Tool 'rpcclient' -Arguments @($HostName, '-A', $AuthFile, '-c', "netsharegetinfo `"$Share`" 502")
    if ($r.exitCode -ne 0) { return $null }
    return (ConvertFrom-RpcShareInfo -Lines $r.lines)
}

function Get-FsFolderAcl {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$HostName, [Parameter(Mandatory)][string]$AuthFile, [Parameter(Mandatory)][string]$Share, [string]$RelativePath)
    $p = if ($RelativePath) { $RelativePath } else { '/' }
    $r = Invoke-FsSmbTool -Tool 'smbcacls' -Arguments @("//$HostName/$Share", $p, '-A', $AuthFile, '--numeric')
    if ($r.exitCode -ne 0) { return $null }
    return (ConvertFrom-SmbCaclsNumeric -Lines $r.lines)
}

function Get-FsSubfolders {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$HostName, [Parameter(Mandatory)][string]$AuthFile, [Parameter(Mandatory)][string]$Share, [string]$RelativePath)
    # The folder is its own argument (-D), never part of the -c command string:
    # smbclient splits -c on ';' whatever the quoting, so a folder named
    # 'x;lcd ..;put ...' on a crawled share would otherwise run smbclient commands
    # as the crawler account. -D also fails the call when the folder cannot be
    # entered, where 'cd x; ls' went on and listed the share root instead.
    $smbArgs = @("//$HostName/$Share", '-A', $AuthFile)
    if ($RelativePath) { $smbArgs += @('-D', $RelativePath) }
    $r = Invoke-FsSmbTool -Tool 'smbclient' -Arguments ($smbArgs + @('-c', 'ls'))
    if ($r.exitCode -ne 0) { return $null }
    return (ConvertFrom-SmbClientListing -Lines $r.lines)
}

#endregion SMB

#region Ingest

function Register-FsSystem {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$SystemName, [string]$TenantKey)
    Write-Host "`nSystem:" -ForegroundColor Cyan
    Update-CrawlerProgress -Step 'Registering system' -Pct 3
    $rec = @{ systemType = 'FileServer'; displayName = $SystemName; enabled = $true; syncEnabled = $true }
    if ($TenantKey) { $rec['tenantId'] = $TenantKey }
    $result = Invoke-IngestAPI -Endpoint 'ingest/systems' -Body @{ syncMode = 'delta'; records = ConvertTo-JsonArray @($rec) }
    $id = if ($result.systemIds) { [int]$result.systemIds[0] } elseif ($result.systemId) { [int]$result.systemId } else { 0 }
    if ($id -le 0) { throw 'Could not resolve the file server system id after registration' }
    Write-Host "  File server system id: $id ($SystemName)" -ForegroundColor Green
    return $id
}

# SIDs → the linked Active Directory's accounts and groups, in chunks.
function Get-FsDirectoryMatches {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, [string[]]$Sids = @(), [int]$ChunkSize = 5000)
    $matched = @{}
    $linked = $true
    for ($i = 0; $i -lt [Math]::Max($Sids.Count, 1); $i += $ChunkSize) {
        $chunk = if ($Sids.Count -gt 0) { @($Sids[$i..([Math]::Min($i + $ChunkSize, $Sids.Count) - 1)]) } else { @() }
        $r = Invoke-IngestAPI -Endpoint 'ingest/directory-sids' -Body @{ systemId = $SystemId; sids = ConvertTo-JsonArray $chunk }
        if (-not $r.directoryLinked) { $linked = $false; break }
        foreach ($p in $r.matches.PSObject.Properties) {
            $matched[$p.Name] = @{ id = [string]$p.Value.id; kind = [string]$p.Value.kind; type = [string]$p.Value.type }
        }
    }
    return @{ linked = $linked; matches = $matched }
}

# One full-sync batch scoped to this system. Not -SkipWhenEmpty: an empty batch is
# how a full sync removes what the file server no longer has.
function Send-FsBatch {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Endpoint, [Parameter(Mandatory)][int]$SystemId, [hashtable]$Scope = @{}, $Records = @())
    Invoke-CrawlerIngestBatch -Endpoint $Endpoint -SystemId $SystemId -SyncMode 'full' -Scope $Scope -Records @($Records) | Out-Null
}

#endregion Ingest
