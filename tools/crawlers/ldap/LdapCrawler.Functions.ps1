<#
.SYNOPSIS
    Connection, paged search and ingest helpers for the LDAP (Active Directory) crawler.

.DESCRIPTION
    The only live I/O boundary is Invoke-LdapSearchStream: it runs one paged LDAP
    search and hands each page to a callback as attribute bags (see
    LdapCrawler.Transform.ps1). Tests replace that one function and run everything
    else for real.

    TLS. On Windows the connection validates the server certificate itself
    (VerifyServerCertificate), against the configured CA when one is given. On
    Linux — the worker container — System.DirectoryServices.Protocols runs on
    OpenLDAP, which does not support that callback; there the CA and the
    "accept any certificate" switch are handed to OpenLDAP through LDAPTLS_CACERT /
    LDAPTLS_REQCERT. OpenLDAP reads those once per process, which is safe here
    because every crawler job runs in a fresh pwsh process.
#>

#region Configuration

# Read the dispatcher's config file and settle every default in one place.
function Resolve-LdapConfig {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$ConfigPath)
    $cfg = Get-Content $ConfigPath -Raw | ConvertFrom-Json
    return (ConvertTo-LdapSettings -Cfg $cfg)
}

# Pure: config object → settings with defaults applied.
function ConvertTo-LdapSettings {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Cfg)
    $security = if ($Cfg.security) { ([string]$Cfg.security).ToLowerInvariant() } else { 'ldaps' }
    if ($security -notin @('ldaps', 'starttls', 'none')) { throw "Unknown security mode '$($Cfg.security)': use ldaps, starttls or none" }
    $port = if ($Cfg.port) { [int]$Cfg.port } elseif ($security -eq 'ldaps') { 636 } else { 389 }

    $sel = $Cfg.selectedObjects
    $pick = { param($name) if ($sel -and $null -ne $sel.$name) { [bool]$sel.$name } else { $true } }

    $requestedMode = if ($Cfg._syncMode) { [string]$Cfg._syncMode } else { 'full' }
    return @{
        cfg           = $Cfg
        host          = ([string]$Cfg.host).Trim()
        port          = $port
        security      = $security
        baseDn        = ([string]$Cfg.baseDn).Trim()
        pageSize      = if ($Cfg.pageSize) { [int]$Cfg.pageSize } else { 500 }
        timeout       = if ($Cfg.timeoutSeconds) { [int]$Cfg.timeoutSeconds } else { 120 }
        requestedMode = $requestedMode
        sync          = @{
            users        = & $pick 'users'
            computers    = & $pick 'computers'
            groups       = & $pick 'groups'
            groupMembers = & $pick 'groupMembers'
            groupOwners  = & $pick 'groupOwners'
        }
    }
}

#endregion Configuration

#region Connection

# Turn a PEM bundle into certificates (one or more BEGIN CERTIFICATE blocks).
function ConvertFrom-LdapPem {
    [CmdletBinding()]
    param([string]$Pem)
    $certs = [System.Collections.Generic.List[System.Security.Cryptography.X509Certificates.X509Certificate2]]::new()
    if (-not $Pem) { return ,@() }
    $blocks = [regex]::Matches($Pem, '-----BEGIN CERTIFICATE-----\s*([A-Za-z0-9+/=\s]+?)\s*-----END CERTIFICATE-----')
    foreach ($b in $blocks) {
        $der = [Convert]::FromBase64String(($b.Groups[1].Value -replace '\s', ''))
        $certs.Add([System.Security.Cryptography.X509Certificates.X509Certificate2]::new($der))
    }
    if ($certs.Count -eq 0) { throw 'caCertificate holds no PEM certificate (expected -----BEGIN CERTIFICATE----- ... -----END CERTIFICATE-----)' }
    return ,@($certs)
}

# Chain the server certificate to one of the configured CAs (custom trust store,
# so the machine's own roots neither help nor hurt). Name checking stays with the
# TLS layer.
function Test-LdapServerCertificate {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Certificate, [Parameter(Mandatory)]$TrustedCas)
    $chain = [System.Security.Cryptography.X509Certificates.X509Chain]::new()
    try {
        $chain.ChainPolicy.TrustMode = [System.Security.Cryptography.X509Certificates.X509ChainTrustMode]::CustomRootTrust
        $chain.ChainPolicy.RevocationMode = [System.Security.Cryptography.X509Certificates.X509RevocationMode]::NoCheck
        foreach ($ca in $TrustedCas) { [void]$chain.ChainPolicy.CustomTrustStore.Add($ca) }
        $leaf = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new($Certificate)
        return $chain.Build($leaf)
    }
    finally { $chain.Dispose() }
}

# Set a variable in the NATIVE process environment, where libldap reads it.
# On Unix, $env: / Environment.SetEnvironmentVariable change only .NET's own copy:
# OpenLDAP never sees them, and LDAPTLS_* set that way silently does nothing (the
# bind then fails with "unable to get local issuer certificate"). libldap reads
# the environment once, on its first use, so this must run before the connection.
function Set-LdapNativeEnvironment {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Name, [Parameter(Mandatory)][string]$Value)
    Set-Item -Path "env:$Name" -Value $Value
    if ($IsWindows) { return }
    if (-not ('IaLdap.Native' -as [type])) {
        Add-Type -Namespace IaLdap -Name Native -MemberDefinition @'
[DllImport("libc", SetLastError = true)] public static extern int setenv(string name, string value, int overwrite);
[DllImport("libc")] public static extern IntPtr getenv(string name);
'@
    }
    if ([IaLdap.Native]::setenv($Name, $Value, 1) -ne 0) { throw "setenv $Name failed" }
}

# Hand the CA / skip switch to OpenLDAP (Linux). Writes the PEM to a private temp
# file and returns its path so the caller can remove it after the run.
function Set-LdapOpenLdapTrust {
    [CmdletBinding()]
    param([string]$CaPem, [bool]$SkipValidation)
    $path = $null
    if ($SkipValidation) {
        Set-LdapNativeEnvironment -Name LDAPTLS_REQCERT -Value 'never'
    }
    elseif ($CaPem) {
        [void](ConvertFrom-LdapPem -Pem $CaPem)
        $path = Join-Path ([IO.Path]::GetTempPath()) ("ia-ldap-ca-{0}.pem" -f [guid]::NewGuid())
        Set-Content -Path $path -Value $CaPem -NoNewline
        Set-LdapNativeEnvironment -Name LDAPTLS_CACERT -Value $path
        Set-LdapNativeEnvironment -Name LDAPTLS_REQCERT -Value 'demand'
    }

    return $path
}

# The bind account from the config (the dispatcher injects the vaulted password
# into the job config) as a PSCredential, so the password is not passed around
# as a bare string.
function New-LdapCredential {
    [CmdletBinding()]
    [OutputType([PSCredential])]
    param([Parameter(Mandatory)]$Cfg)
    $user = ([string]$Cfg.username).Trim()
    if (-not $user) { throw 'username is required' }
    if (-not $Cfg.password) { throw 'password is required' }
    $secure = [System.Security.SecureString]::new()
    foreach ($ch in ([string]$Cfg.password).ToCharArray()) { $secure.AppendChar($ch) }
    $secure.MakeReadOnly()
    return [PSCredential]::new($user, $secure)
}

# Open and bind the connection. Returns @{ connection; caFile }.
function Connect-LdapDirectory {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][PSCredential]$Credential)
    Add-Type -AssemblyName System.DirectoryServices.Protocols
    $cfg = $Settings.cfg
    $skip = [bool]$cfg.skipCertificateValidation
    $caPem = [string]$cfg.caCertificate
    $caFile = $null
    if ($Settings.security -ne 'none' -and -not $IsWindows) {
        $caFile = Set-LdapOpenLdapTrust -CaPem $caPem -SkipValidation $skip
    }

    $id = [System.DirectoryServices.Protocols.LdapDirectoryIdentifier]::new($Settings.host, $Settings.port)
    $conn = [System.DirectoryServices.Protocols.LdapConnection]::new($id)
    $conn.SessionOptions.ProtocolVersion = 3
    $conn.SessionOptions.ReferralChasing = [System.DirectoryServices.Protocols.ReferralChasingOptions]::None
    $conn.Timeout = [TimeSpan]::FromSeconds($Settings.timeout)
    $conn.AuthType = [System.DirectoryServices.Protocols.AuthType]::Basic
    $conn.Credential = $Credential.GetNetworkCredential()

    if ($Settings.security -ne 'none' -and $IsWindows -and ($skip -or $caPem)) {
        $cas = if ($skip) { @() } else { ConvertFrom-LdapPem -Pem $caPem }
        # Delegate (connection, certificate): only the certificate matters.
        $conn.SessionOptions.VerifyServerCertificate = {
            if ($skip) { return $true }
            return (Test-LdapServerCertificate -Certificate $args[1] -TrustedCas $cas)
        }.GetNewClosure()
    }

    if ($Settings.security -eq 'ldaps') { $conn.SessionOptions.SecureSocketLayer = $true }
    elseif ($Settings.security -eq 'starttls') { $conn.SessionOptions.StartTransportLayerSecurity($null) }
    else { Write-Host "  WARNING: unencrypted LDAP — the bind password crosses the network in clear text" -ForegroundColor Yellow }

    try { $conn.Bind() }
    catch {
        $conn.Dispose()
        if ($caFile) { Remove-Item -LiteralPath $caFile -ErrorAction SilentlyContinue }
        $ex = $_.Exception
        if ($ex.InnerException) { $ex = $ex.InnerException }
        throw (Get-LdapBindFailureMessage -Settings $Settings -Message $ex.Message)
    }
    return @{ connection = $conn; caFile = $caFile }
}

# "The LDAP server is unavailable" is what a failed TLS handshake looks like too,
# so it says nothing a user can act on. Name the likely causes, and the most common
# one first: a certificate checked against an IP address it does not list.
function Get-LdapBindFailureMessage {
    param([Parameter(Mandatory)]$Settings, [string]$Message)
    $where = "$($Settings.host):$($Settings.port)"
    if ($Message -notmatch 'unavailable') { return "Could not bind to ${where}: $Message" }
    $text = "Could not connect to $where ($Message)."
    if ($Settings.security -eq 'none') { return "$text Check that the host is reachable on that port." }
    $text += ' Check that the host is reachable on that port and that its certificate is trusted (set the CA certificate).'
    if ($Settings.host -match '^\d{1,3}(\.\d{1,3}){3}$|:') {
        $text += " The certificate is checked against the host name you entered, and $($Settings.host) is an IP address: use the name the domain controller's certificate is issued to."
    }
    return $text
}

#endregion Connection

#region Search

# Text attributes come back as strings; these four are binary.
$script:LdapBinaryAttributes = @('objectguid', 'objectsid', 'ms-ds-consistencyguid', 'sidhistory')

# A SearchResultEntry → attribute bag (lower-case name → array of values).
function ConvertFrom-LdapSearchEntry {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Entry)
    $bag = @{ distinguishedname = @([string]$Entry.DistinguishedName) }
    foreach ($name in $Entry.Attributes.AttributeNames) {
        $key = ([string]$name).ToLowerInvariant()
        # A ranged attribute (member;range=0-1499) is never requested; skip defensively.
        if ($key.Contains(';')) { continue }
        $attr = $Entry.Attributes[$name]
        if ($script:LdapBinaryAttributes -contains $key) { $bag[$key] = @($attr.GetValues([byte[]])) }
        else { $bag[$key] = @($attr.GetValues([string])) }
    }

    return $bag
}

# THE I/O boundary: one paged subtree search. Each page goes to -OnPage as an
# array of attribute bags. Returns the number of entries read.
function Invoke-LdapSearchStream {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]$Connection,
        [Parameter(Mandatory)][string]$BaseDn,
        [Parameter(Mandatory)][string]$Filter,
        [Parameter(Mandatory)][string[]]$Attributes,
        [int]$PageSize = 500,
        [Parameter(Mandatory)][scriptblock]$OnPage
    )
    $count = 0
    $cookie = $null
    do {
        $req = [System.DirectoryServices.Protocols.SearchRequest]::new($BaseDn, $Filter, [System.DirectoryServices.Protocols.SearchScope]::Subtree, $Attributes)
        $page = [System.DirectoryServices.Protocols.PageResultRequestControl]::new($PageSize)
        if ($cookie) { $page.Cookie = $cookie }
        [void]$req.Controls.Add($page)
        $resp = $Connection.SendRequest($req)
        $bags = @(foreach ($e in $resp.Entries) { ConvertFrom-LdapSearchEntry -Entry $e })
        $count += $bags.Count
        if ($bags.Count -gt 0) { & $OnPage $bags }
        $cookie = ($resp.Controls | Where-Object { $_ -is [System.DirectoryServices.Protocols.PageResultResponseControl] } | Select-Object -First 1).Cookie
    } while ($cookie -and $cookie.Length -gt 0)
    return $count
}

#endregion Search

#region Ingest

# Register (or find) this directory's system; returns its id. Keyed on the base
# DN, so moving the crawler to another domain controller of the same domain keeps
# the system, and a crawler on another domain gets its own.
function Register-LdapSystem {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$TenantKey, [Parameter(Mandatory)][string]$SystemName)
    Write-Host "`nSystem:" -ForegroundColor Cyan
    Update-CrawlerProgress -Step 'Registering system' -Pct 5
    $result = Invoke-IngestAPI -Endpoint 'ingest/systems' -Body @{
        syncMode = 'delta'
        records  = ConvertTo-JsonArray @(@{ systemType = 'ActiveDirectory'; displayName = $SystemName; tenantId = $TenantKey; enabled = $true; syncEnabled = $true })
    }
    $id = if ($result.systemIds) { [int]$result.systemIds[0] } elseif ($result.systemId) { [int]$result.systemId } else { 0 }
    if ($id -le 0) { throw 'Could not resolve the Active Directory system id after registration' }
    Write-Host "  Active Directory system id: $id ($SystemName)" -ForegroundColor Green
    return $id
}

# One full-sync batch scoped to this system. Deliberately NOT -SkipWhenEmpty: an
# empty batch is how a full sync removes what the directory no longer has.
function Send-LdapBatch {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Endpoint, [Parameter(Mandatory)][int]$SystemId, [hashtable]$Scope = @{}, $Records = @())
    Invoke-CrawlerIngestBatch -Endpoint $Endpoint -SystemId $SystemId -SyncMode 'full' -Scope $Scope -Records @($Records) | Out-Null
}

#endregion Ingest
