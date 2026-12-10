<#
.SYNOPSIS
    Sync phases for the ServiceNow crawler.

.DESCRIPTION
    READ everything first, then WRITE. Batches are full syncs scoped per principal /
    resource / relationship type, so a table that failed to read must stop the run
    before a half-built batch deletes rows the instance still has.

    Dot-sourced into Start-ServiceNowCrawler.ps1's scope, so $ApiBaseUrl / $ApiKey /
    $JobId (read by the shared ingest helpers) resolve from the caller.
#>

$script:ServiceNowUserFields = @('sys_id', 'user_name', 'name', 'first_name', 'last_name', 'email', 'active', 'locked_out',
    'web_service_access_only', 'internal_integration_user', 'manager', 'department.name', 'title', 'employee_number',
    'last_login_time', 'sys_created_on', 'source', 'sso_source')
$script:ServiceNowGroupFields = @('sys_id', 'name', 'description', 'manager', 'parent', 'active', 'email', 'sys_created_on')
$script:ServiceNowRoleFields = @('sys_id', 'name', 'description', 'elevated_privilege', 'assignable_by', 'sys_scope.scope', 'sys_created_on')

# ─── Read ────────────────────────────────────────────────────────
# Returns a bag of row lists; a table that is not selected stays empty.
function Read-ServiceNowData {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Session, [Parameter(Mandatory)]$Settings)
    $sync = $Settings.sync
    $ps = $Settings.pageSize
    $read = { param($table, $fields, $label, $query = '') Read-ServiceNowTable -Session $Session -Table $table -Fields $fields -Query $query -PageSize $ps -Label $label }
    $userFields = @($script:ServiceNowUserFields)
    if ($Settings.anchorField) { $userFields += $Settings.anchorField }
    $data = @{ users = @(); groups = @(); roles = @(); members = @(); userRoles = @(); groupRoles = @(); roleContains = @() }
    Write-Host "`nReading the instance:" -ForegroundColor Cyan
    Update-CrawlerProgress -Step 'Reading users, groups and roles' -Pct 10
    if ($sync.users) { $data.users = & $read 'sys_user' $userFields 'users' }
    $groupFields = @($script:ServiceNowGroupFields)
    if ($Settings.anchorField) { $groupFields += $Settings.anchorField }
    if ($sync.groups) { $data.groups = & $read 'sys_user_group' $groupFields 'groups' }
    if ($sync.roles) {
        $data.roles = & $read 'sys_user_role' $script:ServiceNowRoleFields 'roles'
        $data.roleContains = & $read 'sys_user_role_contains' @('sys_id', 'role', 'contains') 'role-in-role links'
    }
    Update-CrawlerProgress -Step 'Reading memberships and role grants' -Pct 30
    if ($sync.groupMembers -and $sync.users -and $sync.groups) { $data.members = & $read 'sys_user_grmember' @('sys_id', 'user', 'group') 'group memberships' }
    if ($sync.roleAssignments -and $sync.users -and $sync.roles) {
        $data.userRoles = & $read 'sys_user_has_role' @('sys_id', 'user', 'role', 'inherited', 'granted_by', 'included_in_role', 'state') 'role grants'
    }
    if ($sync.groups -and $sync.roles) { $data.groupRoles = & $read 'sys_group_has_role' @('sys_id', 'group', 'role') 'group roles' }
    if ($sync.roles) { $data.hiddenRoles = Read-ServiceNowHiddenRoles -Session $Session -Data $data }
    return $data
}

# Roles referenced by what was read but hidden from the account (see Get-ServiceNowUnreadRoleIds).
function Read-ServiceNowHiddenRoles {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Session, [Parameter(Mandatory)]$Data)
    $unread = Get-ServiceNowUnreadRoleIds -Roles $Data.roles -UserRoles $Data.userRoles -GroupRoles $Data.groupRoles -RoleContains $Data.roleContains
    if ($unread.Count -eq 0) { return @() }
    $out = @(foreach ($u in $unread) {
            ConvertTo-ServiceNowHiddenRoleRecord -SysId $u.sysId -Name (Read-ServiceNowReferenceName -Session $Session -Table $u.table -Field $u.field -SysId $u.sysId)
        })
    $names = ($out | ForEach-Object { $_.displayName } | Select-Object -First 5) -join ', '
    Write-Host "  $($out.Count) role(s) the read account may not read, kept by name: $names$(if ($out.Count -gt 5) { ', ...' })" -ForegroundColor Yellow
    return $out
}

# ─── Shape ───────────────────────────────────────────────────────
# Pure apart from Write-Host; unit-tested.
function Build-ServiceNowModel {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Data, [string]$AnchorField)
    $principals = @($Data.users | ForEach-Object { ConvertTo-ServiceNowPrincipalRecord -Row $_ -AnchorField $AnchorField } | Where-Object { $_ })
    $groups = @($Data.groups | ForEach-Object { ConvertTo-ServiceNowGroupRecord -Row $_ -AnchorField $AnchorField } | Where-Object { $_ })
    $roles = @(@($Data.roles | ForEach-Object { ConvertTo-ServiceNowRoleRecord -Row $_ } | Where-Object { $_ }) + @($Data.hiddenRoles | Where-Object { $_ }))
    $userIds = @{}; foreach ($p in $principals) { $userIds[$p.externalId] = $true }
    $groupIds = @{}; foreach ($g in $groups) { $groupIds[$g.externalId] = $true }
    $roleIds = @{}; foreach ($r in $roles) { $roleIds[$r.externalId] = $true }
    return @{
        principals    = $principals
        groups        = $groups
        roles         = $roles
        members       = ConvertTo-ServiceNowMemberships -Rows $Data.members -UserIds $userIds -GroupIds $groupIds
        roleGrants    = ConvertTo-ServiceNowRoleAssignments -Rows $Data.userRoles -UserIds $userIds -RoleIds $roleIds
        relationships = ConvertTo-ServiceNowRelationships -GroupRoleRows $Data.groupRoles -RoleContainsRows $Data.roleContains -GroupRows $Data.groups -GroupIds $groupIds -RoleIds $roleIds
        ownership     = ConvertTo-ServiceNowGroupOwnership -GroupRows $Data.groups -UserIds $userIds
    }
}

# ─── Write ───────────────────────────────────────────────────────
# Which batches this run sends. Full sync per scope: a batch for a scope whose tables were
# not read would delete it, so each step is only taken when everything behind it was read.
# Empty batches for a read scope ARE sent: that is how deletions reach Identity Atlas.
function Get-ServiceNowSendPlan {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Model, [Parameter(Mandatory)]$Sync)
    $usersAndGroups = $Sync.users -and $Sync.groups
    $own = $Model.ownership
    $direct = @($Model.roleGrants.assignments | Where-Object { $_.assignmentType -eq 'Direct' }).Count
    $steps = @(
        @{ when = $Sync.users; label = 'Accounts'; step = 'Writing accounts'; pct = 45; endpoint = 'ingest/principals'; scope = @{ principalType = 'User' }; records = $Model.principals }
        @{ when = $Sync.groups; label = 'Groups'; step = 'Writing groups'; pct = 55; endpoint = 'ingest/resources'; scope = @{ resourceType = 'Group' }; records = $Model.groups }
        @{ when = $Sync.roles; label = 'Roles'; endpoint = 'ingest/resources'; scope = @{ resourceType = 'ServiceNowRole' }; records = $Model.roles }
        @{ when = $Sync.groups -and $Sync.roles; label = 'Role links (group or role grants role)'; endpoint = 'ingest/resource-relationships'; scope = @{ relationshipType = 'GrantsAccessTo' }; records = $Model.relationships.grants }
        @{ when = $Sync.groups; label = 'Group-in-group links'; endpoint = 'ingest/resource-relationships'; scope = @{ relationshipType = 'Contains' }; records = $Model.relationships.contains }
        @{ when = $Sync.groupMembers -and $usersAndGroups; label = 'Group members'; step = 'Writing group memberships'; pct = 65; endpoint = 'ingest/resource-assignments'; scope = @{ resourceType = 'Group' }; records = $Model.members.assignments }
        @{ when = $Sync.roleAssignments -and $Sync.users -and $Sync.roles; label = "Role grants ($direct direct)"; step = 'Writing role grants'; pct = 75; endpoint = 'ingest/resource-assignments'; scope = @{ resourceType = 'ServiceNowRole' }; records = $Model.roleGrants.assignments }
        @{ when = $Sync.groupOwners -and $usersAndGroups; label = 'Group managers'; endpoint = 'ingest/resources'; scope = @{ resourceType = 'GroupOwnership' }; records = $own.resources }
        @{ when = $Sync.groupOwners -and $usersAndGroups; label = 'Group manager links'; endpoint = 'ingest/resource-relationships'; scope = @{ relationshipType = 'HasOwnership' }; records = $own.relationships }
        @{ when = $Sync.groupOwners -and $usersAndGroups; label = 'Group manager assignments'; endpoint = 'ingest/resource-assignments'; scope = @{ resourceType = 'GroupOwnership' }; records = $own.assignments }
    )
    return @($steps | Where-Object { $_.when })
}

function Send-ServiceNowModel {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, [Parameter(Mandatory)]$Model, [Parameter(Mandatory)]$Sync)
    foreach ($s in Get-ServiceNowSendPlan -Model $Model -Sync $Sync) {
        Write-Host "`n$($s.label): $(@($s.records).Count)" -ForegroundColor Cyan
        if ($s.step) { Update-CrawlerProgress -Step $s.step -Pct $s.pct }
        Send-ServiceNowBatch -Endpoint $s.endpoint -SystemId $SystemId -Scope $s.scope -Records $s.records
    }
}

# The Entra link: SyncedFrom from each provisioned ServiceNow account to its Entra ID
# account, and from each provisioned group to its Entra group. Skipped (and said so) when
# no anchor field or tenant is configured, or when Identity Atlas holds no Entra data for
# the tenant yet: linking nothing then would otherwise wipe the links of an earlier run.
# Groups only when they were read this run (Settings.sync.groups).
function Send-ServiceNowEntraLinks {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, [Parameter(Mandatory)]$Model, [Parameter(Mandatory)]$Settings)
    Write-Host "`nLinks to Entra ID:" -ForegroundColor Cyan
    if (-not $Settings.anchorField -or -not $Settings.entraTenantId) {
        Write-Host '  Skipped: set the anchor field and the Entra tenant id to link accounts and groups' -ForegroundColor Yellow
        return
    }
    if (-not $Settings.sync -or $Settings.sync.users) {
        Send-ServiceNowAnchorLinks -SystemId $SystemId -Records $Model.principals -Settings $Settings -Kind 'account' `
            -Endpoint 'ingest/principal-relationships' -Convert { param($r, $present, $field) ConvertTo-ServiceNowSyncedFrom -Principals $r -AnchorField $field -PresentIds $present }
    }
    if ($Settings.sync.groups) {
        Send-ServiceNowAnchorLinks -SystemId $SystemId -Records $Model.groups -Settings $Settings -Kind 'group' `
            -Endpoint 'ingest/resource-relationships' -Convert { param($r, $present, $field) ConvertTo-ServiceNowGroupSyncedFrom -Groups $r -AnchorField $field -PresentIds $present }
    }
}

# One kind of SyncedFrom link: ask which anchored object ids Identity Atlas has, then
# send the links for those (a full sync of the SyncedFrom scope).
function Send-ServiceNowAnchorLinks {
    [CmdletBinding()]
    param([int]$SystemId, $Records = @(), $Settings, [string]$Kind, [string]$Endpoint, [scriptblock]$Convert)
    $ids = @($Records | ForEach-Object { $_.extendedAttributes.entraObjectId } | Where-Object { $_ } | Sort-Object -Unique)
    $present = Get-ServiceNowEntraPresence -TenantId $Settings.entraTenantId -ObjectIds $ids
    if ($null -eq $present) {
        Write-Host "  Skipped for $($Kind)s: Identity Atlas has no Entra ID data for tenant $($Settings.entraTenantId) yet" -ForegroundColor Yellow
        return
    }
    $links = & $Convert $Records $present $Settings.anchorField
    Send-ServiceNowBatch -Endpoint $Endpoint -SystemId $SystemId -Scope @{ relationshipType = 'SyncedFrom' } -Records $links.links
    $local = @($Records | Where-Object { -not $_.extendedAttributes.entraObjectId }).Count
    Write-Host "  $($links.links.Count) $($Kind)(s) linked, $local local-only" -ForegroundColor Green
    if ($links.missing.Count -gt 0) {
        Write-Host "  $($links.missing.Count) $($Kind)(s) name an Entra object id Identity Atlas has not loaded - not linked" -ForegroundColor Yellow
    }
}

# ─── Orchestration ───────────────────────────────────────────────
function Invoke-ServiceNowSyncPhases {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, [Parameter(Mandatory)]$Session, [Parameter(Mandatory)]$Settings)
    $data = Read-ServiceNowData -Session $Session -Settings $Settings
    $model = Build-ServiceNowModel -Data $data -AnchorField $Settings.anchorField
    Send-ServiceNowModel -SystemId $SystemId -Model $model -Sync $Settings.sync
    if ($Settings.sync.entraLinks -and ($Settings.sync.users -or $Settings.sync.groups)) { Send-ServiceNowEntraLinks -SystemId $SystemId -Model $model -Settings $Settings }
    if ($Settings.sync.businessApps) {
        $cmdb = Read-ServiceNowCmdb -Session $Session -Settings $Settings
        $userIds = @{}; foreach ($p in @($model.principals)) { $userIds[$p.externalId] = $true }
        if ($cmdb) { Send-ServiceNowCmdb -SystemId $SystemId -Cmdb $cmdb -UserIds $userIds -UsersRead ([bool]$Settings.sync.users) }
    }
    return $model
}

function Complete-ServiceNowRun {
    [CmdletBinding()]
    param()
    Invoke-CrawlerViewRefresh | Out-Null
    Update-CrawlerProgress -Step 'Completed' -Pct 100
    Write-Host "`n=== ServiceNow Sync Complete ===" -ForegroundColor Green
}
