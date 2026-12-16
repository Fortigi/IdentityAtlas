<#
.SYNOPSIS
    Model step of the SharePoint Online crawler: site reads → ingest records.

.DESCRIPTION
    Pure (no I/O): takes what Read-SpoSite returned and fills one model hashtable.
    Who a grant goes to is kept as a member reference until every site is read; users
    are then resolved to Entra objectIds in one pass (Resolve-SpoHolders) and the
    references become principalIds.
#>

function New-SpoModel {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$TenantId)
    return @{
        tenantId = $TenantId
        nodes = [System.Collections.Generic.List[object]]::new()
        edges = [System.Collections.Generic.List[object]]::new()
        capabilities = [System.Collections.Generic.Dictionary[string, object]]::new()
        spGroups = [System.Collections.Generic.List[object]]::new()
        pending = [System.Collections.Generic.List[object]]::new()   # @{ resourceId; resourceType; ref; extra }
        sites = 0; webs = 0; lists = 0; brokenInheritance = 0
        # Usage evidence (SharePointCrawler.Activity.ps1); stays empty unless includeActivity is on.
        activity = [System.Collections.Generic.List[object]]::new()           # @{ resourceId; ref; lastModified; items }
        activityCoverage = [System.Collections.Generic.List[object]]::new()   # @{ resourceId; coveredFrom }
        activitySkipped = 0
    }
}

# The capability resource for (node, permission level), created on first use.
function Add-SpoCapability {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Model, [Parameter(Mandatory)][string]$NodeId, [Parameter(Mandatory)][string]$NodeName, [Parameter(Mandatory)]$Role)
    $rec = New-SpoRoleAtNodeRecord -NodeId $NodeId -NodeName $NodeName -RoleName ([string]$Role.Name) -Description ([string]$Role.Description) -IsCustom ([int]$Role.RoleTypeKind -eq 0) -BasePermissions $Role.BasePermissions
    if (-not $Model.capabilities.ContainsKey($rec.id)) { $Model.capabilities[$rec.id] = $rec }
    return $rec.id
}

# A member reference with its site, so a SharePoint group resolves to the right site's group.
function Add-SpoPending {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Model, [Parameter(Mandatory)][string]$ResourceId, [Parameter(Mandatory)][string]$ResourceType, [Parameter(Mandatory)]$Member, [Parameter(Mandatory)][string]$SiteId, [hashtable]$Extra = @{})
    $ref = Resolve-SpoMember -Member $Member
    if (-not $ref) { return }
    $ref.siteId = $SiteId
    $Model.pending.Add(@{ resourceId = $ResourceId; resourceType = $ResourceType; ref = $ref; extra = $Extra })
}

# The role assignments declared at one node → capabilities + pending grants.
function Add-SpoRoleAssignments {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Model, [Parameter(Mandatory)][string]$NodeId, [Parameter(Mandatory)][string]$NodeName, [Parameter(Mandatory)][string]$SiteId, $RoleAssignments = @(), [bool]$IncludeLimitedAccess)
    foreach ($ra in @($RoleAssignments)) {
        foreach ($role in @($ra.RoleDefinitionBindings)) {
            if (-not (Test-SpoRoleCounts -RoleName ([string]$role.Name) -IncludeLimitedAccess $IncludeLimitedAccess -RoleTypeKind ([int]$role.RoleTypeKind) -Hidden ([bool]$role.Hidden))) { continue }
            $capId = Add-SpoCapability -Model $Model -NodeId $NodeId -NodeName $NodeName -Role $role
            Add-SpoPending -Model $Model -ResourceId $capId -ResourceType 'SharePointRoleAssignment' -Member $ra.Member -SiteId $SiteId
        }
    }
}

function Add-SpoListNodes {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Model, [Parameter(Mandatory)]$WebEntry, [Parameter(Mandatory)][string]$WebNodeId, [Parameter(Mandatory)][string]$SiteId, [bool]$IncludeLimitedAccess)
    foreach ($le in @($WebEntry.lists)) {
        $l = $le.list
        $unique = [bool]$l.HasUniqueRoleAssignments
        $url = if ($l.RootFolder.ServerRelativeUrl) { [string]$l.RootFolder.ServerRelativeUrl } else { '' }
        # A list id is unique only within its site collection: sites made from one template
        # share the GUIDs of their standard libraries (Documents, Site Pages, ...).
        $listId = ([string]$l.Id).ToLowerInvariant()
        $node = New-SpoNodeRecord -Id (New-SpoSyntheticId -Scope $SiteId -Key "list/$listId") -ResourceType 'SharePointList' -DisplayName "$($l.Title) ($(Get-SpoWebName -Web $WebEntry.web))" -Url $url -HasUniqueRoleAssignments $unique `
            -Extra @{ siteId = $SiteId; listId = $listId; baseTemplate = [int]$l.BaseTemplate; itemCount = [int]$l.ItemCount; listTitle = [string]$l.Title }
        $Model.nodes.Add($node)
        $Model.edges.Add((New-SpoContainsEdge -ParentId $WebNodeId -ChildId $node.id -ChildHasUniqueRoleAssignments $unique))
        $Model.lists++
        if ($le.ContainsKey('lastWriters')) { Add-SpoListActivity -Model $Model -NodeId $node.id -SiteId $SiteId -ListCreated $l.Created -Items $le.lastWriters }
        if ($unique) {
            $Model.brokenInheritance++
            Add-SpoRoleAssignments -Model $Model -NodeId $node.id -NodeName $node.displayName -SiteId $SiteId -RoleAssignments $le.roleAssignments -IncludeLimitedAccess $IncludeLimitedAccess
        }
    }
}

# One web → its node (the site collection's own node for the root web), edge, grants, lists.
function Add-SpoWeb {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Model, [Parameter(Mandatory)]$WebEntry, [Parameter(Mandatory)][string]$SiteId, [Parameter(Mandatory)][hashtable]$WebNodeIds, [bool]$IncludeLimitedAccess)
    $w = $WebEntry.web
    $isRoot = -not $WebEntry.parentId
    $nodeId = if ($isRoot) { $SiteId } else { ([string]$w.Id).ToLowerInvariant() }
    $WebNodeIds[([string]$w.Id).ToLowerInvariant()] = $nodeId
    $unique = $isRoot -or [bool]$w.HasUniqueRoleAssignments
    $type = if ($isRoot) { 'SharePointSite' } else { 'SharePointWeb' }
    $node = New-SpoNodeRecord -Id $nodeId -ResourceType $type -DisplayName (Get-SpoWebName -Web $w) -Url ([string]$w.Url) -HasUniqueRoleAssignments $unique `
        -Extra @{ siteId = $SiteId; webId = ([string]$w.Id).ToLowerInvariant(); webTemplate = [string]$w.WebTemplate; serverRelativeUrl = [string]$w.ServerRelativeUrl; depth = $WebEntry.depth }
    $Model.nodes.Add($node)
    if ($isRoot) { $Model.sites++ }
    else {
        $Model.webs++
        $Model.edges.Add((New-SpoContainsEdge -ParentId $WebNodeIds[([string]$WebEntry.parentId).ToLowerInvariant()] -ChildId $nodeId -ChildHasUniqueRoleAssignments $unique))
        if ($unique) { $Model.brokenInheritance++ }
    }

    if ($unique) { Add-SpoRoleAssignments -Model $Model -NodeId $nodeId -NodeName $node.displayName -SiteId $SiteId -RoleAssignments $WebEntry.roleAssignments -IncludeLimitedAccess $IncludeLimitedAccess }
    Add-SpoListNodes -Model $Model -WebEntry $WebEntry -WebNodeId $nodeId -SiteId $SiteId -IncludeLimitedAccess $IncludeLimitedAccess
}

# One site read → nodes, edges, capabilities, SharePoint groups and pending holders.
function Add-SpoSiteToModel {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Model, [Parameter(Mandatory)][hashtable]$Read, [bool]$IncludeLimitedAccess)
    $siteId = ([string]$Read.site.Id).ToLowerInvariant()
    $title = [string]$Read.webs[0].web.Title
    $webNodeIds = @{}
    foreach ($we in $Read.webs) { Add-SpoWeb -Model $Model -WebEntry $we -SiteId $siteId -WebNodeIds $webNodeIds -IncludeLimitedAccess $IncludeLimitedAccess }

    foreach ($g in @($Read.groups)) {
        $rec = New-SpoGroupRecord -SiteId $siteId -SiteTitle $title -Group $g
        $Model.spGroups.Add($rec)
        foreach ($u in @($g.Users)) { Add-SpoPending -Model $Model -ResourceId $rec.id -ResourceType 'SharePointGroup' -Member $u -SiteId $siteId }
    }

    if (@($Read.admins).Count -gt 0) {
        $capId = Add-SpoCapability -Model $Model -NodeId $siteId -NodeName $title -Role @{ Name = 'Site Collection Administrator'; Description = 'Full control of the site collection, including every subsite and list, whatever their own permissions say.'; RoleTypeKind = 5; BasePermissions = $script:SpoFullMask }
        foreach ($a in @($Read.admins)) { Add-SpoPending -Model $Model -ResourceId $capId -ResourceType 'SharePointRoleAssignment' -Member $a -SiteId $siteId -Extra @{ siteCollectionAdmin = $true } }
    }
}

# The distinct UPNs the model needs an objectId for.
function Get-SpoPendingUpns {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Model)
    return ,@($Model.pending | Where-Object { $_.ref.kind -eq 'user' } | ForEach-Object { $_.ref.upn } | Sort-Object -Unique)
}

# One reference → @{ id; holderType ('User' or 'Group': what the grant's principalType says);
# orphan (unknown-user stub) or claim (claim resource) when the holder needs one }.
function Resolve-SpoHolder {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Ref, [hashtable]$UserIds = @{}, [Parameter(Mandatory)][string]$TenantId)
    switch ($Ref.kind) {
        'user' {
            $oid = $UserIds[$Ref.upn]
            if ($oid) { return @{ id = $oid; holderType = 'User'; directory = $true } }
            $stub = New-SpoUnknownUserStub -TenantId $TenantId -Ref $Ref
            return @{ id = $stub.id; holderType = 'User'; orphan = $stub }
        }
        'group' { return @{ id = $Ref.objectId; holderType = 'Group'; directory = $true; title = $Ref.title; ownersClaim = $Ref.ownersClaim } }
        'spgroup' { return @{ id = New-SpoSyntheticId -Scope $Ref.siteId -Key "spo-group:$($Ref.spGroupId)"; holderType = 'Group' } }
        'claim' { $c = New-SpoClaimRecord -TenantId $TenantId -Ref $Ref; return @{ id = $c.id; holderType = 'Group'; claim = $c } }
    }
}

# What a resolved holder needs beyond its grant: a stub, a claim resource, a directory
# presence check, a display name. Added to the -Out buckets of ConvertTo-SpoHolderRecords.
function Add-SpoHolderNeeds {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Holder, [Parameter(Mandatory)][hashtable]$Out)
    if ($Holder.orphan) { $Out.userStubs[$Holder.id] = $Holder.orphan }
    if ($Holder.claim) { $Out.claims[$Holder.id] = $Holder.claim }
    if ($Holder.directory) { $Out.directoryIds[$Holder.id] = $Holder.holderType }
    if ($Holder.title) { $Out.groupTitles[$Holder.id] = $Holder.title }
}

# Pending references → grant / membership records, plus the stubs and claim resources
# they need. RETURNS @{ grants; memberships; userStubs; claims; directoryIds; groupTitles }.
function ConvertTo-SpoHolderRecords {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Model, [hashtable]$UserIds = @{})
    $out = @{ grants = [System.Collections.Generic.List[object]]::new(); memberships = [System.Collections.Generic.List[object]]::new()
              userStubs = @{}; claims = @{}; directoryIds = @{}; groupTitles = @{} }
    $seen = [System.Collections.Generic.HashSet[string]]::new()
    foreach ($p in $Model.pending) {
        $h = Resolve-SpoHolder -Ref $p.ref -UserIds $UserIds -TenantId $Model.tenantId
        Add-SpoHolderNeeds -Holder $h -Out $out
        if (-not $seen.Add("$($p.resourceId)|$($h.id)")) { continue }
        $extra = @{} + $p.extra
        if ($h.ownersClaim) { $extra.viaGroupOwnersClaim = $true }
        $rec = New-SpoGrantRecord -ResourceId $p.resourceId -PrincipalId $h.id -PrincipalType $h.holderType -ResourceType $p.resourceType -Extra $extra
        if ($p.resourceType -eq 'SharePointGroup') { $out.memberships.Add($rec) } else { $out.grants.Add($rec) }
    }
    return $out
}
