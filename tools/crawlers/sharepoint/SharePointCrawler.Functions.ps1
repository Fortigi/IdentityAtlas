<#
.SYNOPSIS
    Config, authentication and request helpers for the SharePoint Online crawler.

.DESCRIPTION
    SharePoint Online only accepts app-only tokens that were obtained with a
    certificate (a client secret gets "Unsupported app only token"), so the crawler
    signs a client assertion with the app's certificate (RFC 7523) and asks Entra ID
    for two tokens: one for https://<tenant>.sharepoint.com, one for Microsoft Graph.

    Invoke-SpoHttp is the only I/O boundary: tests replace it.
#>

#region Config
# The vaulted password as a SecureString; no password is an empty one.
function ConvertTo-SpoSecret {
    [CmdletBinding()]
    [OutputType([securestring])]
    param([AllowEmptyString()][AllowNull()][string]$Value)
    return [System.Net.NetworkCredential]::new('', [string]$Value).SecurePassword
}

# The vaulted certificate is either a base64 PFX (with the PFX password in `password`)
# or PEM text holding the certificate and its private key.
function Import-SpoCertificate {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Certificate, [securestring]$Password = [securestring]::new())
    $flags = [System.Security.Cryptography.X509Certificates.X509KeyStorageFlags]::EphemeralKeySet
    if ($Certificate -match '-----BEGIN') {
        $certPem = [regex]::Match($Certificate, '-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----').Value
        $keyPem = [regex]::Match($Certificate, '-----BEGIN (RSA |ENCRYPTED )?PRIVATE KEY-----[\s\S]+?-----END (RSA |ENCRYPTED )?PRIVATE KEY-----').Value
        if (-not $certPem -or -not $keyPem) { throw 'The PEM certificate must hold both the CERTIFICATE and its PRIVATE KEY' }
        if ($keyPem -match 'ENCRYPTED') {
            return [System.Security.Cryptography.X509Certificates.X509Certificate2]::CreateFromEncryptedPem($certPem, $keyPem, [System.Net.NetworkCredential]::new('', $Password).Password)
        }

        return [System.Security.Cryptography.X509Certificates.X509Certificate2]::CreateFromPem($certPem, $keyPem)
    }

    $bytes = [Convert]::FromBase64String(($Certificate -replace '\s', ''))
    $cert = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new($bytes, $Password, $flags)
    if (-not $cert.HasPrivateKey) { throw 'The PFX certificate has no private key' }
    return $cert
}

# tenantName accepts "contoso", "contoso.sharepoint.com" or the full https URL.
function Resolve-SpoTenantName {
    [CmdletBinding()]
    [OutputType([string])]
    param([string]$Value)
    $v = ([string]$Value).Trim().ToLowerInvariant() -replace '^https?://', '' -replace '/.*$', ''
    $v = $v -replace '-admin\.sharepoint\.com$', '' -replace '\.sharepoint\.com$', ''
    if ($v -notmatch '^[a-z0-9][a-z0-9-]{0,62}$') { throw "Not a SharePoint tenant name: '$Value'" }
    return $v
}

function ConvertTo-SpoUrlPatternList {
    [CmdletBinding()]
    param($Value)
    return ,@(@($Value) | Where-Object { $_ } | ForEach-Object { ([string]$_).Trim().TrimEnd('/').ToLowerInvariant() } | Where-Object { $_ })
}

# config.json → one settings hashtable with every default applied.
function Resolve-SpoConfig {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$ConfigPath)
    $cfg = Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json
    foreach ($f in 'tenantId', 'tenantName', 'clientId', 'certificate') {
        if (-not $cfg.$f) { throw "SharePoint crawler config is missing '$f'" }
    }

    $tenant = Resolve-SpoTenantName $cfg.tenantName
    return @{
        tenantId = ([string]$cfg.tenantId).ToLowerInvariant(); tenantName = $tenant; clientId = [string]$cfg.clientId
        certificate = [string]$cfg.certificate; password = [string]$cfg.password
        rootUrl = "https://$tenant.sharepoint.com"
        siteUrls = ConvertTo-SpoUrlPatternList $cfg.siteUrls
        excludeUrls = ConvertTo-SpoUrlPatternList $cfg.excludeUrls
        includeSubsites = if ($null -ne $cfg.includeSubsites) { [bool]$cfg.includeSubsites } else { $true }
        includeLists = if ($null -ne $cfg.includeLists) { [bool]$cfg.includeLists } else { $true }
        includeLimitedAccess = [bool]$cfg.includeLimitedAccess
        includeActivity = [bool]$cfg.includeActivity
        maxSubsiteDepth = if ($cfg.maxSubsiteDepth) { [int]$cfg.maxSubsiteDepth } else { 5 }
        configName = [string]$cfg._configName; systemName = [string]$cfg.systemName
        requestedMode = if ($cfg._syncMode) { [string]$cfg._syncMode } else { 'full' }
    }
}
#endregion Config

#region Auth
function ConvertTo-Base64Url {
    [CmdletBinding()]
    [OutputType([string])]
    param([Parameter(Mandatory)][byte[]]$Bytes)
    return [Convert]::ToBase64String($Bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

# The signed client assertion (RFC 7523) Entra ID accepts in place of a secret.
function New-SpoClientAssertion {
    [CmdletBinding()]
    [OutputType([string])]
    param(
        [Parameter(Mandatory)][System.Security.Cryptography.X509Certificates.X509Certificate2]$Certificate,
        [Parameter(Mandatory)][string]$ClientId,
        [Parameter(Mandatory)][string]$TokenEndpoint,
        [DateTimeOffset]$Now = [DateTimeOffset]::UtcNow
    )
    $enc = [System.Text.Encoding]::UTF8
    $header = @{ alg = 'RS256'; typ = 'JWT'; x5t = ConvertTo-Base64Url $Certificate.GetCertHash() } | ConvertTo-Json -Compress
    $iat = $Now.ToUnixTimeSeconds()
    $claims = @{ aud = $TokenEndpoint; iss = $ClientId; sub = $ClientId; jti = [guid]::NewGuid().ToString(); nbf = $iat; iat = $iat; exp = $iat + 600 } | ConvertTo-Json -Compress
    $unsigned = (ConvertTo-Base64Url $enc.GetBytes($header)) + '.' + (ConvertTo-Base64Url $enc.GetBytes($claims))
    $rsa = [System.Security.Cryptography.X509Certificates.RSACertificateExtensions]::GetRSAPrivateKey($Certificate)
    $sig = $rsa.SignData($enc.GetBytes($unsigned), [System.Security.Cryptography.HashAlgorithmName]::SHA256, [System.Security.Cryptography.RSASignaturePadding]::Pkcs1)
    return "$unsigned.$(ConvertTo-Base64Url $sig)"
}

# One app-only token per resource, refreshed five minutes before it runs out.
function Get-SpoAccessToken {
    [CmdletBinding()]
    [OutputType([string])]
    param([Parameter(Mandatory)][hashtable]$Session, [Parameter(Mandatory)][string]$Resource)
    $cached = $Session.tokens[$Resource]
    if ($cached -and $cached.expires -gt [DateTime]::UtcNow.AddMinutes(5)) { return $cached.token }
    $endpoint = "https://login.microsoftonline.com/$($Session.tenantId)/oauth2/v2.0/token"
    $body = @{
        client_id = $Session.clientId; scope = "$Resource/.default"; grant_type = 'client_credentials'
        client_assertion_type = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
        client_assertion = New-SpoClientAssertion -Certificate $Session.certificate -ClientId $Session.clientId -TokenEndpoint $endpoint
    }
    try { $r = Invoke-SpoHttp -Method POST -Uri $endpoint -Form $body }
    catch { throw (Get-SpoSignInError -Resource $Resource -Detail ([string]$_.ErrorDetails.Message) -Fallback $_.Exception.Message) }
    $Session.tokens[$Resource] = @{ token = $r.access_token; expires = [DateTime]::UtcNow.AddSeconds([int]$r.expires_in) }
    return $r.access_token
}

# The job error for a failed sign-in: Entra ID's own words instead of "400 (Bad Request)",
# and what to do for the two failures an admin can fix.
function Get-SpoSignInError {
    [CmdletBinding()]
    [OutputType([string])]
    param([Parameter(Mandatory)][string]$Resource, [string]$Detail, [string]$Fallback)
    $text = $Fallback
    try { $j = $Detail | ConvertFrom-Json; if ($j.error_description) { $text = ($j.error_description -split "`r?`n")[0] } } catch { $text = $Fallback }
    $hint = switch -Regex ($text) {
        'AADSTS500014' { ' The tenant has no active SharePoint Online subscription: give it a licence that includes SharePoint.'; break }
        'AADSTS700027|AADSTS700024' { ' The certificate is not (or no longer) on the app registration: upload its public key under Certificates & secrets.'; break }
        default { '' }
    }
    return "Sign-in for $Resource failed: $text$hint"
}

function New-SpoSession {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Settings)
    return @{
        tenantId = $Settings.tenantId; clientId = $Settings.clientId; rootUrl = $Settings.rootUrl
        certificate = Import-SpoCertificate -Certificate $Settings.certificate -Password (ConvertTo-SpoSecret $Settings.password)
        tokens = @{}; calls = 0
    }
}
#endregion Auth

#region Requests
# THE I/O boundary. -Form posts form fields; -Body posts JSON. Retries throttling.
function Invoke-SpoHttp {
    [CmdletBinding()]
    param([string]$Method = 'GET', [Parameter(Mandatory)][string]$Uri, [hashtable]$Headers = @{}, [hashtable]$Form, $Body, [int]$MaxRetries = 5)
    for ($attempt = 0; ; $attempt++) {
        try {
            $a = @{ Method = $Method; Uri = $Uri; Headers = $Headers; TimeoutSec = 120 }
            if ($Form) { $a.Body = $Form; $a.ContentType = 'application/x-www-form-urlencoded' }
            elseif ($null -ne $Body) { $a.Body = ($Body | ConvertTo-Json -Depth 10 -Compress); $a.ContentType = 'application/json' }
            return Invoke-RestMethod @a
        }
        catch {
            $status = [int]$_.Exception.Response.StatusCode
            if ($status -notin 429, 503 -or $attempt -ge $MaxRetries) { throw }
            $wait = Get-SpoRetryWait -Response $_.Exception.Response -Attempt $attempt
            Write-Host "  throttled ($status) — waiting $wait s" -ForegroundColor Yellow
            Start-Sleep -Seconds $wait
        }
    }
}

function Get-SpoRetryWait {
    [CmdletBinding()]
    [OutputType([int])]
    param($Response, [int]$Attempt)
    $ra = $null
    try { $ra = $Response.Headers.RetryAfter.Delta.TotalSeconds } catch { $ra = $null }
    if ($ra -gt 0) { return [int][Math]::Ceiling($ra) }
    return [int][Math]::Min(60, [Math]::Pow(2, $Attempt + 1))
}

# GET a SharePoint REST url (odata=nometadata) and follow odata.nextLink.
# RETURNS the rows of a collection, or the single object.
function Invoke-SpoRest {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Session, [Parameter(Mandatory)][string]$Url)
    $headers = @{ Authorization = "Bearer $(Get-SpoAccessToken -Session $Session -Resource $Session.rootUrl)"; Accept = 'application/json;odata=nometadata' }
    $rows = [System.Collections.Generic.List[object]]::new()
    $next = $Url
    while ($next) {
        $Session.calls++
        $r = Invoke-SpoHttp -Uri $next -Headers $headers
        if ($null -eq $r.value -and -not ($r.PSObject.Properties.Name -contains 'value')) { return $r }
        foreach ($v in @($r.value)) { $rows.Add($v) }
        $next = $r.'odata.nextLink'
    }
    return $rows.ToArray()
}

function Invoke-SpoGraph {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Session, [string]$Method = 'GET', [Parameter(Mandatory)][string]$Path, $Body)
    $headers = @{ Authorization = "Bearer $(Get-SpoAccessToken -Session $Session -Resource 'https://graph.microsoft.com')" }
    $Session.calls++
    return Invoke-SpoHttp -Method $Method -Uri "https://graph.microsoft.com/v1.0$Path" -Headers $headers -Body $Body
}
#endregion Requests

#region Ingest
function Register-SpoSystem {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Settings)
    Update-CrawlerProgress -Step 'Registering system' -Pct 3
    $name = Get-CrawlerSystemName -TypeDefault "SharePoint Online ($($Settings.tenantName))" -ConfigName $Settings.configName -SystemName $Settings.systemName
    # tenantId = the Entra tenant: the API links this system to that tenant's Entra ID
    # system (Systems.directorySystemId), so it references Entra's users and groups
    # instead of owning copies of them.
    $r = Invoke-IngestAPI -Endpoint 'ingest/systems' -Body @{
        syncMode = 'delta'
        records = ConvertTo-JsonArray @(@{ systemType = 'SharePoint'; displayName = $name; tenantId = $Settings.tenantId; enabled = $true; syncEnabled = $true })
    }
    $id = if ($r.systemIds) { [int]$r.systemIds[0] } elseif ($r.systemId) { [int]$r.systemId } else { 0 }
    if ($id -le 0) { throw 'Could not resolve the SharePoint system id after registration' }
    Write-Host "  SharePoint system id: $id ($name)" -ForegroundColor Green
    return $id
}

# One full-sync batch scoped to this system. Not -SkipWhenEmpty: an empty full batch
# is how a site that is gone takes its rows with it.
function Send-SpoBatch {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Endpoint, [Parameter(Mandatory)][int]$SystemId, [hashtable]$Scope = @{}, $Records = @(), [string]$SyncMode = 'full')
    Invoke-CrawlerIngestBatch -Endpoint $Endpoint -SystemId $SystemId -SyncMode $SyncMode -Scope $Scope -Records @($Records) | Out-Null
}
#endregion Ingest
