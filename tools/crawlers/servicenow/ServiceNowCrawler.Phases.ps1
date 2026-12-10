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
    if ($sync.groups) { $data.groups = & $read 'sys_user_group' $script:ServiceNowGroupFields 'groups' }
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
    $groups = @($Data.groups | ForEach-Object { ConvertTo-ServiceNowGroupRecord -Row $_ } | Where-Object { $_ })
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
function Send-ServiceNowModel {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, [Parameter(Mandatory)]$Model, [Parameter(Mandatory)]$Sync)
    $send = { param($endpoint, $scope, $records) Send-ServiceNowBatch -Endpoint $endpoint -SystemId $SystemId -Scope $scope -Records $records }
    if ($Sync.users) {
        Write-Host "`nAccounts: $($Model.principals.Count)" -ForegroundColor Cyan
        Update-CrawlerProgress -Step 'Writing accounts' -Pct 45
        & $send 'ingest/principals' @{ principalType = 'User' } $Model.principals
    }
    if ($Sync.groups) {
        Write-Host "`nGroups: $($Model.groups.Count)" -ForegroundColor Cyan
        Update-CrawlerProgress -Step 'Writing groups' -Pct 55
        & $send 'ingest/resources' @{ resourceType = 'Group' } $Model.groups
    }
    if ($Sync.roles) {
        Write-Host "`nRoles: $($Model.roles.Count)" -ForegroundColor Cyan
        & $send 'ingest/resources' @{ resourceType = 'ServiceNowRole' } $Model.roles
    }
    if ($Sync.groups -and $Sync.roles) {
        Write-Host "`nRole links: $($Model.relationships.grants.Count) grant, $($Model.relationships.contains.Count) group-in-group" -ForegroundColor Cyan
        & $send 'ingest/resource-relationships' @{ relationshipType = 'GrantsAccessTo' } $Model.relationships.grants
    }
    if ($Sync.groups) { & $send 'ingest/resource-relationships' @{ relationshipType = 'Contains' } $Model.relationships.contains }
    if ($Sync.groupMembers -and $Sync.users -and $Sync.groups) {
        Write-Host "`nGroup members: $($Model.members.assignments.Count)" -ForegroundColor Cyan
        Update-CrawlerProgress -Step 'Writing group memberships' -Pct 65
        & $send 'ingest/resource-assignments' @{ resourceType = 'Group' } $Model.members.assignments
    }
    if ($Sync.roleAssignments -and $Sync.users -and $Sync.roles) {
        $direct = @($Model.roleGrants.assignments | Where-Object { $_.assignmentType -eq 'Direct' }).Count
        Write-Host "`nRole grants: $direct direct, $($Model.roleGrants.assignments.Count - $direct) through a group or role" -ForegroundColor Cyan
        Update-CrawlerProgress -Step 'Writing role grants' -Pct 75
        & $send 'ingest/resource-assignments' @{ resourceType = 'ServiceNowRole' } $Model.roleGrants.assignments
    }
    if ($Sync.groupOwners -and $Sync.users -and $Sync.groups) {
        $own = $Model.ownership
        Write-Host "`nGroup managers: $($own.assignments.Count)" -ForegroundColor Cyan
        & $send 'ingest/resources' @{ resourceType = 'GroupOwnership' } $own.resources
        & $send 'ingest/resource-relationships' @{ relationshipType = 'HasOwnership' } $own.relationships
        & $send 'ingest/resource-assignments' @{ resourceType = 'GroupOwnership' } $own.assignments
    }
}

# The Entra link: SyncedFrom from each provisioned ServiceNow account to its Entra ID
# account. Skipped (and said so) when no anchor field or tenant is configured, or when
# Identity Atlas holds no Entra data for the tenant yet — linking nothing then would
# otherwise wipe the links of an earlier run.
function Send-ServiceNowEntraLinks {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, [Parameter(Mandatory)]$Model, [Parameter(Mandatory)]$Settings)
    Write-Host "`nLinks to Entra ID accounts:" -ForegroundColor Cyan
    if (-not $Settings.anchorField -or -not $Settings.entraTenantId) {
        Write-Host '  Skipped: set the anchor field and the Entra tenant id to link accounts' -ForegroundColor Yellow
        return
    }
    $ids = @($Model.principals | ForEach-Object { $_.extendedAttributes.entraObjectId } | Where-Object { $_ } | Sort-Object -Unique)
    $present = Get-ServiceNowEntraPresence -TenantId $Settings.entraTenantId -ObjectIds $ids
    if ($null -eq $present) {
        Write-Host "  Skipped: Identity Atlas has no Entra ID data for tenant $($Settings.entraTenantId) yet" -ForegroundColor Yellow
        return
    }
    $links = ConvertTo-ServiceNowSyncedFrom -Principals $Model.principals -AnchorField $Settings.anchorField -PresentIds $present
    Send-ServiceNowBatch -Endpoint 'ingest/principal-relationships' -SystemId $SystemId -Scope @{ relationshipType = 'SyncedFrom' } -Records $links.links
    $local = @($Model.principals | Where-Object { -not $_.extendedAttributes.entraObjectId }).Count
    Write-Host "  $($links.links.Count) linked, $local local-only account(s)" -ForegroundColor Green
    if ($links.missing.Count -gt 0) {
        Write-Host "  $($links.missing.Count) account(s) name an Entra object id Identity Atlas has not loaded - not linked" -ForegroundColor Yellow
    }
}

# ─── Orchestration ───────────────────────────────────────────────
function Invoke-ServiceNowSyncPhases {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, [Parameter(Mandatory)]$Session, [Parameter(Mandatory)]$Settings)
    $data = Read-ServiceNowData -Session $Session -Settings $Settings
    $model = Build-ServiceNowModel -Data $data -AnchorField $Settings.anchorField
    Send-ServiceNowModel -SystemId $SystemId -Model $model -Sync $Settings.sync
    if ($Settings.sync.entraLinks -and $Settings.sync.users) { Send-ServiceNowEntraLinks -SystemId $SystemId -Model $model -Settings $Settings }
    return $model
}

function Complete-ServiceNowRun {
    [CmdletBinding()]
    param()
    Invoke-CrawlerViewRefresh | Out-Null
    Update-CrawlerProgress -Step 'Completed' -Pct 100
    Write-Host "`n=== ServiceNow Sync Complete ===" -ForegroundColor Green
}
