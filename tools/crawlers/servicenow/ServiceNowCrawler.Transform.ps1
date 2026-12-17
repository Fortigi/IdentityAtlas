<#
.SYNOPSIS
    Pure record-shapers for the ServiceNow crawler.

.DESCRIPTION
    One Table API row in, one Identity Atlas ingest record out. Rows are read with
    sysparm_exclude_reference_link=true, so a reference field is the referenced
    sys_id as a plain string and a boolean is the string 'true' / 'false'.

    Every function takes its input as explicit parameters, does no I/O and returns
    the record (or $null for "skip"), so the file unit-tests against in-memory rows
    — see test/unit/ServiceNowCrawlerTransform.Tests.ps1.

    Records use the deterministic-id contract: the ServiceNow sys_id is sent as
    externalId and the ingest derives the UUID from it (idGeneration='deterministic'),
    so cross-entity references (principalExternalId / resourceExternalId /
    parentExternalId / childExternalId) land on the same rows on every run.
#>

#region Value helpers

# ServiceNow booleans arrive as 'true' / 'false' strings (or real booleans from a mock).
function ConvertFrom-ServiceNowBool {
    [CmdletBinding()]
    [OutputType([bool])]
    param($Value)
    if ($Value -is [bool]) { return $Value }
    return ([string]$Value).Trim().ToLowerInvariant() -eq 'true'
}

# '' → $null; anything else → trimmed string.
function Get-ServiceNowString {
    [CmdletBinding()]
    param($Value)
    if ($null -eq $Value) { return $null }
    $s = ([string]$Value).Trim()
    if ($s.Length -eq 0) { return $null }
    return $s
}

# ServiceNow stores date-times in UTC as 'yyyy-MM-dd HH:mm:ss' (the Table API returns
# the stored value unless sysparm_display_value is set). → ISO 8601 with Z, or $null.
function ConvertFrom-ServiceNowDateTime {
    [CmdletBinding()]
    param($Value)
    $s = Get-ServiceNowString $Value
    if (-not $s) { return $null }
    $parsed = [DateTime]::MinValue
    $styles = [Globalization.DateTimeStyles]::AssumeUniversal -bor [Globalization.DateTimeStyles]::AdjustToUniversal
    if ([DateTime]::TryParseExact($s, 'yyyy-MM-dd HH:mm:ss', [Globalization.CultureInfo]::InvariantCulture, $styles, [ref]$parsed)) {
        return $parsed.ToString('yyyy-MM-ddTHH:mm:ssZ')
    }
    return $null
}

# Drop $null / '' values so the ingest's delta COALESCE never overwrites a stored
# value with "unknown".
function Remove-ServiceNowEmpty {
    [CmdletBinding()]
    param([hashtable]$Table)
    $out = @{}
    foreach ($k in $Table.Keys) {
        $v = $Table[$k]
        if ($null -eq $v) { continue }
        if ($v -is [string] -and $v.Length -eq 0) { continue }
        $out[$k] = $v
    }
    return $out
}

# A ServiceNow reference value that really is a sys_id (32 hex characters). Some
# reference columns carry placeholders instead (granted_by = not-applicable).
function Get-ServiceNowSysId {
    [CmdletBinding()]
    param($Value)
    $s = Get-ServiceNowString $Value
    if ($s -and $s -match '^[0-9a-fA-F]{32}$') { return $s.ToLowerInvariant() }
    return $null
}

# A value of the configured Entra anchor field that is a usable object id (a GUID).
function Get-ServiceNowEntraObjectId {
    [CmdletBinding()]
    param($Row, [string]$AnchorField)
    if (-not $AnchorField -or $null -eq $Row) { return $null }
    $v = Get-ServiceNowString $Row.$AnchorField
    if (-not $v) { return $null }
    $g = [Guid]::Empty
    if ([Guid]::TryParse($v, [ref]$g)) { return $g.ToString() }
    return $null
}

#endregion Value helpers

#region Accounts, groups, roles

# sys_user → Principals record. Every ServiceNow account is a principalType 'User':
# ServiceNow has no separate class for integration accounts, so those are marked in
# extendedAttributes (webServiceAccessOnly / internalIntegrationUser) rather than typed.
function ConvertTo-ServiceNowPrincipalRecord {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Row, [string]$AnchorField)
    $id = Get-ServiceNowString $Row.sys_id
    if (-not $id) { return $null }
    $userName = Get-ServiceNowString $Row.user_name
    $display = Get-ServiceNowString $Row.name
    if (-not $display) { $display = $userName }
    if (-not $display) { $display = $id }
    $active = ConvertFrom-ServiceNowBool $Row.active
    $locked = ConvertFrom-ServiceNowBool $Row.locked_out
    $entraId = Get-ServiceNowEntraObjectId -Row $Row -AnchorField $AnchorField
    $ext = Remove-ServiceNowEmpty @{
        userName                = $userName
        active                  = $active
        lockedOut               = $locked
        webServiceAccessOnly    = ConvertFrom-ServiceNowBool $Row.web_service_access_only
        internalIntegrationUser = ConvertFrom-ServiceNowBool $Row.internal_integration_user
        lastLoginTime           = ConvertFrom-ServiceNowDateTime $Row.last_login_time
        source                  = Get-ServiceNowString $Row.source
        singleSignOn            = [bool](Get-ServiceNowString $Row.sso_source)
        entraObjectId           = $entraId
        accountOrigin           = if ($entraId) { 'Entra ID' } else { 'Local' }
    }
    return Remove-ServiceNowEmpty @{
        externalId         = $id
        displayName        = $display
        principalType      = 'User'
        accountEnabled     = ($active -and -not $locked)
        email              = Get-ServiceNowString $Row.email
        givenName          = Get-ServiceNowString $Row.first_name
        surname            = Get-ServiceNowString $Row.last_name
        department         = Get-ServiceNowString $Row.'department.name'
        jobTitle           = Get-ServiceNowString $Row.title
        employeeId         = Get-ServiceNowString $Row.employee_number
        managerExternalId  = Get-ServiceNowString $Row.manager
        createdDateTime    = ConvertFrom-ServiceNowDateTime $Row.sys_created_on
        extendedAttributes = $ext
    }
}

# sys_user_group → Resources record (resourceType Group). A group Entra ID provisioning
# made carries its Entra group's object id in the anchor field, like an account.
function ConvertTo-ServiceNowGroupRecord {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Row, [string]$AnchorField)
    $id = Get-ServiceNowString $Row.sys_id
    if (-not $id) { return $null }
    $name = Get-ServiceNowString $Row.name
    return Remove-ServiceNowEmpty @{
        externalId         = $id
        displayName        = if ($name) { $name } else { $id }
        description        = Get-ServiceNowString $Row.description
        resourceType       = 'Group'
        enabled            = ConvertFrom-ServiceNowBool $Row.active
        mail               = Get-ServiceNowString $Row.email
        createdDateTime    = ConvertFrom-ServiceNowDateTime $Row.sys_created_on
        extendedAttributes = Remove-ServiceNowEmpty @{
            hasManager = [bool](Get-ServiceNowString $Row.manager)
            parentGroupSysId = Get-ServiceNowString $Row.parent
            entraObjectId = Get-ServiceNowEntraObjectId -Row $Row -AnchorField $AnchorField
        }
    }
}

# sys_user_role → Resources record (resourceType ServiceNowRole).
function ConvertTo-ServiceNowRoleRecord {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Row)
    $id = Get-ServiceNowString $Row.sys_id
    $name = Get-ServiceNowString $Row.name
    if (-not $id -or -not $name) { return $null }
    return Remove-ServiceNowEmpty @{
        externalId         = $id
        displayName        = $name
        description        = Get-ServiceNowString $Row.description
        resourceType       = 'ServiceNowRole'
        createdDateTime    = ConvertFrom-ServiceNowDateTime $Row.sys_created_on
        extendedAttributes = Remove-ServiceNowEmpty @{
            roleName          = $name
            elevatedPrivilege = ConvertFrom-ServiceNowBool $Row.elevated_privilege
            assignableBy      = Get-ServiceNowString $Row.assignable_by
            scope             = Get-ServiceNowString $Row.'sys_scope.scope'
        }
    }
}

# Role sys_ids that grants and links point at but the role read did not return. ServiceNow
# hides some role rows from a non-admin account (the admin role itself among them) while
# their grants stay readable; without a record those grants would be dropped.
# Returns @{ sysId; table; field } per role: where to read its name from.
function Get-ServiceNowUnreadRoleIds {
    [CmdletBinding()]
    param($Roles = @(), $UserRoles = @(), $GroupRoles = @(), $RoleContains = @())
    $known = @{}
    foreach ($r in $Roles) { $id = Get-ServiceNowSysId $r.sys_id; if ($id) { $known[$id] = $true } }
    $missing = [ordered]@{}
    $refs = @(
        foreach ($row in $UserRoles) { , @($row.role, 'sys_user_has_role', 'role') }
        foreach ($row in $GroupRoles) { , @($row.role, 'sys_group_has_role', 'role') }
        foreach ($row in $RoleContains) { , @($row.role, 'sys_user_role_contains', 'role'); , @($row.contains, 'sys_user_role_contains', 'contains') }
    )
    foreach ($ref in $refs) {
        $id = Get-ServiceNowSysId $ref[0]
        if (-not $id -or $known[$id] -or $missing.Contains($id)) { continue }
        $missing[$id] = @{ sysId = $id; table = $ref[1]; field = $ref[2] }
    }
    return @($missing.Values)
}

# A role the account may not read: known by sys_id and (when ServiceNow gave it) its name.
function ConvertTo-ServiceNowHiddenRoleRecord {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$SysId, [string]$Name)
    $display = if ($Name) { $Name } else { $SysId }
    return @{
        externalId         = $SysId
        displayName        = $display
        resourceType       = 'ServiceNowRole'
        extendedAttributes = Remove-ServiceNowEmpty @{ roleName = $Name; detailsHidden = $true }
    }
}

#endregion Accounts, groups, roles

#region Links

# sys_user_grmember rows → Direct assignments on the group. A row whose user or group
# was not read in this run is skipped (it would point at a row this batch does not own).
function ConvertTo-ServiceNowMemberships {
    [CmdletBinding()]
    param($Rows = @(), [hashtable]$UserIds = @{}, [hashtable]$GroupIds = @{})
    $out = [System.Collections.Generic.List[object]]::new()
    $seen = @{}
    $skipped = 0
    foreach ($r in @($Rows)) {
        $u = Get-ServiceNowString $r.user
        $g = Get-ServiceNowString $r.group
        if (-not $u -or -not $g -or -not $UserIds.ContainsKey($u) -or -not $GroupIds.ContainsKey($g)) { $skipped++; continue }
        $key = "$g|$u"
        if ($seen.ContainsKey($key)) { continue }
        $seen[$key] = $true
        [void]$out.Add(@{ resourceExternalId = $g; principalExternalId = $u; assignmentType = 'Direct'; resourceType = 'Group'; principalType = 'User' })
    }
    return @{ assignments = @($out); skipped = $skipped }
}

# A sys_user_has_role row counts when it is active (or carries no state) and both its
# user and its role were read in this run.
function Test-ServiceNowRoleGrantRow {
    [CmdletBinding()]
    param($Row, [hashtable]$UserIds, [hashtable]$RoleIds)
    $state = Get-ServiceNowString $Row.state
    if ($state -and $state -ne 'active') { return $false }
    $u = Get-ServiceNowString $Row.user
    $role = Get-ServiceNowString $Row.role
    return [bool]($u -and $role -and $UserIds.ContainsKey($u) -and $RoleIds.ContainsKey($role))
}

function Add-ServiceNowUniqueId {
    [CmdletBinding()]
    param([System.Collections.Generic.List[string]]$List, [string]$Value)
    if ($Value -and -not $List.Contains($Value)) { $List.Add($Value) }
}

# One collapsed grant → its ingest record. Built key by key: an if-expression would unroll
# a one-element list into a string.
function ConvertTo-ServiceNowRoleAssignmentRecord {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Grant)
    $ext = @{}
    if ($Grant.groups.Count) { $ext.grantedByGroupSysIds = $Grant.groups.ToArray() }
    if ($Grant.roles.Count) { $ext.includedInRoleSysIds = $Grant.roles.ToArray() }
    $rec = @{ resourceExternalId = $Grant.resourceExternalId; principalExternalId = $Grant.principalExternalId; assignmentType = $Grant.assignmentType
              resourceType = 'ServiceNowRole'; principalType = 'User' }
    if ($ext.Count) { $rec.extendedAttributes = $ext }
    return $rec
}

# sys_user_has_role rows → assignments on the role. ServiceNow writes one row per way a user
# holds a role; inherited rows (through a group or a containing role) become Indirect, the
# rest Direct, collapsed to one per role|user|type that lists every group and role it came
# through. Inactive rows and rows whose user or role was not read are skipped.
function ConvertTo-ServiceNowRoleAssignments {
    [CmdletBinding()]
    param($Rows = @(), [hashtable]$UserIds = @{}, [hashtable]$RoleIds = @{})
    $byKey = [ordered]@{}
    $skipped = 0
    foreach ($r in @($Rows)) {
        if (-not (Test-ServiceNowRoleGrantRow -Row $r -UserIds $UserIds -RoleIds $RoleIds)) {
            if (-not (Get-ServiceNowString $r.state) -or (Get-ServiceNowString $r.state) -eq 'active') { $skipped++ }
            continue
        }
        $u = Get-ServiceNowString $r.user
        $role = Get-ServiceNowString $r.role
        $type = if (ConvertFrom-ServiceNowBool $r.inherited) { 'Indirect' } else { 'Direct' }
        $key = "$role|$u|$type"
        if (-not $byKey.Contains($key)) {
            $byKey[$key] = @{ resourceExternalId = $role; principalExternalId = $u; assignmentType = $type
                              groups = [System.Collections.Generic.List[string]]::new(); roles = [System.Collections.Generic.List[string]]::new() }
        }
        Add-ServiceNowUniqueId -List $byKey[$key].groups -Value (Get-ServiceNowSysId $r.granted_by)
        Add-ServiceNowUniqueId -List $byKey[$key].roles -Value (Get-ServiceNowSysId $r.included_in_role)
    }
    $out = foreach ($a in $byKey.Values) { ConvertTo-ServiceNowRoleAssignmentRecord -Grant $a }
    return @{ assignments = @($out); skipped = $skipped }
}

# A link counts when both ends are set, differ, and were read in this run.
function Test-ServiceNowLinkEnds {
    [CmdletBinding()]
    param([string]$Parent, [string]$Child, [hashtable]$ParentIds, [hashtable]$ChildIds)
    return [bool]($Parent -and $Child -and $Parent -ne $Child -and $ParentIds.ContainsKey($Parent) -and $ChildIds.ContainsKey($Child))
}

# The resource-to-resource links:
#   sys_group_has_role       group ─GrantsAccessTo→ role   (members get the role)
#   sys_user_role_contains   role  ─GrantsAccessTo→ role   (holding one gives the other)
#   sys_user_group.parent    parent group ─Contains→ child group (child inherits the parent's roles)
function ConvertTo-ServiceNowRelationships {
    [CmdletBinding()]
    param($GroupRoleRows = @(), $RoleContainsRows = @(), $GroupRows = @(), [hashtable]$GroupIds = @{}, [hashtable]$RoleIds = @{})
    $grants = [System.Collections.Generic.List[object]]::new()
    $contains = [System.Collections.Generic.List[object]]::new()
    $seen = @{}
    $pairs = @(
        foreach ($r in @($GroupRoleRows)) { , @($grants, (Get-ServiceNowString $r.group), (Get-ServiceNowString $r.role), $GroupIds, $RoleIds, 'GrantsAccessTo') }
        foreach ($r in @($RoleContainsRows)) { , @($grants, (Get-ServiceNowString $r.role), (Get-ServiceNowString $r.contains), $RoleIds, $RoleIds, 'GrantsAccessTo') }
        foreach ($r in @($GroupRows)) { , @($contains, (Get-ServiceNowString $r.parent), (Get-ServiceNowString $r.sys_id), $GroupIds, $GroupIds, 'Contains') }
    )
    foreach ($p in $pairs) {
        if (-not (Test-ServiceNowLinkEnds -Parent $p[1] -Child $p[2] -ParentIds $p[3] -ChildIds $p[4])) { continue }
        $k = "$($p[5])|$($p[1])|$($p[2])"
        if ($seen.ContainsKey($k)) { continue }
        $seen[$k] = $true
        [void]$p[0].Add(@{ parentExternalId = $p[1]; childExternalId = $p[2]; relationshipType = $p[5] })
    }
    return @{ grants = @($grants); contains = @($contains) }
}

# A group's manager can change its membership in ServiceNow, so the manager is its
# owner: one GroupOwnership resource per managed group, linked to the group with
# HasOwnership, and a Direct assignment for the manager — the same shape the Entra ID
# and LDAP crawlers write.
function ConvertTo-ServiceNowGroupOwnership {
    [CmdletBinding()]
    param($GroupRows = @(), [hashtable]$UserIds = @{})
    $resources = [System.Collections.Generic.List[object]]::new()
    $relationships = [System.Collections.Generic.List[object]]::new()
    $assignments = [System.Collections.Generic.List[object]]::new()
    $skipped = 0
    foreach ($r in @($GroupRows)) {
        $g = Get-ServiceNowString $r.sys_id
        $mgr = Get-ServiceNowString $r.manager
        if (-not $g -or -not $mgr) { continue }
        if (-not $UserIds.ContainsKey($mgr)) { $skipped++; continue }
        $ownId = "ownership:$g"
        $name = Get-ServiceNowString $r.name
        [void]$resources.Add(@{ externalId = $ownId; displayName = if ($name) { $name } else { $g }; resourceType = 'GroupOwnership'
                                extendedAttributes = @{ ownedGroupSysId = $g } })
        [void]$relationships.Add(@{ parentExternalId = $g; childExternalId = $ownId; relationshipType = 'HasOwnership' })
        [void]$assignments.Add(@{ resourceExternalId = $ownId; principalExternalId = $mgr; assignmentType = 'Direct'; resourceType = 'GroupOwnership'; principalType = 'User' })
    }
    return @{ resources = @($resources); relationships = @($relationships); assignments = @($assignments); skipped = $skipped }
}

# Records (accounts or groups) whose anchor field names an Entra ID object → { matched
# = @(@{ record; oid }), missing = object ids Identity Atlas has not loaded }. Only ids in
# -PresentIds match: a link to an object Identity Atlas has not loaded would fail the
# batch on the foreign key, so those are returned for the run to report.
function Split-ServiceNowAnchored {
    [CmdletBinding()]
    param($Records = @(), $PresentIds = @())
    $present = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach ($p in @($PresentIds)) { if ($p) { [void]$present.Add([string]$p) } }
    $matched = [System.Collections.Generic.List[object]]::new()
    $missing = [System.Collections.Generic.List[string]]::new()
    foreach ($r in @($Records)) {
        $oid = $r.extendedAttributes.entraObjectId
        if (-not $oid) { continue }
        if ($present.Contains($oid)) { [void]$matched.Add(@{ record = $r; oid = $oid.ToLowerInvariant() }) } else { [void]$missing.Add($oid) }
    }
    return @{ matched = @($matched); missing = @($missing) }
}

# Accounts → PrincipalRelationships SyncedFrom: this ServiceNow account is a copy of that
# Entra account.
function ConvertTo-ServiceNowSyncedFrom {
    [CmdletBinding()]
    param($Principals = @(), [string]$AnchorField, $PresentIds = @())
    $s = Split-ServiceNowAnchored -Records $Principals -PresentIds $PresentIds
    $links = @($s.matched | ForEach-Object {
            @{ principalExternalId = $_.record.externalId; relatedPrincipalId = $_.oid; relationshipType = 'SyncedFrom'; extendedAttributes = @{ matchedOn = $AnchorField } }
        })
    return @{ links = $links; missing = $s.missing }
}

# Groups → ResourceRelationships SyncedFrom: this ServiceNow group (the child) is a copy
# of that Entra group (the parent); its members are managed in Entra ID.
function ConvertTo-ServiceNowGroupSyncedFrom {
    [CmdletBinding()]
    param($Groups = @(), [string]$AnchorField, $PresentIds = @())
    $s = Split-ServiceNowAnchored -Records $Groups -PresentIds $PresentIds
    $links = @($s.matched | ForEach-Object {
            @{ childExternalId = $_.record.externalId; parentResourceId = $_.oid; relationshipType = 'SyncedFrom'; extendedAttributes = @{ matchedOn = $AnchorField } }
        })
    return @{ links = $links; missing = $s.missing }
}

#endregion Links
