<#
.SYNOPSIS
    Pure record-shapers for the file-share crawler.

.DESCRIPTION
    Turns parsed shares, folders and ACEs into the effective-access engine's crawler
    contract (docs/architecture/effective-access-engine.md §6), the same shape the
    Azure RM crawler emits:

      FileServer ─Contains→ FileShare ─Contains→ Folder ─Contains→ Folder …
      "<level> @ <node>" capability resources (SharePermission / NtfsPermission)
      one Direct grant per trustee, with effect (allow / deny) and propagationScope

    Only EXPLICIT ACEs become grants; an inherited ACE is what the engine derives by
    walking Contains down from where it was declared. A folder whose DACL is
    protected (inheritance disabled) gets propagates=false on the edge above it.

    Every function takes its input as parameters and does no I/O.
#>

# Access-mask bits (MS-DTYP 2.4.3), folder meaning.
$script:FsRight = @{
    ListData = 0x1; AddFile = 0x2; AddSubdir = 0x4; Traverse = 0x20; DeleteChild = 0x40
    Delete = 0x10000; ReadControl = 0x20000; WriteDac = 0x40000; WriteOwner = 0x80000
}
$script:FsFullControl = 0x1F01FF
$script:FsModify = 0x1301BF
$script:FsReadExecute = 0x1200A9

# ACE flags.
$script:FsAceFlag = @{ ObjectInherit = 0x1; ContainerInherit = 0x2; NoPropagate = 0x4; InheritOnly = 0x8; Inherited = 0x10 }

# SE_DACL_PROTECTED in the descriptor's control word: inheritance is disabled here.
$script:FsDaclProtected = 0x1000

# Trustees that are not access: the system account and the creator placeholders
# (CREATOR OWNER is replaced by the real creator on every new child).
$script:FsIgnoredSids = @('S-1-5-18', 'S-1-3-0', 'S-1-3-1', 'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464')

# Well-known SIDs no directory holds (MS-DTYP 2.4.2.4), shown under their Windows names.
$script:FsWellKnownSids = @{
    'S-1-1-0'      = 'Everyone'
    'S-1-5-11'     = 'Authenticated Users'
    'S-1-5-7'      = 'Anonymous Logon'
    'S-1-5-2'      = 'Network'
    'S-1-5-4'      = 'Interactive'
    'S-1-5-32-544' = 'BUILTIN\Administrators'
    'S-1-5-32-545' = 'BUILTIN\Users'
    'S-1-5-32-546' = 'BUILTIN\Guests'
    'S-1-5-32-547' = 'BUILTIN\Power Users'
    'S-1-5-32-549' = 'BUILTIN\Server Operators'
    'S-1-5-32-551' = 'BUILTIN\Backup Operators'
}

# GENERIC_* bits (inherit-only ACEs use them) mapped to the folder rights they stand for.
function Expand-FsGenericMask {
    [CmdletBinding()]
    param([int64]$Mask)
    $m = $Mask -band 0x0FFFFFFF
    if ($Mask -band 0x10000000) { $m = $m -bor $script:FsFullControl }
    if ($Mask -band 0x20000000) { $m = $m -bor 0x1200A0 }
    if ($Mask -band 0x40000000) { $m = $m -bor 0x120116 }
    if ($Mask -band 0x80000000) { $m = $m -bor 0x120089 }
    return [int64]$m
}

function Test-FsAllBits {
    [CmdletBinding()]
    param([int64]$Mask, [int64]$Bits)
    return (($Mask -band $Bits) -eq $Bits)
}

# An NTFS access mask → the level Windows' Security tab would show. Masks that
# match no standard level but can change permissions or take ownership read as
# "ChangePermissions": that is the over-privilege worth seeing.
function Get-NtfsAccessLevel {
    [CmdletBinding()]
    param([int64]$Mask)
    $m = Expand-FsGenericMask $Mask
    if (Test-FsAllBits $m $script:FsFullControl) { return 'FullControl' }
    if ($m -band ($script:FsRight.WriteDac -bor $script:FsRight.WriteOwner)) { return 'ChangePermissions' }
    if (Test-FsAllBits $m $script:FsModify) { return 'Modify' }
    $read = [bool]($m -band $script:FsRight.ListData)
    $write = [bool]($m -band ($script:FsRight.AddFile -bor $script:FsRight.AddSubdir))
    if ($read -and $write) { return 'ReadWrite' }
    if ($write) { return 'Write' }
    if (Test-FsAllBits $m $script:FsReadExecute) { return 'ReadAndExecute' }
    if ($read) { return 'Read' }
    if ($m -band $script:FsRight.Traverse) { return 'Traverse' }
    return 'Special'
}

# A share-level mask → Full / Change / Read (the three boxes of "Share Permissions").
function Get-ShareAccessLevel {
    [CmdletBinding()]
    param([int64]$Mask)
    $m = Expand-FsGenericMask $Mask
    if (Test-FsAllBits $m $script:FsFullControl) { return 'Full' }
    if (Test-FsAllBits $m $script:FsModify) { return 'Change' }
    if ($m -band $script:FsRight.ListData) { return 'Read' }
    return 'Special'
}

# How far an ACE reaches from the folder it sits on.
function Get-FsPropagationScope {
    [CmdletBinding()]
    param([int]$Flags)
    if ($Flags -band $script:FsAceFlag.InheritOnly) { return 'descendants' }
    if (-not ($Flags -band ($script:FsAceFlag.ObjectInherit -bor $script:FsAceFlag.ContainerInherit))) { return 'self' }
    return 'selfAndDescendants'
}

function Test-FsDaclProtected {
    [CmdletBinding()]
    param([int]$Control)
    return [bool]($Control -band $script:FsDaclProtected)
}

# Canonical, case-insensitive UNC path: \\host\share\a\b. The node id hashes this.
function Get-FsUncPath {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$HostName, [string]$Share, [string]$RelativePath)
    $p = "\\$HostName"
    if ($Share) { $p += "\$Share" }
    if ($RelativePath) { $p += '\' + (($RelativePath -replace '/', '\').Trim('\')) }
    return $p
}

function Get-FsNodeId {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$UncPath)
    $safe = $UncPath.ToLowerInvariant() -replace '%', '%25'
    return Get-CapabilityId -TargetNodeId $safe -CapabilityId 'fileshare-node'
}

function New-FsNodeRecord {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$UncPath, [Parameter(Mandatory)][string]$ResourceType, [string]$DisplayName, [hashtable]$Extended = @{})
    $ext = @{ uncPath = $UncPath }
    foreach ($k in $Extended.Keys) { if ($null -ne $Extended[$k] -and '' -ne $Extended[$k]) { $ext[$k] = $Extended[$k] } }
    return @{
        id = (Get-FsNodeId -UncPath $UncPath); displayName = if ($DisplayName) { $DisplayName } else { $UncPath }
        resourceType = $ResourceType; externalId = $UncPath; enabled = $true; extendedAttributes = $ext
    }
}

function New-FsContainsEdge {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$ParentId, [Parameter(Mandatory)][string]$ChildId, [bool]$Propagates = $true)
    return @{ parentResourceId = $ParentId; childResourceId = $ChildId; relationshipType = 'Contains'; extendedAttributes = @{ propagates = $Propagates } }
}

# What holding a level allows, in the activity types of the usage model (the
# enabledActivities of the permission). 'Special' is absent: a mask that matches no
# level says too little to claim anything. ChangePermissions is named for the one
# thing it is known to allow.
$script:FsLevelActivities = @{
    'ntfs|FullControl'       = @('Read', 'Write', 'Delete', 'Execute', 'Administer')
    'ntfs|ChangePermissions' = @('Administer')
    'ntfs|Modify'            = @('Read', 'Write', 'Delete', 'Execute')
    'ntfs|ReadWrite'         = @('Read', 'Write')
    'ntfs|Write'             = @('Write')
    'ntfs|ReadAndExecute'    = @('Read', 'Execute')
    'ntfs|Read'              = @('Read')
    'ntfs|Traverse'          = @()
    'share|Full'             = @('Read', 'Write', 'Delete', 'Execute', 'Administer')
    'share|Change'           = @('Read', 'Write', 'Delete', 'Execute')
    'share|Read'             = @('Read', 'Execute')
}

# The activities a permission allows: nothing for a deny (holding it allows no
# activity), $null when the level does not say.
function Get-FsEnabledActivities {
    [CmdletBinding()]
    param([string]$Layer, [string]$Level, [string]$Effect)
    if ($Effect -eq 'deny') { return , @() }
    $known = $script:FsLevelActivities["$Layer|$Level"]
    if ($null -eq $known) { return $null }
    return , @($known)
}

# The capability for one (layer, level, effect): "share-Read", "ntfs-Modify",
# "ntfs-deny-Modify". Pipe-free by construction.
function Get-FsCapabilityKey {
    [CmdletBinding()]
    param([ValidateSet('share', 'ntfs')][string]$Layer, [string]$Level, [ValidateSet('allow', 'deny')][string]$Effect)
    if ($Effect -eq 'deny') { return "$Layer-deny-$Level" }
    return "$Layer-$Level"
}

function Get-FsCapabilityName {
    [CmdletBinding()]
    param([string]$Layer, [string]$Level, [string]$Effect)
    $label = if ($Layer -eq 'share') { "Share $Level" } else { $Level -creplace '([a-z])([A-Z])', '$1 $2' }
    if ($Effect -eq 'deny') { return "Deny $label" }
    return $label
}

function New-FsCapabilityRecord {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$NodeId, [Parameter(Mandatory)][string]$NodePath, [string]$Layer, [string]$Level, [string]$Effect)
    $key = Get-FsCapabilityKey -Layer $Layer -Level $Level -Effect $Effect
    $name = Get-FsCapabilityName -Layer $Layer -Level $Level -Effect $Effect
    $record = @{
        id = (Get-CapabilityId -TargetNodeId $NodeId -CapabilityId $key)
        displayName = "$name @ $NodePath"
        resourceType = if ($Layer -eq 'share') { 'SharePermission' } else { 'NtfsPermission' }
        enabled = $true
        extendedAttributes = @{ capabilityId = $key; capabilityName = $name; targetNodeId = $NodeId; level = $Level; effect = $Effect; layer = $Layer }
    }
    $allows = Get-FsEnabledActivities -Layer $Layer -Level $Level -Effect $Effect
    # Sent on every permission, also when unknown ($null), so a level that stops saying it is cleared.
    $record['enabledActivities'] = if ($null -eq $allows) { $null } else { , @($allows) }
    return $record
}

# One explicit ACE → @{ capability; grant } or $null when it carries no access we
# model (an ignored trustee, an inherited ACE below the share root, a trustee the
# caller could not resolve). $Trustee = @{ id; principalType } from the SID map.
function ConvertTo-FsAceGrant {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]$Ace, [Parameter(Mandatory)][string]$NodeId, [Parameter(Mandatory)][string]$NodePath,
        [ValidateSet('share', 'ntfs')][string]$Layer, [hashtable]$TrusteeBySid = @{}, [bool]$KeepInherited = $false
    )
    if ($script:FsIgnoredSids -contains $Ace.sid) { return $null }
    $flags = if ($null -ne $Ace.flags) { [int]$Ace.flags } else { 0 }
    $inherited = [bool]($flags -band $script:FsAceFlag.Inherited)
    if ($inherited -and -not $KeepInherited) { return $null }
    $trustee = $TrusteeBySid[$Ace.sid.ToUpperInvariant()]
    if (-not $trustee) { return $null }
    $effect = if ($Ace.type -eq 'denied') { 'deny' } else { 'allow' }
    $level = if ($Layer -eq 'share') { Get-ShareAccessLevel $Ace.mask } else { Get-NtfsAccessLevel $Ace.mask }
    $cap = New-FsCapabilityRecord -NodeId $NodeId -NodePath $NodePath -Layer $Layer -Level $Level -Effect $effect
    $scope = if ($Layer -eq 'share') { 'selfAndDescendants' } else { Get-FsPropagationScope $flags }
    $ext = @{ accessMask = ('0x{0:x8}' -f [int64]$Ace.mask); sid = $Ace.sid }
    if ($inherited) { $ext['inheritedFromAbove'] = $true }
    return @{
        capability = $cap
        grant = @{
            resourceId = $cap.id; resourceType = $cap.resourceType; principalId = $trustee.id; principalType = $trustee.principalType
            assignmentType = 'Direct'; effect = $effect; propagationScope = $scope; extendedAttributes = $ext
        }
    }
}

# Rank used when one trustee holds the same capability twice on one node through
# ACEs that reach differently: keep the widest reach.
function Get-FsScopeRank {
    [CmdletBinding()]
    param([string]$Scope)
    switch ($Scope) { 'selfAndDescendants' { return 3 } 'descendants' { return 2 } default { return 1 } }
}

# Add a converted ACE to the run's accumulators, one capability per id and one
# grant per (capability, trustee).
function Add-FsGrant {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Capabilities, [Parameter(Mandatory)][hashtable]$Grants, $Converted)
    if (-not $Converted) { return }
    $cap = $Converted.capability
    $g = $Converted.grant
    if (-not $Capabilities.ContainsKey($cap.id)) { $Capabilities[$cap.id] = $cap }
    $key = "$($g.resourceId)|$($g.principalId)"
    $existing = $Grants[$key]
    if (-not $existing -or (Get-FsScopeRank $g.propagationScope) -gt (Get-FsScopeRank $existing.propagationScope)) { $Grants[$key] = $g }
}

# Stand-ins for trustees no directory holds. A well-known SID becomes a Group
# resource of this file server ("Everyone", "BUILTIN\Users"); an unresolvable
# domain SID — an account deleted while its ACE stayed behind — a User principal
# flagged orphanedSid. Ids are derived from the server and the SID, so they are
# stable across runs.
function New-FsTrusteeStub {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Sid, [Parameter(Mandatory)][string]$HostName)
    $id = Get-CapabilityId -TargetNodeId ("\\$HostName".ToLowerInvariant()) -CapabilityId "sid-$($Sid.ToUpperInvariant())"
    $name = $script:FsWellKnownSids[$Sid]
    if ($name) {
        # A group holds the grant: its holder type is its own resource type.
        $record = @{ id = $id; displayName = $name; resourceType = 'Group'; enabled = $true
                     extendedAttributes = @{ objectSid = $Sid; wellKnownSid = $true; fileServer = $HostName } }
        return @{ kind = 'resource'; principalType = $record.resourceType; record = $record }
    }
    return @{ kind = 'principal'; principalType = 'User'
              record = @{ id = $id; displayName = "Unresolved account ($Sid)"; principalType = 'User'
                          extendedAttributes = @{ objectSid = $Sid; orphanedSid = $true; fileServer = $HostName } } }
}

# The directory's answer (SID → { id; kind; type }) plus stubs for the rest →
# the trustee map the grants use, and the stub records to write.
function Resolve-FsTrustees {
    [CmdletBinding()]
    param([string[]]$Sids = @(), [hashtable]$DirectoryMatches = @{}, [Parameter(Mandatory)][string]$HostName)
    $bySid = @{}
    $stubGroups = [System.Collections.Generic.List[object]]::new()
    $stubPrincipals = [System.Collections.Generic.List[object]]::new()
    foreach ($sid in ($Sids | ForEach-Object { $_.ToUpperInvariant() } | Select-Object -Unique)) {
        if ($script:FsIgnoredSids -contains $sid) { continue }
        $m = $DirectoryMatches[$sid]
        if ($m) {
            $ptype = [string]$m.type   # the directory says: Group, User, MachineAccount, ...
            $bySid[$sid] = @{ id = [string]$m.id; principalType = $ptype }
            continue
        }
        $stub = New-FsTrusteeStub -Sid $sid -HostName $HostName
        $bySid[$sid] = @{ id = $stub.record.id; principalType = $stub.principalType }
        if ($stub.kind -eq 'resource') { $stubGroups.Add($stub.record) } else { $stubPrincipals.Add($stub.record) }
    }
    return @{ bySid = $bySid; groups = $stubGroups.ToArray(); principals = $stubPrincipals.ToArray() }
}
