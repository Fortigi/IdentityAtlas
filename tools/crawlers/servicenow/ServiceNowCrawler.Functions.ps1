<#
.SYNOPSIS
    Config, connection, paged reads and ingest helpers for the ServiceNow crawler.

.DESCRIPTION
    The only I/O boundaries are Invoke-ServiceNowRequest (the instance) and the shared
    Invoke-IngestAPI / Invoke-CrawlerIngestBatch (Identity Atlas). Everything else is
    a decision over plain values and unit-tests without either.
#>

. (Join-Path $PSScriptRoot '..' 'shared' 'Assert-FGPublicUrl.ps1')

$script:ServiceNowDefaultAnchorField = 'u_entra_object_id'
$script:ServiceNowObjectKeys = @('users', 'groups', 'roles', 'groupMembers', 'roleAssignments', 'groupOwners', 'entraLinks', 'businessApps')

#region Config

function Resolve-ServiceNowConfig {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$ConfigPath)
    $cfg = Get-Content $ConfigPath -Raw | ConvertFrom-Json
    return (ConvertTo-ServiceNowSettings -Cfg $cfg)
}

# The instance root: scheme + host, no trailing slash or path. A bare instance name
# ("dev12345") becomes https://dev12345.service-now.com.
function Get-ServiceNowBaseUrl {
    [CmdletBinding()]
    param([string]$Value)
    $v = ([string]$Value).Trim().TrimEnd('/')
    if (-not $v) { throw 'baseUrl is required' }
    if ($v -notmatch '://') {
        if ($v -notmatch '\.') { $v = "$v.service-now.com" }
        $v = "https://$v"
    }
    $uri = $null
    if (-not [Uri]::TryCreate($v, [UriKind]::Absolute, [ref]$uri)) { throw "baseUrl is not a valid URL: $Value" }
    return "$($uri.Scheme)://$($uri.Authority)"
}

function Get-ServiceNowObjectSelection {
    [CmdletBinding()]
    param($Selected)
    $sync = @{}
    foreach ($k in $script:ServiceNowObjectKeys) {
        $v = if ($null -eq $Selected) { $null } elseif ($Selected -is [System.Collections.IDictionary]) { $Selected[$k] } else { $Selected.$k }
        $sync[$k] = ($null -eq $v) -or [bool]$v
    }
    return $sync
}

function ConvertTo-ServiceNowSettings {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Cfg)
    $method = if ($Cfg.authMethod) { [string]$Cfg.authMethod } else { 'BasicAuth' }
    if ($method -notin @('BasicAuth', 'OAuth2CC')) { throw "authMethod must be BasicAuth or OAuth2CC, not '$method'" }
    $pageSize = 1000
    if ($Cfg.pageSize) { $pageSize = [Math]::Min(10000, [Math]::Max(100, [int]$Cfg.pageSize)) }
    # $null (not configured) → the default field; '' (explicitly blank) → no Entra linking.
    $anchor = if ($null -eq $Cfg.entraAnchorField) { $script:ServiceNowDefaultAnchorField } else { ([string]$Cfg.entraAnchorField).Trim() }
    if ($anchor -and $anchor -notmatch '^[A-Za-z0-9_]+$') { throw "entraAnchorField must be a field name (letters, digits, _), not '$anchor'" }
    $policy = Get-FGUrlPolicyParam -Cfg $Cfg
    return @{
        cfg                 = $Cfg
        baseUrl             = Get-ServiceNowBaseUrl $Cfg.baseUrl
        authMethod          = $method
        pageSize            = $pageSize
        anchorField         = $anchor
        entraTenantId       = ([string]$Cfg.entraTenantId).Trim()
        sync                = Get-ServiceNowObjectSelection -Selected $Cfg.selectedObjects
        requestedMode       = if ($Cfg._syncMode) { [string]$Cfg._syncMode } else { 'full' }
        allowPrivateNetwork = $policy.AllowPrivateNetwork
        allowInsecureHttp   = $policy.AllowInsecureHttp
    }
}

#endregion Config

#region Connection

# Basic auth header, or an OAuth2 client-credentials token from the instance's
# /oauth_token.do. Returns the session every request uses.
function Connect-ServiceNowInstance {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings)
    $cfg = $Settings.cfg
    Assert-FGPublicUrl -Url $Settings.baseUrl -Label 'baseUrl' -AllowPrivateNetwork:$Settings.allowPrivateNetwork -AllowInsecureHttp:$Settings.allowInsecureHttp
    $session = @{ baseUrl = $Settings.baseUrl; headers = @{ Accept = 'application/json' } }
    if ($Settings.authMethod -eq 'BasicAuth') {
        if (-not $cfg.username -or -not $cfg.password) { throw 'username and password are required for BasicAuth' }
        $pair = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("$($cfg.username):$($cfg.password)"))
        $session.headers.Authorization = "Basic $pair"
        return $session
    }
    if (-not $cfg.clientId -or -not $cfg.clientSecret) { throw 'clientId and clientSecret are required for OAuth2CC' }
    $token = Invoke-RestMethod -Method Post -Uri "$($Settings.baseUrl)/oauth_token.do" -MaximumRedirection 0 -ContentType 'application/x-www-form-urlencoded' -Body @{
        grant_type = 'client_credentials'; client_id = [string]$cfg.clientId; client_secret = [string]$cfg.clientSecret
    }
    if (-not $token.access_token) { throw 'The instance returned no access token' }
    $session.headers.Authorization = "Bearer $($token.access_token)"
    return $session
}

# What to tell the operator for a failed call. 401 on Brazil+ releases is nearly
# always the basic-auth restriction, not a wrong password.
function Get-ServiceNowFailureMessage {
    [CmdletBinding()]
    param([int]$Status, [string]$Path)
    switch ($Status) {
        401 { return "401 Unauthorized on $Path. Check the password. Since the Brazil release ServiceNow only accepts basic auth for users with the role snc_basic_auth_api_access, or for web-service-only accounts." }
        403 { return "403 Forbidden on $Path. The account needs read access to this table (the roles snc_read_only and itil read every table this crawler uses; ACLs on sys_user_has_role may need admin or user_admin)." }
        default { return "HTTP $Status on $Path" }
    }
}

# True when a status is worth retrying (rate limit, transient server error).
function Test-ServiceNowRetryable {
    [CmdletBinding()]
    [OutputType([bool])]
    param([int]$Status)
    return $Status -eq 429 -or ($Status -ge 500 -and $Status -le 504)
}

# One GET against the instance. Retries 429 / 5xx with back-off; anything else throws
# an operator-facing message.
function Invoke-ServiceNowRequest {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Session, [Parameter(Mandatory)][string]$Path, [int]$MaxAttempts = 5, [int]$BaseDelaySeconds = 2)
    $uri = "$($Session.baseUrl)$Path"
    for ($attempt = 1; ; $attempt++) {
        try {
            return Invoke-RestMethod -Method Get -Uri $uri -Headers $Session.headers -MaximumRedirection 0 -TimeoutSec 300
        }
        catch {
            $status = 0
            if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
            if ((Test-ServiceNowRetryable -Status $status) -and $attempt -lt $MaxAttempts) {
                $delay = $BaseDelaySeconds * [Math]::Pow(2, $attempt - 1)
                Write-Host "  HTTP $status on $Path - retrying in $delay s" -ForegroundColor Yellow
                Start-Sleep -Seconds $delay
                continue
            }
            if ($status -gt 0) { throw (Get-ServiceNowFailureMessage -Status $status -Path ($Path -replace '\?.*$', '')) }
            throw
        }
    }
}

# The Table API path for one page. Ordered by sys_id so offset paging is stable while
# records are added; reference fields come back as plain sys_ids.
function Get-ServiceNowTablePath {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Table, [Parameter(Mandatory)][string[]]$Fields, [string]$Query = '', [int]$Limit = 1000, [int]$Offset = 0,
        [ValidateSet('false', 'all')][string]$DisplayValue = 'false')
    $q = if ($Query) { "$Query^ORDERBYsys_id" } else { 'ORDERBYsys_id' }
    $f = ($Fields -join ',')
    return "/api/now/table/$Table" + '?sysparm_query=' + [Uri]::EscapeDataString($q) + '&sysparm_fields=' + [Uri]::EscapeDataString($f) +
        "&sysparm_limit=$Limit&sysparm_offset=$Offset&sysparm_exclude_reference_link=true&sysparm_display_value=$DisplayValue&sysparm_no_count=true"
}

# Every row of a table, page by page.
function Read-ServiceNowTable {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Session, [Parameter(Mandatory)][string]$Table, [Parameter(Mandatory)][string[]]$Fields, [string]$Query = '', [int]$PageSize = 1000, [string]$Label,
        [ValidateSet('false', 'all')][string]$DisplayValue = 'false')
    $rows = [System.Collections.Generic.List[object]]::new()
    for ($offset = 0; ; $offset += $PageSize) {
        $res = Invoke-ServiceNowRequest -Session $Session -Path (Get-ServiceNowTablePath -Table $Table -Fields $Fields -Query $Query -Limit $PageSize -Offset $offset -DisplayValue $DisplayValue)
        $page = @($res.result)
        foreach ($r in $page) { $rows.Add($r) }
        if ($page.Count -lt $PageSize) { break }
    }
    Write-Host "  $($rows.Count) $(if ($Label) { $Label } else { $Table }) read" -ForegroundColor Green
    return ,$rows
}

# The name of a role the account may not read, from one row that references it: ServiceNow
# still returns a reference's display value when the referenced row is hidden. $null if none.
function Read-ServiceNowReferenceName {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Session, [Parameter(Mandatory)][string]$Table, [Parameter(Mandatory)][string]$Field, [Parameter(Mandatory)][string]$SysId)
    $q = [uri]::EscapeDataString("$Field=$SysId")
    $res = Invoke-ServiceNowRequest -Session $Session -Path "/api/now/table/$Table`?sysparm_query=$q&sysparm_fields=$Field&sysparm_limit=1&sysparm_display_value=all&sysparm_exclude_reference_link=true"
    $row = @($res.result) | Select-Object -First 1
    if (-not $row) { return $null }
    $name = Get-ServiceNowString $row.$Field.display_value
    if ($name) { return $name } else { return $null }
}

#endregion Connection

#region Identity Atlas

# Deterministic-id namespace: the sys_id is unique per instance, the prefix keeps two
# instances apart and makes every re-run land on the same rows.
function Get-ServiceNowIdPrefix {
    [CmdletBinding()]
    param([int]$SystemId)
    return "servicenow-sys$SystemId"
}

# The instance is one system, keyed on its host. Deliberately NOT the Entra tenant
# id: a system registered under a tenant id is linked to that directory as a
# dependent (systemBoundary.js) and may then not own principals — ServiceNow keeps
# its own accounts.
function Register-ServiceNowSystem {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$BaseUrl, [Parameter(Mandatory)][string]$SystemName)
    Write-Host "`nSystem:" -ForegroundColor Cyan
    Update-CrawlerProgress -Step 'Registering system' -Pct 5
    $tenantKey = ([Uri]$BaseUrl).Host.ToLowerInvariant()
    $result = Invoke-IngestAPI -Endpoint 'ingest/systems' -Body @{
        syncMode = 'delta'
        records  = ConvertTo-JsonArray @(@{ systemType = 'ServiceNow'; displayName = $SystemName; tenantId = $tenantKey; enabled = $true; syncEnabled = $true })
    }
    $id = if ($result.systemIds) { [int]$result.systemIds[0] } elseif ($result.systemId) { [int]$result.systemId } else { 0 }
    if ($id -le 0) { throw 'Could not resolve the ServiceNow system id after registration' }
    Write-Host "  ServiceNow system id: $id ($SystemName)" -ForegroundColor Green
    return $id
}

# Full-sync batch with deterministic ids. Never -SkipWhenEmpty: an empty batch is how
# a full sync removes what the instance no longer has.
function Send-ServiceNowBatch {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Endpoint, [Parameter(Mandatory)][int]$SystemId, [hashtable]$Scope = @{}, $Records = @())
    Invoke-CrawlerIngestBatch -Endpoint $Endpoint -SystemId $SystemId -SyncMode 'full' -Scope $Scope -Records @($Records) `
        -IdGeneration 'deterministic' -IdPrefix (Get-ServiceNowIdPrefix -SystemId $SystemId) | Out-Null
}

# Which of these Entra object ids Identity Atlas has loaded for the tenant. Returns
# $null when no Entra ID data is there at all (then nothing can be linked yet).
function Get-ServiceNowEntraPresence {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$TenantId, [string[]]$ObjectIds = @(), [int]$ChunkSize = 2000)
    $present = [System.Collections.Generic.List[string]]::new()
    for ($i = 0; $i -lt $ObjectIds.Count; $i += $ChunkSize) {
        $chunk = @($ObjectIds[$i..([Math]::Min($i + $ChunkSize, $ObjectIds.Count) - 1)])
        $res = Invoke-IngestAPI -Endpoint 'ingest/principals-presence' -Body @{ tenantId = $TenantId; ids = $chunk }
        if (-not $res.crawlerDataAvailable) { return $null }
        foreach ($id in @($res.present)) { $present.Add([string]$id) }
    }
    return ,$present
}

#endregion Identity Atlas
