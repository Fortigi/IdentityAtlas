<#
.SYNOPSIS
    Pure record-shapers for the SharePoint Online crawler.

.DESCRIPTION
    Everything here takes its input as explicit parameters, does no I/O and reads no
    script scope, so it unit-tests against in-memory fixtures with zero mocks.

    The model follows the effective-access engine contract
    (docs/architecture/effective-access-engine.md §6), the same one Azure RM feeds:

      SharePointSite ─Contains→ SharePointWeb ─Contains→ SharePointList
      "<permission level> @ <node>"  = a SharePointRoleAssignment capability resource,
                                       written only where a node has its own permissions
      principal ─Direct→ capability  = one grant, propagationScope selfAndDescendants

    A node that breaks inheritance gets propagates=false on the Contains edge to it, so
    the engine stops handing the parent's permissions down at that point.

    Get-CapabilityId (tools/crawlers/shared) is pure, so calling it keeps these pure.
#>

# SharePoint's principal types (SP.Utilities.PrincipalType).
$script:SpoPrincipalUser = 1
$script:SpoPrincipalSecurityGroup = 4
$script:SpoPrincipalSharePointGroup = 8

# Claims that name everyone in the tenant rather than one object. Kept as one
# Group-shaped resource per claim, owned by the SharePoint system, so a grant to
# "Everyone except external users" is visible as exactly that.
$script:SpoWellKnownClaims = @(
    @{ pattern = '^c:0-\.f\|rolemanager\|spo-grid-all-users/'; key = 'everyoneExceptExternalUsers'; name = 'Everyone except external users' }
    @{ pattern = '^c:0\(\.s\|true$'; key = 'everyone'; name = 'Everyone' }
    @{ pattern = '^c:0!\.s\|windows$'; key = 'allUsersWindows'; name = 'All Users (windows)' }
)

# Permission levels that are SharePoint's own plumbing, not access anyone was given:
# Limited Access is stamped on a parent when something below it is shared. Recognised by
# kind (RoleTypeKind 1 = Guest) and by being hidden, not only by name: a site in another
# language calls it "Beperkte toegang", "Accès limité" ...
$script:SpoPlumbingRoles = @('Limited Access', 'Web-Only Limited Access')
$script:SpoRoleKindGuest = 1

# A deterministic id for something SharePoint numbers per site collection (a group,
# a login name). Reuses the engine's SHA256-UUID so there is one id algorithm.
function New-SpoSyntheticId {
    [CmdletBinding()]
    [OutputType([string])]
    param([Parameter(Mandatory)][string]$Scope, [Parameter(Mandatory)][string]$Key)
    return Get-CapabilityId -TargetNodeId ($Scope -replace '\|', '/') -CapabilityId ($Key -replace '\|', '/')
}

# A SharePoint member (role-assignment Member, group user, site admin) → what it is
# in Identity Atlas. RETURNS one of:
#   @{ kind='user';   upn; title; login }                   — resolve upn → Entra objectId
#   @{ kind='group';  objectId; title; login; ownersClaim }  — an Entra (security / M365) group
#   @{ kind='spgroup'; spGroupId; title }                    — a SharePoint group of this site
#   @{ kind='claim';  key; title; login }                    — a tenant-wide claim
#   $null                                                    — system / app accounts: not access
function Resolve-SpoMember {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Member)
    $login = [string]$Member.LoginName
    $title = [string]$Member.Title
    $ptype = [int]$Member.PrincipalType
    if ($ptype -eq $script:SpoPrincipalSharePointGroup) {
        return @{ kind = 'spgroup'; spGroupId = [int]$Member.Id; title = $title }
    }

    foreach ($w in $script:SpoWellKnownClaims) {
        if ($login -match $w.pattern) { return @{ kind = 'claim'; key = $w.key; title = $w.name; login = $login } }
    }

    if ($login -match '^c:0[to]\.c\|(tenant|federateddirectoryclaimprovider)\|([0-9a-fA-F-]{36})(_o)?$') {
        return @{ kind = 'group'; objectId = $Matches[2].ToLowerInvariant(); title = $title; login = $login; ownersClaim = [bool]$Matches[3] }
    }

    if ($login -match '^i:0#\.f\|membership\|(.+)$') {
        $upn = if ($Member.UserPrincipalName) { [string]$Member.UserPrincipalName } else { $Matches[1] }
        return @{ kind = 'user'; upn = $upn.ToLowerInvariant(); title = $title; login = $login }
    }

    return $null
}

# A site collection, subsite or list → a container node.
function New-SpoNodeRecord {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$Id,
        [Parameter(Mandatory)][ValidateSet('SharePointSite', 'SharePointWeb', 'SharePointList')][string]$ResourceType,
        [Parameter(Mandatory)][string]$DisplayName,
        [string]$Url,
        [bool]$HasUniqueRoleAssignments,
        [hashtable]$Extra = @{}
    )
    $ext = @{ url = $Url; hasUniqueRoleAssignments = $HasUniqueRoleAssignments }
    foreach ($k in $Extra.Keys) { if ($null -ne $Extra[$k] -and '' -ne $Extra[$k]) { $ext[$k] = $Extra[$k] } }
    return @{
        id = $Id.ToLowerInvariant(); displayName = $DisplayName; resourceType = $ResourceType
        externalId = $Url; enabled = $true; extendedAttributes = $ext
    }
}

# Parent → child. A child with its own permissions does not inherit the parent's.
function New-SpoContainsEdge {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$ParentId, [Parameter(Mandatory)][string]$ChildId, [bool]$ChildHasUniqueRoleAssignments)
    return @{
        parentResourceId = $ParentId.ToLowerInvariant(); childResourceId = $ChildId.ToLowerInvariant()
        relationshipType = 'Contains'; extendedAttributes = @{ propagates = -not $ChildHasUniqueRoleAssignments }
    }
}

# SPBasePermissions bits (the low 32 bits of a permission level's mask) that decide
# what holding the level allows. Full Control has every bit.
$script:SpoPermissionBit = @{
    ViewListItems = 0x1; AddListItems = 0x2; EditListItems = 0x4; DeleteListItems = 0x8
    ManagePermissions = 0x2000000; ManageWeb = 0x40000000
}
$script:SpoFullMask = @{ High = '2147483647'; Low = '4294967295' }

# What a permission level allows, in the activity types of the usage model, read
# from its own mask so a custom level ("Contribute without delete") is right too.
# $null when the level came without a mask: nothing is claimed. An empty list is a
# level that allows no activity (Limited Access).
function Get-SpoEnabledActivities {
    [CmdletBinding()]
    param($BasePermissions)
    if ($null -eq $BasePermissions -or $null -eq $BasePermissions.Low -or '' -eq [string]$BasePermissions.Low) { return $null }
    $low = [uint64]::Parse([string]$BasePermissions.Low, [cultureinfo]::InvariantCulture)
    $b = $script:SpoPermissionBit
    $out = [System.Collections.Generic.List[string]]::new()
    if ($low -band $b.ViewListItems) { $out.Add('Read') }
    if ($low -band ($b.AddListItems -bor $b.EditListItems)) { $out.Add('Write') }
    if ($low -band $b.DeleteListItems) { $out.Add('Delete') }
    if ($low -band ($b.ManagePermissions -bor $b.ManageWeb)) { $out.Add('Administer') }
    return , $out.ToArray()
}

# "<permission level> @ <node>" — one capability resource.
function New-SpoRoleAtNodeRecord {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$NodeId,
        [Parameter(Mandatory)][string]$NodeName,
        [Parameter(Mandatory)][string]$RoleName,
        [string]$Description,
        [bool]$IsCustom,
        $BasePermissions
    )
    $node = $NodeId.ToLowerInvariant()
    $allows = Get-SpoEnabledActivities -BasePermissions $BasePermissions
    return @{
        id = Get-CapabilityId -TargetNodeId $node -CapabilityId $RoleName
        displayName = "$RoleName @ $NodeName"; resourceType = 'SharePointRoleAssignment'; enabled = $true
        # Sent on every permission, also when unknown ($null), so a level that stops saying it is cleared.
        enabledActivities = if ($null -eq $allows) { $null } else { , @($allows) }
        extendedAttributes = @{ capabilityId = $RoleName; capabilityName = $RoleName; targetNodeId = $node; isCustom = $IsCustom; description = $Description }
    }
}

# A holder of a capability (or a member of a SharePoint group). Direct, allow, and it
# reaches everything below the node that does not break inheritance.
function New-SpoGrantRecord {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$ResourceId,
        [Parameter(Mandatory)][string]$PrincipalId,
        [Parameter(Mandatory)][string]$PrincipalType,
        [Parameter(Mandatory)][string]$ResourceType,
        [hashtable]$Extra = @{}
    )
    $rec = @{
        resourceId = $ResourceId; principalId = $PrincipalId.ToLowerInvariant(); principalType = $PrincipalType
        resourceType = $ResourceType; assignmentType = 'Direct'
    }
    if ($ResourceType -eq 'SharePointRoleAssignment') { $rec.effect = 'allow'; $rec.propagationScope = 'selfAndDescendants' }
    if ($Extra.Count -gt 0) { $rec.extendedAttributes = $Extra }
    return $rec
}

# A SharePoint group: lives in one site collection, so its id is site-scoped.
function New-SpoGroupRecord {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$SiteId, [Parameter(Mandatory)][string]$SiteTitle, [Parameter(Mandatory)]$Group)
    return @{
        id = New-SpoSyntheticId -Scope $SiteId.ToLowerInvariant() -Key "spo-group:$($Group.Id)"
        displayName = [string]$Group.Title; resourceType = 'SharePointGroup'; enabled = $true
        description = [string]$Group.Description
        extendedAttributes = @{ siteId = $SiteId.ToLowerInvariant(); siteTitle = $SiteTitle; spGroupId = [int]$Group.Id; ownerTitle = [string]$Group.OwnerTitle }
    }
}

# A tenant-wide claim as a Group-shaped resource of this SharePoint system.
function New-SpoClaimRecord {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$TenantId, [Parameter(Mandatory)]$Ref)
    return @{
        id = New-SpoSyntheticId -Scope $TenantId.ToLowerInvariant() -Key "spo-claim:$($Ref.key)"
        displayName = $Ref.title; resourceType = 'Group'; enabled = $true
        extendedAttributes = @{ wellKnownClaim = $Ref.key; loginName = $Ref.login; source = 'SharePoint' }
    }
}

# A SharePoint user the directory does not know (deleted from Entra, still named in the
# site). Its id is derived from the login name: there is no objectId to use.
function New-SpoUnknownUserStub {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$TenantId, [Parameter(Mandatory)]$Ref)
    return @{
        id = New-SpoSyntheticId -Scope $TenantId.ToLowerInvariant() -Key "spo-user:$($Ref.login)"
        displayName = if ($Ref.title) { $Ref.title } else { $Ref.upn }
        principalType = 'User'; userPrincipalName = $Ref.upn
        extendedAttributes = @{ orphaned = $true; loginName = $Ref.login; source = 'SharePoint' }
    }
}

# Should this permission level be written at all?
function Test-SpoRoleCounts {
    [CmdletBinding()]
    [OutputType([bool])]
    param([string]$RoleName, [bool]$IncludeLimitedAccess, [int]$RoleTypeKind = 0, [bool]$Hidden = $false)
    if (-not $RoleName) { return $false }
    if ($IncludeLimitedAccess) { return $true }
    if ($Hidden -or $RoleTypeKind -eq $script:SpoRoleKindGuest) { return $false }
    return $RoleName -notin $script:SpoPlumbingRoles
}

# The name of a web: its title, or (a site with no title, e.g. a tenant's root site in some
# languages) its URL.
function Get-SpoWebName {
    [CmdletBinding()]
    [OutputType([string])]
    param([Parameter(Mandatory)]$Web)
    $title = ([string]$Web.Title).Trim()
    if ($title) { return $title }
    return ([string]$Web.Url).TrimEnd('/')
}
