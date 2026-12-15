<#
.SYNOPSIS
    Odoo REST client (JSON-2 API), paging, config resolution and the ingest adapter.

.DESCRIPTION
    Dot-sourced into Start-OdooCrawler.ps1's scope so the entry point stays a thin
    orchestrator and everything worth testing is reachable from Pester by mocking a
    named command boundary (Invoke-RestMethod / Invoke-IngestAPI /
    Invoke-CrawlerIngestBatch).

    Odoo 19+ serves the JSON-2 API: POST <base>/json/2/<model>/<method> with an
    "Authorization: bearer <api key>" header and the method's keyword arguments as
    the JSON body. When one server hosts several databases the target database is
    named in the X-Odoo-Database header.

    Requires the shared ingest helpers (tools/crawlers/shared/Invoke-CrawlerIngest.ps1)
    for Invoke-IngestAPI, Invoke-CrawlerIngestBatch, ConvertTo-JsonArray and the one
    canonical transient-retry rule (Test-TransientHttpStatus).
#>

$script:OdooSession = $null

# Assert-FGPublicUrl (SSRF guard, SEC-2026-09 M-03).
. (Join-Path $PSScriptRoot '..' 'shared' 'Assert-FGPublicUrl.ps1')
# Get-CrawlerSystemName — shared crawler-name-before-type-literal rule (#1240).
. (Join-Path $PSScriptRoot '..' 'shared' 'Get-CrawlerSystemName.ps1')

#region Connection

# Normalise the configured URL: strip trailing slashes, and a pasted '/odoo' or
# '/web' UI path, so '<base>/json/2/...' is always the API root.
function Get-OdooBaseUrl {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$BaseUrl)
    return ($BaseUrl.Trim().TrimEnd('/') -replace '/(odoo|web)([/?#].*)?$', '')
}

function Connect-OdooAPI {
    <#
    .SYNOPSIS
        Store the Odoo session (base URL, API key, database) for later calls.
    #>
    [CmdletBinding()]
    Param(
        [Parameter(Mandatory)] [string]$BaseUrl,
        [Parameter(Mandatory)] [string]$ApiKey,
        [string]$Database = '',
        [int]$TimeoutSec  = 120,
        # Opt-ins from the crawler config (Get-FGUrlPolicyParam): reach a private /
        # loopback address, or use plain http. Metadata addresses are never allowed.
        [switch]$AllowPrivateNetwork,
        [switch]$AllowInsecureHttp
    )
    Assert-FGPublicUrl -Url $BaseUrl -Label 'baseUrl' -AllowPrivateNetwork:$AllowPrivateNetwork -AllowInsecureHttp:$AllowInsecureHttp
    if (-not $ApiKey.Trim()) { throw "Odoo: apiKey is required" }
    $script:OdooSession = @{
        BaseUrl    = Get-OdooBaseUrl -BaseUrl $BaseUrl
        AuthHeader = "bearer $($ApiKey.Trim())"
        Database   = $Database.Trim()
        TimeoutSec = $TimeoutSec
    }
    Write-Host "  Odoo: connecting to $($script:OdooSession.BaseUrl)" -ForegroundColor Green
}

function Get-OdooHeaders {
    [CmdletBinding()]
    param()
    if ($null -eq $script:OdooSession) { throw "Odoo: not connected. Call Connect-OdooAPI first." }
    $headers = @{ Authorization = $script:OdooSession.AuthHeader; Accept = 'application/json' }
    if ($script:OdooSession.Database) { $headers['X-Odoo-Database'] = $script:OdooSession.Database }
    return $headers
}

#endregion Connection

#region Requests

# One JSON-2 call with the shared transient-retry rule. A non-transient failure
# (401/403/404/422) is re-thrown with the status and model.method, never the key.
function Invoke-OdooRequest {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$Model,
        [Parameter(Mandatory)][string]$Method,
        [hashtable]$Body = @{},
        [int]$MaxRetries = 4
    )
    $uri = "$($script:OdooSession.BaseUrl)/json/2/$Model/$Method"
    $json = $Body | ConvertTo-Json -Depth 10 -Compress
    $attempt = 0
    while ($true) {
        $attempt++
        try {
            return Invoke-RestMethod -Uri $uri -Method Post -Headers (Get-OdooHeaders) -ContentType 'application/json' `
                -Body $json -TimeoutSec $script:OdooSession.TimeoutSec -ErrorAction Stop
        } catch {
            $status = $null
            try { $status = $_.Exception.Response.StatusCode.value__ } catch {}
            if ((Test-TransientHttpStatus $status) -and $attempt -le $MaxRetries) {
                $delay = [Math]::Pow(2, $attempt)
                Write-Host "  Odoo transient failure (HTTP $status) on $Model.$Method — retry $attempt/$MaxRetries in ${delay}s" -ForegroundColor Yellow
                Start-Sleep -Seconds $delay
                continue
            }
            throw "Odoo request failed (HTTP $status) for $Model.$Method"
        }
    }
}

# Decide what to do after one search_read page: which rows it carried and the
# next offset (-1 = stop). Pure, so the paging contract is testable without a
# server. A short page ends the walk.
function Get-OdooPageState {
    [CmdletBinding()]
    param($Rows, [int]$Offset, [int]$PageSize)
    $items = @($Rows | Where-Object { $null -ne $_ })
    if ($items.Count -lt $PageSize) { return @{ items = $items; nextOffset = -1 } }
    return @{ items = $items; nextOffset = $Offset + $items.Count }
}

# Read every record of a model matching -Domain, ordered by id so pages never
# overlap. -IncludeArchived reads archived (active = false) records too.
function Get-OdooRecords {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$Model,
        [Parameter(Mandatory)][string[]]$Fields,
        [object[]]$Domain = @(),
        [int]$PageSize = 500,
        [switch]$IncludeArchived
    )
    $all    = [System.Collections.Generic.List[object]]::new()
    $offset = 0
    while ($offset -ge 0) {
        $body = @{ domain = @($Domain); fields = $Fields; order = 'id'; limit = $PageSize; offset = $offset }
        if ($IncludeArchived) { $body['context'] = @{ active_test = $false } }
        $rows  = Invoke-OdooRequest -Model $Model -Method 'search_read' -Body $body
        $state = Get-OdooPageState -Rows $rows -Offset $offset -PageSize $PageSize
        foreach ($r in $state.items) { $all.Add($r) }
        $offset = $state.nextOffset
    }
    return , $all.ToArray()
}

#endregion Requests

#region Configuration

function Resolve-OdooConfig {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$ConfigPath)
    $raw = Get-Content $ConfigPath -Raw | ConvertFrom-Json -AsHashtable
    return (ConvertFrom-OdooConfigMap -Raw $raw)
}

# Phase toggles: every object type is on unless the config explicitly turns it off.
function Get-OdooSyncToggles {
    [CmdletBinding()]
    param($Raw)
    $defaults = @{ employees = $true; departments = $true; formerEmployees = $true; employmentHistory = $true }
    $selected = $Raw['selectedObjects']
    $sync     = @{}
    foreach ($k in $defaults.Keys) {
        $sync[$k] = if ($selected -and $null -ne $selected[$k]) { [bool]$selected[$k] } else { $defaults[$k] }
    }
    return $sync
}

# The pure half of Resolve-OdooConfig: raw config hashtable → resolved settings.
function ConvertFrom-OdooConfigMap {
    [CmdletBinding()]
    param($Raw)
    $raw = if ($Raw) { $Raw } else { @{} }
    $pageSize = if ($raw['pageSize']) { [int]$raw['pageSize'] } else { 500 }
    if ($pageSize -lt 1) { $pageSize = 500 }
    $idField = if ($raw['employeeIdField']) { [string]$raw['employeeIdField'] } else { 'barcode' }
    return @{
        cfg             = $raw
        sync            = Get-OdooSyncToggles -Raw $raw
        requestedMode   = if ($raw['_syncMode']) { [string]$raw['_syncMode'] } else { 'full' }
        pageSize        = $pageSize
        employeeIdField = $idField
        # The custom hr.version field that holds the manager of that period.
        versionManagerField = if ($null -ne $raw['versionManagerField']) { ([string]$raw['versionManagerField']).Trim() } else { 'x_manager_id' }
        systemName      = Get-CrawlerSystemName -TypeDefault 'Odoo' `
            -SystemName ([string]$raw['systemName']) -ConfigName ([string]$raw['_configName'])
    }
}

#endregion Configuration

#region Ingest

# Deterministic-id namespace: Odoo ids are integers and the employee number is a
# free-text string, so ingest derives each UUID from "<prefix>-<entity>:<externalId>"
# (app/api/src/ingest/normalization.js). Keyed on the systemId so two Odoo
# databases never collide, and every re-run lands on the same rows.
function Get-OdooIdPrefix {
    [CmdletBinding()]
    param([int]$SystemId)
    return "odoo-sys$SystemId"
}

# Full-sync batch for one entity, scoped to this system. Deliberately not
# -SkipWhenEmpty: an empty batch is how a full sync reconciles away rows the
# source no longer has.
function Send-OdooBatch {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Endpoint, [int]$SystemId, [hashtable]$Scope = @{}, $Records = @())
    Invoke-CrawlerIngestBatch -Endpoint $Endpoint -SystemId $SystemId -SyncMode 'full' -Scope $Scope `
        -Records @($Records) -IdGeneration 'deterministic' -IdPrefix (Get-OdooIdPrefix -SystemId $SystemId) | Out-Null
}

#endregion Ingest
