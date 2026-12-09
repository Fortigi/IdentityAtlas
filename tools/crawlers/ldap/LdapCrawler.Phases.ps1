<#
.SYNOPSIS
    Sync phases for the LDAP (Active Directory) crawler.

.DESCRIPTION
    READ everything first, then WRITE. Managers, members and owners are distinguished
    names that can only be resolved once every object has been read, and a full-sync
    batch built from a half-read directory would delete rows the directory still has.
    So a read that fails stops the run before anything of that kind is written.

    Dot-sourced into Start-LdapCrawler.ps1's scope, so $ApiBaseUrl / $ApiKey / $JobId
    (read by the shared ingest helpers) resolve from the caller.
#>

$script:LdapPrincipalAttributes = @(
    'objectGUID', 'objectSid', 'objectClass', 'sAMAccountName', 'userPrincipalName', 'displayName', 'cn',
    'givenName', 'sn', 'mail', 'department', 'title', 'company', 'employeeID', 'employeeType', 'description',
    'manager', 'memberOf', 'primaryGroupID', 'userAccountControl', 'accountExpires', 'pwdLastSet',
    'lastLogonTimestamp', 'whenCreated', 'whenChanged', 'adminCount', 'servicePrincipalName',
    'mS-DS-ConsistencyGuid', 'dNSHostName', 'operatingSystem'
)
$script:LdapGroupAttributes = @(
    'objectGUID', 'objectSid', 'sAMAccountName', 'cn', 'description', 'mail', 'groupType', 'managedBy',
    'memberOf', 'whenCreated', 'adminCount', 'isCriticalSystemObject'
)
$script:LdapUserFilter     = '(&(objectCategory=person)(objectClass=user))'
$script:LdapComputerFilter = '(objectClass=computer)'
$script:LdapGroupFilter    = '(objectClass=group)'

# ─── Read: one object class into a list of bags ──────────────────
function Read-LdapObjects {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Connection, [Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$Filter, [Parameter(Mandatory)][string[]]$Attributes, [string]$Label)
    # Captured by closure: the callback runs inside Invoke-LdapSearchStream, whose
    # own locals would shadow a dynamically-scoped name.
    $collected = [System.Collections.Generic.List[object]]::new()
    $onPage = { param($page) foreach ($b in $page) { $collected.Add($b) } }.GetNewClosure()
    $n = Invoke-LdapSearchStream -Connection $Connection -BaseDn $Settings.baseDn -Filter $Filter -Attributes $Attributes `
        -PageSize $Settings.pageSize -OnPage $onPage
    Write-Host "  $n $Label read" -ForegroundColor Green
    return ,$collected
}

# ─── Shape: bags → records + the lookup maps later steps need ────
# Pure apart from Write-Host; unit-tested.
function Build-LdapModel {
    [CmdletBinding()]
    param($PrincipalBags = @(), $GroupBags = @(), [DateTime]$Now = [DateTime]::UtcNow)
    $principalIdByDn = @{}
    foreach ($b in $PrincipalBags) {
        $id = ConvertFrom-LdapGuidBytes (Get-LdapValue -Entry $b -Name 'objectGUID')
        $key = Get-LdapDnKey (Get-LdapString -Entry $b -Name 'distinguishedName')
        if ($id -and $key) { $principalIdByDn[$key] = $id }
    }

    $principals = [System.Collections.Generic.List[object]]::new()
    $principalTypeById = @{}
    $members = [System.Collections.Generic.List[object]]::new()
    foreach ($b in $PrincipalBags) {
        $rec = ConvertTo-LdapPrincipalRecord -Entry $b -GuidByDn $principalIdByDn -Now $Now
        if (-not $rec) { continue }
        $principals.Add($rec)
        $principalTypeById[$rec.id] = $rec.principalType
        $members.Add(@{ id = $rec.id; kind = 'principal'; principalType = $rec.principalType
                        memberOf = Get-LdapValues -Entry $b -Name 'memberOf'; primaryGroupId = Get-LdapValue -Entry $b -Name 'primaryGroupID' })
    }

    $groups = [System.Collections.Generic.List[object]]::new()
    $groupIdByDn = @{}
    $groupIdByRid = @{}
    $owned = [System.Collections.Generic.List[object]]::new()
    foreach ($b in $GroupBags) {
        $rec = ConvertTo-LdapGroupRecord -Entry $b
        if (-not $rec) { continue }
        $groups.Add($rec)
        $key = Get-LdapDnKey $rec.extendedAttributes.distinguishedName
        if ($key) { $groupIdByDn[$key] = $rec.id }
        $rid = Get-LdapSidRid $rec.extendedAttributes.objectSid
        if ($null -ne $rid) { $groupIdByRid[$rid] = $rec.id }
        $members.Add(@{ id = $rec.id; kind = 'group'; memberOf = Get-LdapValues -Entry $b -Name 'memberOf'; primaryGroupId = $null })
        if ($rec.extendedAttributes.managedBy) { $owned.Add(@{ id = $rec.id; name = $rec.displayName; managedBy = $rec.extendedAttributes.managedBy }) }
    }

    return @{
        principals = $principals; groups = $groups; members = $members; owned = $owned
        principalTypeById = $principalTypeById; principalIdByDn = $principalIdByDn
        groupIdByDn = $groupIdByDn; groupIdByRid = $groupIdByRid
    }
}

# The principalType buckets this run owns: a type whose objects were not read
# must not be sent, or its full-sync batch would empty it.
function Get-LdapPrincipalBuckets {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Sync)
    $buckets = @()
    if ($Sync.users) { $buckets += 'User' }
    if ($Sync.computers) { $buckets += @('MachineAccount', 'ManagedIdentity') }
    return ,$buckets
}

# ─── Write ───────────────────────────────────────────────────────
function Send-LdapPrincipals {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, $Principals, [string[]]$Buckets)
    Write-Host "`nAccounts:" -ForegroundColor Cyan
    Update-CrawlerProgress -Step 'Writing accounts' -Pct 50
    foreach ($t in $Buckets) {
        $recs = @($Principals | Where-Object { $_.principalType -eq $t })
        Write-Host "  $t`: $($recs.Count)" -ForegroundColor Gray
        Send-LdapBatch -Endpoint 'ingest/principals' -SystemId $SystemId -Scope @{ principalType = $t } -Records $recs
    }
}

function Send-LdapGroups {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, $Groups)
    Write-Host "`nGroups:" -ForegroundColor Cyan
    Update-CrawlerProgress -Step 'Writing groups' -Pct 60
    Send-LdapBatch -Endpoint 'ingest/resources' -SystemId $SystemId -Scope @{ resourceType = 'Group' } -Records @($Groups)
}

function Send-LdapMemberships {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, [Parameter(Mandatory)]$Model)
    Write-Host "`nGroup members:" -ForegroundColor Cyan
    Update-CrawlerProgress -Step 'Writing group memberships' -Pct 70
    $shaped = ConvertTo-LdapMembership -Members $Model.members -GroupIdByDn $Model.groupIdByDn -GroupIdByRid $Model.groupIdByRid
    $indirect = ConvertTo-LdapNestedGroupIndirectAssignments -Edges $shaped.edges -PrincipalTypeById $Model.principalTypeById
    $all = @($shaped.assignments) + @($indirect)
    Send-LdapBatch -Endpoint 'ingest/resource-assignments' -SystemId $SystemId -Scope @{ resourceType = 'Group' } -Records $all
    Send-LdapBatch -Endpoint 'ingest/resource-relationships' -SystemId $SystemId -Scope @{ relationshipType = 'Contains' } -Records @($shaped.relationships)
    Write-Host "  $($shaped.assignments.Count) direct, $($indirect.Count) through nesting, $($shaped.relationships.Count) nested group(s)" -ForegroundColor Green
    if ($shaped.unresolved -gt 0) {
        Write-Host "  $($shaped.unresolved) memberOf value(s) name a group outside the base DN — skipped" -ForegroundColor Yellow
    }
}

function Send-LdapOwners {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, [Parameter(Mandatory)]$Model)
    Write-Host "`nGroup owners:" -ForegroundColor Cyan
    Update-CrawlerProgress -Step 'Writing group owners' -Pct 80
    $own = ConvertTo-LdapGroupOwnership -Groups $Model.owned -PrincipalIdByDn $Model.principalIdByDn
    Send-LdapBatch -Endpoint 'ingest/resources' -SystemId $SystemId -Scope @{ resourceType = 'GroupOwnership' } -Records @($own.resources)
    Send-LdapBatch -Endpoint 'ingest/resource-relationships' -SystemId $SystemId -Scope @{ relationshipType = 'HasOwnership' } -Records @($own.relationships)
    Send-LdapBatch -Endpoint 'ingest/resource-assignments' -SystemId $SystemId -Scope @{ resourceType = 'GroupOwnership' } -Records @($own.assignments)
    Write-Host "  $($own.assignments.Count) owned group(s)" -ForegroundColor Green
    if ($own.skipped -gt 0) {
        Write-Host "  $($own.skipped) owner(s) are groups or lie outside the base DN — not written" -ForegroundColor Yellow
    }
}

# ─── Orchestration ───────────────────────────────────────────────
# Membership and ownership reconcile every Group / GroupOwnership row of this
# system, so they need the accounts AND the groups; with either not read they
# are skipped, never sent half-built.
function Invoke-LdapSyncPhases {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, [Parameter(Mandatory)]$Connection, [Parameter(Mandatory)]$Settings)
    $sync = $Settings.sync
    Write-Host "`nReading the directory:" -ForegroundColor Cyan
    Update-CrawlerProgress -Step 'Reading the directory' -Pct 15
    $principalBags = [System.Collections.Generic.List[object]]::new()
    if ($sync.users) {
        foreach ($b in (Read-LdapObjects -Connection $Connection -Settings $Settings -Filter $script:LdapUserFilter -Attributes $script:LdapPrincipalAttributes -Label 'users')) { $principalBags.Add($b) }
    }

    if ($sync.computers) {
        foreach ($b in (Read-LdapObjects -Connection $Connection -Settings $Settings -Filter $script:LdapComputerFilter -Attributes $script:LdapPrincipalAttributes -Label 'computers and managed service accounts')) { $principalBags.Add($b) }
    }

    $groupBags = @()
    if ($sync.groups) {
        $groupBags = Read-LdapObjects -Connection $Connection -Settings $Settings -Filter $script:LdapGroupFilter -Attributes $script:LdapGroupAttributes -Label 'groups'
    }

    $model = Build-LdapModel -PrincipalBags $principalBags -GroupBags $groupBags
    $buckets = Get-LdapPrincipalBuckets -Sync $sync
    if ($buckets.Count -gt 0) { Send-LdapPrincipals -SystemId $SystemId -Principals $model.principals -Buckets $buckets }
    if ($sync.groups) { Send-LdapGroups -SystemId $SystemId -Groups $model.groups }

    $haveBoth = $sync.groups -and ($sync.users -or $sync.computers)
    if ($sync.groupMembers -and $haveBoth) { Send-LdapMemberships -SystemId $SystemId -Model $model }
    if ($sync.groupOwners -and $haveBoth) { Send-LdapOwners -SystemId $SystemId -Model $model }
    return $model
}

# ─── Finalise ────────────────────────────────────────────────────
function Complete-LdapRun {
    [CmdletBinding()]
    param()
    Update-CrawlerProgress -Step 'Refreshing views' -Pct 95
    try {
        Invoke-IngestAPI -Endpoint 'ingest/refresh-views' -Body @{} | Out-Null
        Write-Host "  Views refreshed" -ForegroundColor Green
    }
    catch {
        Write-Host "  View refresh failed (non-critical): $($_.Exception.Message)" -ForegroundColor Yellow
    }

    Update-CrawlerProgress -Step 'Completed' -Pct 100
    Write-Host "`n=== Active Directory Sync Complete ===" -ForegroundColor Green
}
