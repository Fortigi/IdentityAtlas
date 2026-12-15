<#
.SYNOPSIS
    ServiceNow CMDB: business applications (cmdb_ci_business_app) as LogicalApplication contexts.

.DESCRIPTION
    Each business application becomes a synced context of the LogicalApplication template,
    owned by this system (scopeSystemId), with:
      - its business owner (owned_by) as ownerUserId, which the ingest states as the
        context's Accountable (ingest/contextOwners.js);
      - its IT application owner, application manager and support manager (managed_by)
        as Responsible, sent to /ingest/context-roles;
      - the CMDB's own facts (criticality, data classification, support group, vendor,
        cost, contract end, review state ...) and its tags (label_entry) as attributes.
    Members are not set here: which groups and roles make up an application is not in
    the CMDB, and is left to discovery.

    Read with sysparm_display_value=all: every field is { value, display_value }. Choice
    fields and references are kept by their label (display_value), dates by their value
    (the display value is in the reading account's time zone).
#>

$script:ServiceNowAppContextType = 'LogicalApplication'

# Attribute name -> CMDB field, by what is kept.
$script:ServiceNowAppLabelFields = [ordered]@{
    businessOwner = 'owned_by'; itOwner = 'it_application_owner'; applicationManager = 'application_manager'
    supportManager = 'managed_by'; supportGroup = 'support_group'; changeControl = 'change_control'
    department = 'department'; businessUnit = 'business_unit'; vendor = 'vendor'
    businessCriticality = 'business_criticality'; emergencyTier = 'emergency_tier'; dataClassification = 'data_classification'
    installStatus = 'install_status'; operationalStatus = 'operational_status'
    applicationType = 'application_type'; installType = 'install_type'; platform = 'platform'; audience = 'audience_type'
    userBase = 'user_base'; versionCurrency = 'currency'; costCurrency = 'cost_cc'
    attestationStatus = 'attestation_status'; attestedBy = 'attested_by'
}
$script:ServiceNowAppValueFields = [ordered]@{ number = 'number'; url = 'url'; notes = 'comments' }
$script:ServiceNowAppDateFields = [ordered]@{ goLive = 'install_date'; contractEnd = 'contract_end_date'; attestedOn = 'attested_date' }
$script:ServiceNowAppNumberFields = [ordered]@{ activeUsers = 'active_user_count'; annualCost = 'cost' }
# The people who answer for an application besides its business owner.
$script:ServiceNowAppResponsibleFields = @('it_application_owner', 'application_manager', 'managed_by')
$script:ServiceNowAppNotesMax = 4000
# POST /ingest/context-roles takes at most this many records (routes/ingest/contextLinks.js MAX_LINK_RECORDS).
$script:ServiceNowContextRoleMax = 5000

function Get-ServiceNowAppFields {
    [CmdletBinding()]
    [OutputType([string[]])]
    param()
    $all = @('sys_id', 'name', 'short_description', 'owned_by') + @($script:ServiceNowAppLabelFields.Values) +
        @($script:ServiceNowAppValueFields.Values) + @($script:ServiceNowAppDateFields.Values) + @($script:ServiceNowAppNumberFields.Values)
    return @($all | Select-Object -Unique)
}

#region Field values (display_value=all rows)

# The stored value of a field; a plain string (display_value=false rows) is taken as is.
function Get-ServiceNowFieldValue {
    [CmdletBinding()]
    param($Row, [Parameter(Mandatory)][string]$Field)
    $f = $Row.$Field
    if ($null -eq $f -or $f -is [string]) { return Get-ServiceNowString $f }
    return Get-ServiceNowString $f.value
}

# The label ServiceNow shows for a field (a choice's label, a reference's name).
function Get-ServiceNowFieldLabel {
    [CmdletBinding()]
    param($Row, [Parameter(Mandatory)][string]$Field)
    $f = $Row.$Field
    if ($null -eq $f -or $f -is [string]) { return Get-ServiceNowString $f }
    return Get-ServiceNowString $f.display_value
}

# '2024-01-08 08:00:00' or '2027-12-31' -> '2024-01-08'; anything else -> $null.
function ConvertTo-ServiceNowDate {
    [CmdletBinding()]
    param([string]$Value)
    if ($Value -match '^(\d{4}-\d{2}-\d{2})') { return $Matches[1] }
    return $null
}

function ConvertTo-ServiceNowNumber {
    [CmdletBinding()]
    param([string]$Value)
    $n = 0.0
    if ($Value -and [double]::TryParse($Value, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$n)) { return $n }
    return $null
}

#endregion Field values

#region Shape

# label_entry rows (table_key = the application's sys_id, label = the tag) -> sys_id -> sorted tag names.
function ConvertTo-ServiceNowTagMap {
    [CmdletBinding()]
    param($Rows = @())
    $byApp = @{}
    foreach ($r in @($Rows)) {
        $app = Get-ServiceNowSysId (Get-ServiceNowFieldValue $r 'table_key')
        $tag = Get-ServiceNowFieldLabel $r 'label'
        if (-not $app -or -not $tag) { continue }
        if (-not $byApp.ContainsKey($app)) { $byApp[$app] = [System.Collections.Generic.SortedSet[string]]::new([StringComparer]::OrdinalIgnoreCase) }
        [void]$byApp[$app].Add($tag)
    }
    $out = @{}
    foreach ($k in $byApp.Keys) { $out[$k] = [string[]]@($byApp[$k]) }
    return $out
}

# The CMDB facts of one application, as context attributes.
function ConvertTo-ServiceNowAppAttributes {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Row, [string[]]$Tags = @())
    $ext = @{ source = 'ServiceNow CMDB' }
    foreach ($k in $script:ServiceNowAppLabelFields.Keys) { $ext[$k] = Get-ServiceNowFieldLabel $Row $script:ServiceNowAppLabelFields[$k] }
    foreach ($k in $script:ServiceNowAppValueFields.Keys) { $ext[$k] = Get-ServiceNowFieldValue $Row $script:ServiceNowAppValueFields[$k] }
    foreach ($k in $script:ServiceNowAppDateFields.Keys) { $ext[$k] = ConvertTo-ServiceNowDate (Get-ServiceNowFieldValue $Row $script:ServiceNowAppDateFields[$k]) }
    foreach ($k in $script:ServiceNowAppNumberFields.Keys) { $ext[$k] = ConvertTo-ServiceNowNumber (Get-ServiceNowFieldValue $Row $script:ServiceNowAppNumberFields[$k]) }
    if ($ext.notes -and $ext.notes.Length -gt $script:ServiceNowAppNotesMax) { $ext.notes = $ext.notes.Substring(0, $script:ServiceNowAppNotesMax) + '...' }
    $out = Remove-ServiceNowEmpty $ext
    # Assigned after the clean-up: an if-expression or a pipeline would unroll one tag into a string.
    if ($Tags.Count) { $out.tags = [string[]]$Tags }
    return $out
}

# One business application -> an ingest/contexts record (id derived from the sys_id by the ingest).
function ConvertTo-ServiceNowAppContextRecord {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Row, [Parameter(Mandatory)][int]$SystemId, [hashtable]$TagMap = @{})
    $id = Get-ServiceNowSysId (Get-ServiceNowFieldValue $Row 'sys_id')
    $name = Get-ServiceNowFieldValue $Row 'name'
    if (-not $id -or -not $name) { return $null }
    $tags = if ($TagMap.ContainsKey($id)) { $TagMap[$id] } else { @() }
    return Remove-ServiceNowEmpty @{
        externalId         = $id
        variant            = 'synced'
        targetType         = 'Resource'
        contextType        = $script:ServiceNowAppContextType
        contextCategory    = 'LogicalApplication'
        displayName        = $name
        description        = Get-ServiceNowFieldValue $Row 'short_description'
        scopeSystemId      = $SystemId
        ownerUserId        = Get-ServiceNowSysId (Get-ServiceNowFieldValue $Row 'owned_by')
        extendedAttributes = ConvertTo-ServiceNowAppAttributes -Row $Row -Tags $tags
    }
}

# Responsible roles: each application's IT owner, application manager and support manager,
# once each and not when they are its business owner (that one is the Accountable). Only
# accounts read in this run: a role must name an account that exists.
function ConvertTo-ServiceNowAppRoleRecords {
    [CmdletBinding()]
    param($Rows = @(), [hashtable]$UserIds = @{}, [Parameter(Mandatory)][string]$IdPrefix)
    $out = [System.Collections.Generic.List[object]]::new()
    foreach ($r in @($Rows)) {
        $app = Get-ServiceNowSysId (Get-ServiceNowFieldValue $r 'sys_id')
        if (-not $app -or -not (Get-ServiceNowFieldValue $r 'name')) { continue }
        $owner = Get-ServiceNowSysId (Get-ServiceNowFieldValue $r 'owned_by')
        $people = @($script:ServiceNowAppResponsibleFields | ForEach-Object { Get-ServiceNowSysId (Get-ServiceNowFieldValue $r $_) } |
            Where-Object { $_ -and $_ -ne $owner -and $UserIds.ContainsKey($_) } | Select-Object -Unique)
        $contextId = Get-IngestDeterministicId -IdPrefix $IdPrefix -Entity 'contexts' -ExternalId $app
        foreach ($p in $people) {
            $out.Add(@{ contextId = $contextId; role = 'Responsible'; principalId = (Get-IngestDeterministicId -IdPrefix $IdPrefix -Entity 'principals' -ExternalId $p) })
        }
    }
    return , $out.ToArray()
}

#endregion Shape

#region Read and write

# The business applications and their tags, or $null when the instance does not let the
# account read them (no Application Portfolio tables, no read access): the CMDB part is
# then skipped, and the applications of an earlier run are left as they are.
function Read-ServiceNowCmdb {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Session, [Parameter(Mandatory)]$Settings)
    Update-CrawlerProgress -Step 'Reading business applications' -Pct 85
    try {
        $apps = Read-ServiceNowTable -Session $Session -Table 'cmdb_ci_business_app' -Fields (Get-ServiceNowAppFields) -PageSize $Settings.pageSize -Label 'business applications' -DisplayValue 'all'
        $tags = Read-ServiceNowTable -Session $Session -Table 'label_entry' -Fields @('sys_id', 'table_key', 'label') -Query 'table=cmdb_ci_business_app' -PageSize $Settings.pageSize -Label 'application tags' -DisplayValue 'all'
    } catch {
        Write-Host "  Business applications skipped: $($_.Exception.Message)" -ForegroundColor Yellow
        return $null
    }
    return @{ apps = $apps; tags = $tags }
}

# Contexts first (a role names a context that must exist), then the roles. Both are full
# syncs, bounded to this system's own LogicalApplication contexts.
function Send-ServiceNowCmdb {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, [Parameter(Mandatory)]$Cmdb, [hashtable]$UserIds = @{}, [bool]$UsersRead)
    $tagMap = ConvertTo-ServiceNowTagMap -Rows $Cmdb.tags
    $records = @($Cmdb.apps | ForEach-Object { ConvertTo-ServiceNowAppContextRecord -Row $_ -SystemId $SystemId -TagMap $tagMap } | Where-Object { $_ })
    Write-Host "`nBusiness applications: $($records.Count), $($tagMap.Count) with tags" -ForegroundColor Cyan
    Update-CrawlerProgress -Step 'Writing business applications' -Pct 90
    Send-ServiceNowBatch -Endpoint 'ingest/contexts' -SystemId $SystemId -Scope @{ variant = 'synced'; contextType = $script:ServiceNowAppContextType } -Records $records
    if (-not $UsersRead) {
        Write-Host '  Responsible roles skipped: users were not read' -ForegroundColor Yellow
        return
    }
    $roles = ConvertTo-ServiceNowAppRoleRecords -Rows $Cmdb.apps -UserIds $UserIds -IdPrefix (Get-ServiceNowIdPrefix -SystemId $SystemId)
    if ($roles.Count -gt $script:ServiceNowContextRoleMax) {
        # One full-sync call holds them all; split, the second call would remove the first one's roles.
        Write-Host "  Responsible roles skipped: $($roles.Count) is more than one call takes ($script:ServiceNowContextRoleMax)" -ForegroundColor Yellow
        return
    }
    $res = Invoke-IngestAPI -Endpoint 'ingest/context-roles' -Body @{
        systemId = $SystemId; syncMode = 'full'; scope = @{ contextType = $script:ServiceNowAppContextType }; records = [object[]]$roles
    }
    Write-Host "  $($roles.Count) Responsible role(s) (+$($res.inserted) -$($res.removed))" -ForegroundColor Green
}

#endregion Read and write
