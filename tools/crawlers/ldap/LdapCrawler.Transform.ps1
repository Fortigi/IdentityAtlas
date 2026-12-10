<#
.SYNOPSIS
    Pure record-shapers for the LDAP (Active Directory) crawler.

.DESCRIPTION
    Every function here takes its input as explicit parameters and does no I/O, so
    the whole file unit-tests against in-memory fixtures (test/unit/LdapCrawlerTransform.Tests.ps1).

    An LDAP entry reaches this file as an ATTRIBUTE BAG: a hashtable keyed on the
    lower-case attribute name, each value an array. Text attributes hold strings;
    the binary ones (objectGUID, objectSid, mS-DS-ConsistencyGuid) hold byte[].
    LdapCrawler.Functions.ps1 builds the bag from a SearchResultEntry; the tests
    and the integration replay build it by hand.

    Mapping onto the universal data model:
      user / inetOrgPerson         → Principals, principalType User
      computer                     → Principals, principalType MachineAccount
      (group) managed svc account  → Principals, principalType ManagedIdentity
      group                        → Resources, resourceType Group
      memberOf + primaryGroupID    → ResourceAssignments (Direct)
      group in group               → ResourceRelationships (Contains) + per-member
                                     Indirect assignments on every outer group
      managedBy on a group         → GroupOwnership resource + HasOwnership + Direct
      manager                      → Principals.managerId

    Ids are the objects' own objectGUID, so a re-run, a rename or a move to another
    OU resolves to the same row.
#>

. (Join-Path $PSScriptRoot '..' 'shared' 'Get-NestedGroupUserSet.ps1')
. (Join-Path $PSScriptRoot '..' 'shared' 'Get-CapabilityId.ps1')

#region Attribute access

# First value of an attribute, or $null when the entry does not carry it.
function Get-LdapValue {
    [CmdletBinding()]
    param($Entry, [Parameter(Mandatory)][string]$Name)
    if (-not $Entry) { return $null }
    $key = $Name.ToLowerInvariant()
    if (-not $Entry.ContainsKey($key)) { return $null }
    $values = @($Entry[$key])
    if ($values.Count -eq 0) { return $null }
    # Leading comma: a byte[] (objectGUID) would otherwise be unrolled into its bytes.
    return ,$values[0]
}

# Every value of an attribute, always as an array (empty when absent).
function Get-LdapValues {
    [CmdletBinding()]
    param($Entry, [Parameter(Mandatory)][string]$Name)
    if (-not $Entry) { return ,@() }
    $key = $Name.ToLowerInvariant()
    if (-not $Entry.ContainsKey($key)) { return ,@() }
    return ,@($Entry[$key] | Where-Object { $null -ne $_ -and $_ -ne '' })
}

# A non-blank string, or $null — so a blank attribute is not stored as ''.
function Get-LdapString {
    [CmdletBinding()]
    param($Entry, [Parameter(Mandatory)][string]$Name)
    $v = Get-LdapValue -Entry $Entry -Name $Name
    if ($null -eq $v) { return $null }
    $s = [string]$v
    if ($s.Trim() -eq '') { return $null }
    return $s
}

#endregion Attribute access

#region Value conversion

# objectGUID bytes → the GUID string Windows shows. AD stores the first three
# fields little-endian, which [guid]::new(byte[]) already accounts for.
function ConvertFrom-LdapGuidBytes {
    [CmdletBinding()]
    param($Bytes)
    if ($Bytes -isnot [byte[]] -or $Bytes.Length -ne 16) { return $null }
    return ([guid]::new($Bytes)).ToString()
}

# The base64 source anchor Entra Connect / Cloud Sync stamps as
# onPremisesImmutableId: mS-DS-ConsistencyGuid when set, else objectGUID.
function ConvertTo-LdapSourceAnchor {
    [CmdletBinding()]
    param($ConsistencyGuid, $ObjectGuid)
    if ($ConsistencyGuid -is [byte[]] -and $ConsistencyGuid.Length -eq 16) { return [Convert]::ToBase64String($ConsistencyGuid) }
    if ($ObjectGuid -is [byte[]] -and $ObjectGuid.Length -eq 16) { return [Convert]::ToBase64String($ObjectGuid) }
    return $null
}

# objectSid bytes → S-1-5-21-…  Parsed by hand (revision, 48-bit big-endian
# authority, little-endian 32-bit sub-authorities) so it works the same on Linux,
# where System.Security.Principal.SecurityIdentifier is not dependable.
function ConvertFrom-LdapSidBytes {
    [CmdletBinding()]
    param($Bytes)
    if ($Bytes -isnot [byte[]] -or $Bytes.Length -lt 8) { return $null }
    $count = [int]$Bytes[1]
    if ($Bytes.Length -ne 8 + 4 * $count) { return $null }
    [uint64]$authority = 0
    for ($i = 2; $i -le 7; $i++) { $authority = ($authority -shl 8) -bor $Bytes[$i] }
    $parts = [System.Collections.Generic.List[string]]::new()
    $parts.Add("S-$($Bytes[0])-$authority")
    for ($i = 0; $i -lt $count; $i++) {
        $parts.Add([string][BitConverter]::ToUInt32($Bytes, 8 + 4 * $i))
    }

    return ($parts -join '-')
}

# The relative id (last sub-authority) of a SID string, or $null.
function Get-LdapSidRid {
    [CmdletBinding()]
    param([string]$Sid)
    if (-not $Sid -or $Sid -notmatch '^S-\d+-\d+(-\d+)+$') { return $null }
    return [int64]($Sid.Split('-')[-1])
}

# A Windows FILETIME (100-ns ticks since 1601, as AD stores pwdLastSet,
# lastLogonTimestamp and accountExpires) → ISO-8601 UTC. 0 and the int64 maximum
# both mean "never" and return $null.
function ConvertFrom-LdapFileTime {
    [CmdletBinding()]
    param($Value)
    if ($null -eq $Value) { return $null }
    [int64]$ticks = 0
    if (-not [int64]::TryParse([string]$Value, [ref]$ticks)) { return $null }
    if ($ticks -le 0 -or $ticks -eq [int64]::MaxValue) { return $null }
    try { return [DateTime]::FromFileTimeUtc($ticks).ToString('o') }
    catch { return $null }
}

# A GeneralizedTime (20261209101010.0Z, as whenCreated / whenChanged) → ISO-8601 UTC.
function ConvertFrom-LdapGeneralizedTime {
    [CmdletBinding()]
    param([string]$Value)
    if (-not $Value -or $Value -notmatch '^(\d{14})') { return $null }
    $dt = [DateTime]::ParseExact($Matches[1], 'yyyyMMddHHmmss', [Globalization.CultureInfo]::InvariantCulture,
        [Globalization.DateTimeStyles]::AssumeUniversal -bor [Globalization.DateTimeStyles]::AdjustToUniversal)
    return $dt.ToString('o')
}

# userAccountControl → the flags that matter for access review.
function Get-LdapUacFlags {
    [CmdletBinding()]
    param($Value)
    [int64]$uac = 0
    [void][int64]::TryParse([string]$Value, [ref]$uac)
    return @{
        disabled              = [bool]($uac -band 0x2)
        passwordNotRequired   = [bool]($uac -band 0x20)
        passwordNeverExpires  = [bool]($uac -band 0x10000)
        smartcardRequired     = [bool]($uac -band 0x40000)
        trustedForDelegation  = [bool]($uac -band 0x80000)
        notDelegated          = [bool]($uac -band 0x100000)
        doesNotRequirePreAuth = [bool]($uac -band 0x400000)
        domainController      = [bool]($uac -band 0x2000)
    }
}

# groupType → scope, security/distribution and the built-in (system) bit.
function Get-LdapGroupInfo {
    [CmdletBinding()]
    param($Value)
    [int64]$gt = 0
    [void][int64]::TryParse([string]$Value, [ref]$gt)
    $scope = if ($gt -band 0x4) { 'DomainLocal' } elseif ($gt -band 0x8) { 'Universal' } elseif ($gt -band 0x2) { 'Global' } else { 'Unknown' }
    return @{
        groupScope      = $scope
        securityEnabled = [bool]($gt -band 0x80000000)
        builtIn         = [bool]($gt -band 0x1)
    }
}

# objectClass values → principalType. A managed service account is a computer
# subclass, so it is tested first.
function Get-LdapPrincipalType {
    [CmdletBinding()]
    param($ObjectClass)
    $classes = @($ObjectClass | ForEach-Object { ([string]$_).ToLowerInvariant() })
    if ($classes -contains 'msds-groupmanagedserviceaccount' -or $classes -contains 'msds-managedserviceaccount') { return 'ManagedIdentity' }
    if ($classes -contains 'computer') { return 'MachineAccount' }
    return 'User'
}

# Distinguished names compare case-insensitively; one normal form for map keys.
function Get-LdapDnKey {
    [CmdletBinding()]
    param([string]$Dn)
    if (-not $Dn) { return $null }
    return $Dn.Trim().ToLowerInvariant()
}

#endregion Value conversion

#region Records

# The first of the values that is set (not null, not empty), or $null.
function Select-LdapFirstSet {
    [CmdletBinding()]
    param([object[]]$Values = @())
    foreach ($v in $Values) { if ($v) { return $v } }
    return $null
}

# Whether an accountExpires timestamp (ISO string, or $null for "never") lies
# before -Now.
function Test-LdapAccountExpired {
    [CmdletBinding()]
    param([string]$Expires, [DateTime]$Now = [DateTime]::UtcNow)
    if (-not $Expires) { return $false }
    return [DateTime]::Parse($Expires).ToUniversalTime() -lt $Now.ToUniversalTime()
}

# The attributes the entry actually says: no nulls, no empty lists, and no false
# flags except the ones in -KeepFalse (a user does not carry computer keys and
# an empty SPN list is not stored as []).
function Remove-LdapEmptyAttribute {
    [CmdletBinding()]
    param([System.Collections.IDictionary]$Attributes, [string[]]$KeepFalse = @())
    $clean = @{}
    foreach ($k in $Attributes.Keys) {
        $v = $Attributes[$k]
        if ($null -eq $v) { continue }
        if ($v -is [array] -and $v.Count -eq 0) { continue }
        if ($v -is [bool] -and -not $v -and $k -notin $KeepFalse) { continue }
        $clean[$k] = $v
    }
    return $clean
}

# The objectGUID of the entry's manager, from its manager DN — $null when the
# manager is not in the read, or is the entry itself.
function Resolve-LdapManagerId {
    [CmdletBinding()]
    param($Entry, [hashtable]$GuidByDn = @{}, [string]$Id)
    $managerKey = Get-LdapDnKey (Get-LdapString -Entry $Entry -Name 'manager')
    if (-not $managerKey -or -not $GuidByDn.ContainsKey($managerKey)) { return $null }
    $managerId = $GuidByDn[$managerKey]
    if ($managerId -eq $Id) { return $null }
    return $managerId
}

# One user / computer / managed-service-account entry → a Principals record, or
# $null when it has no usable objectGUID. -GuidByDn resolves the manager DN.
# -Now decides whether accountExpires is already in the past.
function ConvertTo-LdapPrincipalRecord {
    [CmdletBinding()]
    param($Entry, [hashtable]$GuidByDn = @{}, [DateTime]$Now = [DateTime]::UtcNow)
    $objectGuidBytes = Get-LdapValue -Entry $Entry -Name 'objectGUID'
    $id = ConvertFrom-LdapGuidBytes $objectGuidBytes
    if (-not $id) { return $null }

    $principalType = Get-LdapPrincipalType (Get-LdapValues -Entry $Entry -Name 'objectClass')
    $sam  = Get-LdapString -Entry $Entry -Name 'sAMAccountName'
    $upn  = Get-LdapString -Entry $Entry -Name 'userPrincipalName'
    $name = Select-LdapFirstSet @((Get-LdapString -Entry $Entry -Name 'displayName'), (Get-LdapString -Entry $Entry -Name 'cn'), $sam, $id)

    $uac = Get-LdapUacFlags (Get-LdapValue -Entry $Entry -Name 'userAccountControl')
    $expires = ConvertFrom-LdapFileTime (Get-LdapValue -Entry $Entry -Name 'accountExpires')
    $expired = Test-LdapAccountExpired -Expires $expires -Now $Now
    $email = Select-LdapFirstSet @((Get-LdapString -Entry $Entry -Name 'mail'), $upn)

    $ext = [ordered]@{
        distinguishedName   = Get-LdapString -Entry $Entry -Name 'distinguishedName'
        sAMAccountName      = $sam
        userPrincipalName   = $upn
        objectSid           = ConvertFrom-LdapSidBytes (Get-LdapValue -Entry $Entry -Name 'objectSid')
        sourceAnchor        = ConvertTo-LdapSourceAnchor -ConsistencyGuid (Get-LdapValue -Entry $Entry -Name 'mS-DS-ConsistencyGuid') -ObjectGuid $objectGuidBytes
        employeeType        = Get-LdapString -Entry $Entry -Name 'employeeType'
        description         = Get-LdapString -Entry $Entry -Name 'description'
        accountExpires      = $expires
        accountExpired      = $expired
        pwdLastSet          = ConvertFrom-LdapFileTime (Get-LdapValue -Entry $Entry -Name 'pwdLastSet')
        lastLogonTimestamp  = ConvertFrom-LdapFileTime (Get-LdapValue -Entry $Entry -Name 'lastLogonTimestamp')
        whenChanged         = ConvertFrom-LdapGeneralizedTime (Get-LdapString -Entry $Entry -Name 'whenChanged')
        passwordNeverExpires  = $uac.passwordNeverExpires
        passwordNotRequired   = $uac.passwordNotRequired
        smartcardRequired     = $uac.smartcardRequired
        trustedForDelegation  = $uac.trustedForDelegation
        doesNotRequirePreAuth = $uac.doesNotRequirePreAuth
        adminCount          = [bool]((Get-LdapString -Entry $Entry -Name 'adminCount') -eq '1')
        servicePrincipalNames = Get-LdapValues -Entry $Entry -Name 'servicePrincipalName'
        dnsHostName         = Get-LdapString -Entry $Entry -Name 'dNSHostName'
        operatingSystem     = Get-LdapString -Entry $Entry -Name 'operatingSystem'
        domainController    = $uac.domainController
    }
    $clean = Remove-LdapEmptyAttribute -Attributes $ext -KeepFalse 'accountExpired'

    $rec = @{
        id                 = $id
        displayName        = $name
        principalType      = $principalType
        accountEnabled     = -not $uac.disabled
        extendedAttributes = $clean
    }
    $fields = @{
        email       = $email
        givenName   = Get-LdapString -Entry $Entry -Name 'givenName'
        surname     = Get-LdapString -Entry $Entry -Name 'sn'
        department  = Get-LdapString -Entry $Entry -Name 'department'
        jobTitle    = Get-LdapString -Entry $Entry -Name 'title'
        companyName = Get-LdapString -Entry $Entry -Name 'company'
        employeeId  = Get-LdapString -Entry $Entry -Name 'employeeID'
        createdDateTime = ConvertFrom-LdapGeneralizedTime (Get-LdapString -Entry $Entry -Name 'whenCreated')
    }
    foreach ($k in $fields.Keys) { if ($null -ne $fields[$k]) { $rec[$k] = $fields[$k] } }

    $managerId = Resolve-LdapManagerId -Entry $Entry -GuidByDn $GuidByDn -Id $id
    if ($managerId) { $rec['managerId'] = $managerId }

    return $rec
}

# One group entry → a Resources record (resourceType Group), or $null.
function ConvertTo-LdapGroupRecord {
    [CmdletBinding()]
    param($Entry)
    $id = ConvertFrom-LdapGuidBytes (Get-LdapValue -Entry $Entry -Name 'objectGUID')
    if (-not $id) { return $null }
    $sam  = Get-LdapString -Entry $Entry -Name 'sAMAccountName'
    $name = Select-LdapFirstSet @((Get-LdapString -Entry $Entry -Name 'cn'), $sam, $id)
    $info = Get-LdapGroupInfo (Get-LdapValue -Entry $Entry -Name 'groupType')

    $ext = @{
        groupScope      = $info.groupScope
        securityEnabled = $info.securityEnabled
    }
    $optional = @{
        distinguishedName = Get-LdapString -Entry $Entry -Name 'distinguishedName'
        sAMAccountName    = $sam
        objectSid         = ConvertFrom-LdapSidBytes (Get-LdapValue -Entry $Entry -Name 'objectSid')
        managedBy         = Get-LdapString -Entry $Entry -Name 'managedBy'
    }
    foreach ($k in $optional.Keys) { if ($null -ne $optional[$k]) { $ext[$k] = $optional[$k] } }
    if ($info.builtIn) { $ext['builtIn'] = $true }
    if ((Get-LdapString -Entry $Entry -Name 'adminCount') -eq '1') { $ext['adminCount'] = $true }
    if ((Get-LdapString -Entry $Entry -Name 'isCriticalSystemObject') -eq 'TRUE') { $ext['criticalSystemObject'] = $true }

    $rec = @{
        id                 = $id
        displayName        = $name
        resourceType       = 'Group'
        extendedAttributes = $ext
    }
    $description = Get-LdapString -Entry $Entry -Name 'description'
    if ($description) { $rec['description'] = $description }
    $mail = Get-LdapString -Entry $Entry -Name 'mail'
    if ($mail) { $rec['mail'] = $mail }
    $created = ConvertFrom-LdapGeneralizedTime (Get-LdapString -Entry $Entry -Name 'whenCreated')
    if ($created) { $rec['createdDateTime'] = $created }
    return $rec
}

#endregion Records

#region Membership

# Who is in which group, from the MEMBER side: every object's memberOf DNs plus
# its primaryGroupID (the primary group, usually Domain Users / Domain Computers,
# is never listed in memberOf). Reading memberOf instead of each group's member
# attribute avoids AD's ranged retrieval for groups with more than 1,500 members.
#
# -Members: list of @{ id; kind ('principal'|'group'); principalType; memberOf; primaryGroupId }
# -GroupIdByDn: group DN key → group id.  -GroupIdByRid: RID → group id.
# RETURNS @{ assignments; relationships; edges; unresolved }.
# The read groups one member is in: its memberOf DNs that resolve, plus its
# primary group. RETURNS @{ ids (HashSet); unresolved (memberOf DNs outside the read) }.
function Get-LdapMemberGroupId {
    [CmdletBinding()]
    param($Member, [hashtable]$GroupIdByDn = @{}, [hashtable]$GroupIdByRid = @{})
    $ids = [System.Collections.Generic.HashSet[string]]::new()
    $unresolved = 0
    foreach ($key in @($Member.memberOf | ForEach-Object { Get-LdapDnKey ([string]$_) } | Where-Object { $_ })) {
        if ($GroupIdByDn.ContainsKey($key)) { [void]$ids.Add($GroupIdByDn[$key]) } else { $unresolved++ }
    }
    $rid = Get-LdapPrimaryGroupRid $Member.primaryGroupId
    if ($null -ne $rid -and $GroupIdByRid.ContainsKey($rid)) { [void]$ids.Add($GroupIdByRid[$rid]) }
    return @{ ids = $ids; unresolved = $unresolved }
}

# primaryGroupID as an int64 RID, or $null when the entry has none.
function Get-LdapPrimaryGroupRid {
    [CmdletBinding()]
    param($Value)
    if ($null -eq $Value -or "$Value" -eq '') { return $null }
    return [int64]$Value
}

# One member in one group, into the lists of -Out: a nested group becomes a
# Contains relationship, anything else a Direct assignment; both become an edge.
function Add-LdapMembershipRow {
    [CmdletBinding()]
    param($Member, [string]$GroupId, [hashtable]$Out)
    if ($Member.kind -eq 'group') {
        [void]$Out.relationships.Add(@{ parentResourceId = $GroupId; childResourceId = $Member.id; relationshipType = 'Contains' })
        [void]$Out.edges.Add(@{ groupId = $GroupId; memberId = $Member.id; memberKind = 'group' })
        return
    }
    [void]$Out.assignments.Add(@{
        resourceId     = $GroupId
        principalId    = $Member.id
        assignmentType = 'Direct'
        resourceType   = 'Group'
        principalType  = $Member.principalType
    })
    [void]$Out.edges.Add(@{ groupId = $GroupId; memberId = $Member.id; memberKind = 'principal' })
}

function ConvertTo-LdapMembership {
    [CmdletBinding()]
    param($Members, [hashtable]$GroupIdByDn = @{}, [hashtable]$GroupIdByRid = @{})
    $out = @{
        assignments   = [System.Collections.Generic.List[object]]::new()
        relationships = [System.Collections.Generic.List[object]]::new()
        edges         = [System.Collections.Generic.List[object]]::new()
    }
    $unresolved = 0
    foreach ($m in @($Members | Where-Object { $_ -and $_.id })) {
        $groups = Get-LdapMemberGroupId -Member $m -GroupIdByDn $GroupIdByDn -GroupIdByRid $GroupIdByRid
        $unresolved += $groups.unresolved
        foreach ($gid in @($groups.ids | Where-Object { $_ -ne $m.id })) {
            Add-LdapMembershipRow -Member $m -GroupId $gid -Out $out
        }
    }
    return @{ assignments = @($out.assignments); relationships = @($out.relationships); edges = @($out.edges); unresolved = $unresolved }
}

# Expand group-in-group nesting into Indirect assignments on every outer group:
# the matrix reads a declared-only view and never walks nesting itself. Cycle-safe
# (circular nesting is real in AD). A principal that is also a direct member of
# the outer group keeps only its Direct row.
function ConvertTo-LdapNestedGroupIndirectAssignments {
    [CmdletBinding()]
    param([Parameter(Mandatory)][AllowEmptyCollection()] $Edges, [hashtable]$PrincipalTypeById = @{})
    $index = Split-LdapMembershipEdge -Edges $Edges
    $out = [System.Collections.Generic.List[object]]::new()
    foreach ($rootId in $index.childGroups.Keys) {
        $transitive = Get-NestedGroupUserSet -SeedGroups $index.childGroups[$rootId] -ChildGroups $index.childGroups -DirectUsers $index.directUsers
        $rootDirect = $index.directUsers[$rootId]
        foreach ($p in @($transitive | Where-Object { -not ($rootDirect -and $rootDirect.Contains($_)) })) {
            [void]$out.Add((New-LdapIndirectAssignment -GroupId $rootId -PrincipalId $p -PrincipalTypeById $PrincipalTypeById))
        }
    }
    return ,@($out)
}

# Membership edges indexed by group: @{ childGroups = group → nested group ids
# (List); directUsers = group → direct principal ids (HashSet) }.
function Split-LdapMembershipEdge {
    [CmdletBinding()]
    param([AllowEmptyCollection()] $Edges)
    $childGroups = @{}
    $directUsers = @{}
    foreach ($e in @($Edges | Where-Object { $_ })) {
        $gid = [string]$e.groupId
        if ($e.memberKind -eq 'group') {
            if (-not $childGroups.ContainsKey($gid)) { $childGroups[$gid] = [System.Collections.Generic.List[string]]::new() }
            $childGroups[$gid].Add([string]$e.memberId)
            continue
        }
        if (-not $directUsers.ContainsKey($gid)) { $directUsers[$gid] = [System.Collections.Generic.HashSet[string]]::new() }
        [void]$directUsers[$gid].Add([string]$e.memberId)
    }
    return @{ childGroups = $childGroups; directUsers = $directUsers }
}

# One Indirect group assignment; the principal type defaults to User.
function New-LdapIndirectAssignment {
    [CmdletBinding()]
    param([string]$GroupId, [string]$PrincipalId, [hashtable]$PrincipalTypeById = @{})
    $principalType = if ($PrincipalTypeById.ContainsKey($PrincipalId)) { $PrincipalTypeById[$PrincipalId] } else { 'User' }
    return @{
        resourceId     = $GroupId
        principalId    = $PrincipalId
        assignmentType = 'Indirect'
        resourceType   = 'Group'
        principalType  = $principalType
    }
}

# Group owners (managedBy) → one GroupOwnership resource per owned group, named
# after the group and linked to it by HasOwnership, with a Direct assignment for
# the owner — the same shape the Entra ID crawler writes. AD lets a group own a
# group; an assignment needs a principal, so those owners are counted, not written.
# -Groups: list of @{ id; name; managedBy }.  -PrincipalIdByDn: principal DN key → id.
function ConvertTo-LdapGroupOwnership {
    [CmdletBinding()]
    param($Groups, [hashtable]$PrincipalIdByDn = @{})
    $resources     = [System.Collections.Generic.List[object]]::new()
    $relationships = [System.Collections.Generic.List[object]]::new()
    $assignments   = [System.Collections.Generic.List[object]]::new()
    $skipped       = 0
    foreach ($g in @($Groups)) {
        $key = Get-LdapDnKey ([string]$g.managedBy)
        if (-not $g.id -or -not $key) { continue }
        if (-not $PrincipalIdByDn.ContainsKey($key)) { $skipped++; continue }
        $ownId = Get-CapabilityId -TargetNodeId $g.id -CapabilityId 'ldap-group-ownership'
        [void]$resources.Add(@{
            id                 = $ownId
            displayName        = [string]$g.name
            resourceType       = 'GroupOwnership'
            extendedAttributes = @{ ownedResourceId = $g.id }
        })
        [void]$relationships.Add(@{ parentResourceId = $g.id; childResourceId = $ownId; relationshipType = 'HasOwnership' })
        [void]$assignments.Add(@{
            resourceId     = $ownId
            principalId    = $PrincipalIdByDn[$key]
            assignmentType = 'Direct'
            resourceType   = 'GroupOwnership'
        })
    }
    return @{ resources = @($resources); relationships = @($relationships); assignments = @($assignments); skipped = $skipped }
}

#endregion Membership
