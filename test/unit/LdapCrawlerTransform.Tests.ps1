#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for the pure record-shapers in
    tools/crawlers/ldap/LdapCrawler.Transform.ps1.

.DESCRIPTION
    Every function under test is pure, so these run against hand-built attribute
    bags with zero mocks. Fixtures are chosen to DISCRIMINATE: a manager DN in a
    different letter case than the manager's own DN, an account that is its own
    manager, a primary group that is also listed in memberOf, a nesting cycle, an
    account that is both a direct and a nested member, a group that owns a group.

.USAGE
    Invoke-Pester -Path test/unit/LdapCrawlerTransform.Tests.ps1 -Output Detailed
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'ldap' 'LdapCrawler.Transform.ps1')
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'ldap' 'Test-LdapFixtures.ps1')

            $script:guidA = [guid]'11111111-2222-3333-4444-555555555555'
    $script:guidB = [guid]'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
}

Describe 'Get-LdapValue / Get-LdapValues / Get-LdapString' {
    It 'returns the first value, matching the attribute name case-insensitively' {
        $bag = New-Bag @{ title = @('Engineer', 'Second') }
        Get-LdapValue -Entry $bag -Name 'Title' | Should -Be 'Engineer'
    }

    It 'returns a binary value as one byte[] instead of unrolling it into bytes' {
        $bag = @{ objectguid = @(, $script:guidA.ToByteArray()) }
        $v = Get-LdapValue -Entry $bag -Name 'objectGUID'
        Should -ActualValue $v -BeOfType [byte[]]
        $v.Length | Should -Be 16
    }

    It 'returns $null for a missing attribute, an empty value list and a null entry' {
        Get-LdapValue -Entry @{} -Name 'cn' | Should -BeNullOrEmpty
        Get-LdapValue -Entry @{ cn = @() } -Name 'cn' | Should -BeNullOrEmpty
        Get-LdapValue -Entry $null -Name 'cn' | Should -BeNullOrEmpty
    }

    It 'Get-LdapValues drops blanks and always yields an array' {
        $vals = Get-LdapValues -Entry (New-Bag @{ memberOf = @('CN=A', '', 'CN=B') }) -Name 'memberOf'
        $vals.Count | Should -Be 2
        $vals[1] | Should -Be 'CN=B'
        (Get-LdapValues -Entry @{} -Name 'memberOf').Count | Should -Be 0
        (Get-LdapValues -Entry $null -Name 'memberOf').Count | Should -Be 0
    }

    It 'Get-LdapString turns a whitespace-only value into $null' {
        Get-LdapString -Entry (New-Bag @{ mail = '   ' }) -Name 'mail' | Should -BeNullOrEmpty
        Get-LdapString -Entry (New-Bag @{ mail = 'a@b' }) -Name 'mail' | Should -Be 'a@b'
    }
}

Describe 'Binary and time conversion' {
    It 'ConvertFrom-LdapGuidBytes round-trips the GUID Windows shows' {
        ConvertFrom-LdapGuidBytes $script:guidA.ToByteArray() | Should -Be '11111111-2222-3333-4444-555555555555'
    }

    It 'ConvertFrom-LdapGuidBytes rejects anything that is not 16 bytes' {
        ConvertFrom-LdapGuidBytes ([byte[]](1..15)) | Should -BeNullOrEmpty
        ConvertFrom-LdapGuidBytes 'not bytes' | Should -BeNullOrEmpty
    }

    It 'ConvertTo-LdapSourceAnchor prefers mS-DS-ConsistencyGuid over objectGUID' {
        $consistency = $script:guidB.ToByteArray()
        ConvertTo-LdapSourceAnchor -ConsistencyGuid $consistency -ObjectGuid $script:guidA.ToByteArray() |
            Should -Be ([Convert]::ToBase64String($consistency))
        ConvertTo-LdapSourceAnchor -ConsistencyGuid $null -ObjectGuid $script:guidA.ToByteArray() |
            Should -Be ([Convert]::ToBase64String($script:guidA.ToByteArray()))
        ConvertTo-LdapSourceAnchor -ConsistencyGuid $null -ObjectGuid $null | Should -BeNullOrEmpty
    }

    It 'ConvertFrom-LdapSidBytes reads little-endian sub-authorities (RID 1105, not 1360003072)' {
        ConvertFrom-LdapSidBytes (New-SidBytes 21, 3856471160, 354848131, 194838034, 1105) |
            Should -Be 'S-1-5-21-3856471160-354848131-194838034-1105'
    }

    It 'ConvertFrom-LdapSidBytes rejects a length that disagrees with the sub-authority count' {
        $bytes = New-SidBytes 21, 1, 2
        ConvertFrom-LdapSidBytes ($bytes[0..($bytes.Length - 2)]) | Should -BeNullOrEmpty
        ConvertFrom-LdapSidBytes ([byte[]](1, 2)) | Should -BeNullOrEmpty
    }

    It 'Get-LdapSidRid returns the last sub-authority and $null for junk' {
        Get-LdapSidRid 'S-1-5-21-1-2-3-513' | Should -Be 513
        Get-LdapSidRid 'not-a-sid' | Should -BeNullOrEmpty
        Get-LdapSidRid '' | Should -BeNullOrEmpty
    }

    It 'ConvertFrom-LdapFileTime converts ticks and treats 0 and int64 max as never' {
        $ticks = ([DateTime]::new(2026, 12, 9, 10, 0, 0, [DateTimeKind]::Utc)).ToFileTimeUtc()
        ConvertFrom-LdapFileTime "$ticks" | Should -Be '2026-12-09T10:00:00.0000000Z'
        ConvertFrom-LdapFileTime '0' | Should -BeNullOrEmpty
        ConvertFrom-LdapFileTime '9223372036854775807' | Should -BeNullOrEmpty
        ConvertFrom-LdapFileTime 'abc' | Should -BeNullOrEmpty
        ConvertFrom-LdapFileTime $null | Should -BeNullOrEmpty
    }

    It 'ConvertFrom-LdapGeneralizedTime reads whenCreated as UTC' {
        ConvertFrom-LdapGeneralizedTime '20261209101112.0Z' | Should -Be '2026-12-09T10:11:12.0000000Z'
        ConvertFrom-LdapGeneralizedTime 'yesterday' | Should -BeNullOrEmpty
        ConvertFrom-LdapGeneralizedTime '' | Should -BeNullOrEmpty
    }
}

Describe 'Flag decoding' {
    It 'Get-LdapUacFlags decodes each bit independently' {
        $f = Get-LdapUacFlags '66050'   # 0x10202: disabled + normal account + password never expires
        $f.disabled | Should -BeTrue
        $f.passwordNeverExpires | Should -BeTrue
        $f.passwordNotRequired | Should -BeFalse
        $f.trustedForDelegation | Should -BeFalse
        $g = Get-LdapUacFlags ([string](0x80000 -bor 0x400000 -bor 0x20 -bor 0x40000 -bor 0x100000 -bor 0x2000))
        $g.disabled | Should -BeFalse
        $g.trustedForDelegation | Should -BeTrue
        $g.doesNotRequirePreAuth | Should -BeTrue
        $g.passwordNotRequired | Should -BeTrue
        $g.smartcardRequired | Should -BeTrue
        $g.notDelegated | Should -BeTrue
        $g.domainController | Should -BeTrue
        (Get-LdapUacFlags $null).disabled | Should -BeFalse
    }

    It 'Get-LdapGroupInfo tells the scopes apart and reads the security bit from a negative groupType' {
        $gs = Get-LdapGroupInfo '-2147483646'   # global security
        $gs.groupScope | Should -Be 'Global'
        $gs.securityEnabled | Should -BeTrue
        (Get-LdapGroupInfo '-2147483644').groupScope | Should -Be 'DomainLocal'
        (Get-LdapGroupInfo '-2147483640').groupScope | Should -Be 'Universal'
        $dist = Get-LdapGroupInfo '8'            # universal distribution
        $dist.securityEnabled | Should -BeFalse
        $dist.groupScope | Should -Be 'Universal'
        (Get-LdapGroupInfo '-2147483643').builtIn | Should -BeTrue   # builtin domain local
        (Get-LdapGroupInfo '0').groupScope | Should -Be 'Unknown'
    }

    It 'Get-LdapPrincipalType classifies a gMSA before its computer superclass' {
        Get-LdapPrincipalType @('top', 'person', 'organizationalPerson', 'user', 'computer', 'msDS-GroupManagedServiceAccount') | Should -Be 'ManagedIdentity'
        Get-LdapPrincipalType @('top', 'user', 'computer', 'msDS-ManagedServiceAccount') | Should -Be 'ManagedIdentity'
        Get-LdapPrincipalType @('top', 'person', 'organizationalPerson', 'user', 'computer') | Should -Be 'MachineAccount'
        Get-LdapPrincipalType @('top', 'person', 'organizationalPerson', 'user') | Should -Be 'User'
    }
}

Describe 'Record helpers' {
    It 'Select-LdapFirstSet returns the first value that is set, skipping $null and empty strings' {
        Select-LdapFirstSet @($null, '', 'cn-name', 'sam') | Should -Be 'cn-name'
        Select-LdapFirstSet @('display', 'cn-name') | Should -Be 'display'
        Select-LdapFirstSet @($null, '') | Should -BeNullOrEmpty
        Select-LdapFirstSet @() | Should -BeNullOrEmpty
    }
    It 'Test-LdapAccountExpired is true only strictly before -Now, and false for never' {
        $now = [DateTime]::new(2026, 6, 1, 12, 0, 0, [DateTimeKind]::Utc)
        Test-LdapAccountExpired -Expires '2026-06-01T11:59:59Z' -Now $now | Should -BeTrue
        Test-LdapAccountExpired -Expires '2026-06-01T12:00:00Z' -Now $now | Should -BeFalse
        Test-LdapAccountExpired -Expires '2026-06-01T12:00:01Z' -Now $now | Should -BeFalse
        Test-LdapAccountExpired -Expires $null -Now $now | Should -BeFalse
    }
    It 'Remove-LdapEmptyAttribute drops nulls, empty lists and false flags, but keeps 0, lists and the listed false flags' {
        $in = [ordered]@{ a = $null; b = @(); c = $false; d = $true; e = 0; f = @('x'); g = $false; h = 'v' }
        $out = Remove-LdapEmptyAttribute -Attributes $in -KeepFalse 'g'
        @($out.Keys | Sort-Object) | Should -Be @('d', 'e', 'f', 'g', 'h')
        $out['g'] | Should -BeFalse
        $out['e'] | Should -Be 0
        (Remove-LdapEmptyAttribute -Attributes ([ordered]@{ c = $false })).Count | Should -Be 0
    }
    It 'Resolve-LdapManagerId maps the manager DN, and gives $null for an unknown or self manager' {
        $entry = New-Bag @{ manager = 'CN=Boss,OU=X,DC=c' }
        $map = @{ 'cn=boss,ou=x,dc=c' = 'boss-id' }
        Resolve-LdapManagerId -Entry $entry -GuidByDn $map -Id 'me' | Should -Be 'boss-id'
        Resolve-LdapManagerId -Entry $entry -GuidByDn $map -Id 'boss-id' | Should -BeNullOrEmpty
        Resolve-LdapManagerId -Entry $entry -GuidByDn @{} -Id 'me' | Should -BeNullOrEmpty
        Resolve-LdapManagerId -Entry (New-Bag @{}) -GuidByDn $map -Id 'me' | Should -BeNullOrEmpty
    }
}

Describe 'ConvertTo-LdapPrincipalRecord' {
    BeforeAll {
        $script:now = [DateTime]::new(2026, 12, 9, 12, 0, 0, [DateTimeKind]::Utc)
        $script:userBag = New-Bag @{
            objectGUID         = @(, $script:guidA.ToByteArray())
            objectSid          = @(, (New-SidBytes 21, 1, 2, 3, 1105))
            objectClass        = @('top', 'person', 'organizationalPerson', 'user')
            distinguishedName  = 'CN=Ann Smith,OU=Legal,DC=corp,DC=local'
            sAMAccountName     = 'ann.smith'
            userPrincipalName  = 'ann.smith@corp.com'
            displayName        = 'Ann Smith'
            givenName          = 'Ann'
            sn                 = 'Smith'
            department         = 'Legal'
            title              = 'Counsel'
            company            = 'Corp'
            employeeID         = 'E0042'
            employeeType       = 'Contractor'
            manager            = 'cn=BOSS,ou=legal,dc=corp,dc=local'
            userAccountControl = '512'
            accountExpires     = "$(([DateTime]::new(2026, 1, 1, 0, 0, 0, [DateTimeKind]::Utc)).ToFileTimeUtc())"
            whenCreated        = '20240101080000.0Z'
            servicePrincipalName = @('HTTP/app01', 'HTTP/app01.corp.local')
        }
        $script:guidByDn = @{ 'cn=boss,ou=legal,dc=corp,dc=local' = $script:guidB.ToString() }
    }

    It 'maps the core columns from the AD attributes' {
        $r = ConvertTo-LdapPrincipalRecord -Entry $script:userBag -GuidByDn $script:guidByDn -Now $script:now
        $r.id | Should -Be $script:guidA.ToString()
        $r.principalType | Should -Be 'User'
        $r.displayName | Should -Be 'Ann Smith'
        $r.givenName | Should -Be 'Ann'
        $r.surname | Should -Be 'Smith'
        $r.jobTitle | Should -Be 'Counsel'
        $r.companyName | Should -Be 'Corp'
        $r.employeeId | Should -Be 'E0042'
        $r.createdDateTime | Should -Be '2024-01-01T08:00:00.0000000Z'
        $r.accountEnabled | Should -BeTrue
    }

    It 'falls back to the UPN for email when mail is empty, and prefers mail when set' {
        (ConvertTo-LdapPrincipalRecord -Entry $script:userBag -Now $script:now).email | Should -Be 'ann.smith@corp.com'
        $withMail = $script:userBag.Clone(); $withMail['mail'] = @('ann@corp.com')
        (ConvertTo-LdapPrincipalRecord -Entry $withMail -Now $script:now).email | Should -Be 'ann@corp.com'
    }

    It 'resolves the manager DN case-insensitively' {
        (ConvertTo-LdapPrincipalRecord -Entry $script:userBag -GuidByDn $script:guidByDn -Now $script:now).managerId | Should -Be $script:guidB.ToString()
    }

    It 'leaves managerId out for an unknown manager and for an account that is its own manager' {
        (ConvertTo-LdapPrincipalRecord -Entry $script:userBag -GuidByDn @{} -Now $script:now).ContainsKey('managerId') | Should -BeFalse
        $self = @{ 'cn=boss,ou=legal,dc=corp,dc=local' = $script:guidA.ToString() }
        (ConvertTo-LdapPrincipalRecord -Entry $script:userBag -GuidByDn $self -Now $script:now).ContainsKey('managerId') | Should -BeFalse
    }

    It 'flags an account whose accountExpires is in the past but keeps it enabled' {
        $r = ConvertTo-LdapPrincipalRecord -Entry $script:userBag -Now $script:now
        $r.extendedAttributes.accountExpired | Should -BeTrue
        $r.extendedAttributes.accountExpires | Should -Be '2026-01-01T00:00:00.0000000Z'
        $r.accountEnabled | Should -BeTrue
        $later = ConvertTo-LdapPrincipalRecord -Entry $script:userBag -Now ([DateTime]::new(2025, 6, 1, 0, 0, 0, [DateTimeKind]::Utc))
        $later.extendedAttributes.accountExpired | Should -BeFalse
    }

    It 'keeps directory detail in extendedAttributes and omits what the entry does not carry' {
        $x = (ConvertTo-LdapPrincipalRecord -Entry $script:userBag -Now $script:now).extendedAttributes
        $x.sAMAccountName | Should -Be 'ann.smith'
        $x.objectSid | Should -Be 'S-1-5-21-1-2-3-1105'
        $x.distinguishedName | Should -Be 'CN=Ann Smith,OU=Legal,DC=corp,DC=local'
        $x.sourceAnchor | Should -Be ([Convert]::ToBase64String($script:guidA.ToByteArray()))
        $x.employeeType | Should -Be 'Contractor'
        @($x.servicePrincipalNames).Count | Should -Be 2
        $x.ContainsKey('dnsHostName') | Should -BeFalse
        $x.ContainsKey('passwordNeverExpires') | Should -BeFalse
        $x.ContainsKey('pwdLastSet') | Should -BeFalse
    }

    It 'stores no SPN key for an account without SPNs' {
        $bag = $script:userBag.Clone(); $bag.Remove('serviceprincipalname')
        (ConvertTo-LdapPrincipalRecord -Entry $bag -Now $script:now).extendedAttributes.ContainsKey('servicePrincipalNames') | Should -BeFalse
    }

    It 'marks a disabled computer as a disabled MachineAccount and names it after cn' {
        $bag = New-Bag @{
            objectGUID = @(, $script:guidB.ToByteArray()); objectClass = @('top', 'user', 'computer')
            cn = 'SRV-FILE01'; sAMAccountName = 'SRV-FILE01$'; userAccountControl = '4098'
            dNSHostName = 'srv-file01.corp.local'; operatingSystem = 'Windows Server 2019'
        }
        $r = ConvertTo-LdapPrincipalRecord -Entry $bag -Now $script:now
        $r.principalType | Should -Be 'MachineAccount'
        $r.displayName | Should -Be 'SRV-FILE01'
        $r.accountEnabled | Should -BeFalse
        $r.extendedAttributes.dnsHostName | Should -Be 'srv-file01.corp.local'
        $r.ContainsKey('email') | Should -BeFalse
    }

    It 'falls back to sAMAccountName, then to the id, for the display name' {
        $bag = New-Bag @{ objectGUID = @(, $script:guidA.ToByteArray()); sAMAccountName = 'svc-x' }
        (ConvertTo-LdapPrincipalRecord -Entry $bag -Now $script:now).displayName | Should -Be 'svc-x'
        $bare = New-Bag @{ objectGUID = @(, $script:guidA.ToByteArray()) }
        (ConvertTo-LdapPrincipalRecord -Entry $bare -Now $script:now).displayName | Should -Be $script:guidA.ToString()
    }

    It 'returns $null for an entry without a usable objectGUID' {
        ConvertTo-LdapPrincipalRecord -Entry (New-Bag @{ cn = 'x' }) -Now $script:now | Should -BeNullOrEmpty
    }
}

Describe 'ConvertTo-LdapGroupRecord' {
    It 'maps a privileged built-in group with its scope, SID and markers' {
        $bag = New-Bag @{
            objectGUID = @(, $script:guidA.ToByteArray()); objectSid = @(, (New-SidBytes 21, 1, 2, 3, 512))
            cn = 'Domain Admins'; sAMAccountName = 'Domain Admins'; groupType = '-2147483646'
            description = 'Designated administrators'; distinguishedName = 'CN=Domain Admins,CN=Users,DC=corp,DC=local'
            adminCount = '1'; isCriticalSystemObject = 'TRUE'; whenCreated = '20240101080000.0Z'
            managedBy = 'CN=Ann Smith,OU=Legal,DC=corp,DC=local'
        }
        $r = ConvertTo-LdapGroupRecord -Entry $bag
        $r.id | Should -Be $script:guidA.ToString()
        $r.resourceType | Should -Be 'Group'
        $r.displayName | Should -Be 'Domain Admins'
        $r.description | Should -Be 'Designated administrators'
        $r.createdDateTime | Should -Be '2024-01-01T08:00:00.0000000Z'
        $x = $r.extendedAttributes
        $x.groupScope | Should -Be 'Global'
        $x.securityEnabled | Should -BeTrue
        $x.objectSid | Should -Be 'S-1-5-21-1-2-3-512'
        $x.adminCount | Should -BeTrue
        $x.criticalSystemObject | Should -BeTrue
        $x.managedBy | Should -Be 'CN=Ann Smith,OU=Legal,DC=corp,DC=local'
        $x.ContainsKey('builtIn') | Should -BeFalse
    }

    It 'carries mail for a distribution list and leaves the privileged markers out' {
        $bag = New-Bag @{ objectGUID = @(, $script:guidB.ToByteArray()); sAMAccountName = 'DL-All'; groupType = '8'; mail = 'all@corp.com' }
        $r = ConvertTo-LdapGroupRecord -Entry $bag
        $r.displayName | Should -Be 'DL-All'
        $r.mail | Should -Be 'all@corp.com'
        $r.extendedAttributes.securityEnabled | Should -BeFalse
        $r.extendedAttributes.ContainsKey('adminCount') | Should -BeFalse
        $r.ContainsKey('description') | Should -BeFalse
    }

    It 'returns $null without an objectGUID' {
        ConvertTo-LdapGroupRecord -Entry (New-Bag @{ cn = 'x' }) | Should -BeNullOrEmpty
    }
}

Describe 'ConvertTo-LdapMembership' {
    BeforeAll {
        $script:groupIdByDn = @{ 'cn=g-outer,dc=x' = 'G-OUTER'; 'cn=g-inner,dc=x' = 'G-INNER'; 'cn=domain users,dc=x' = 'G-DU' }
        $script:groupIdByRid = @{ [int64]513 = 'G-DU' }
    }

    It 'writes a Direct assignment per group, carrying the member''s principalType' {
        $out = ConvertTo-LdapMembership -GroupIdByDn $script:groupIdByDn -Members @(
            @{ id = 'U1'; kind = 'principal'; principalType = 'MachineAccount'; memberOf = @('CN=G-Inner,DC=X'); primaryGroupId = $null })
        $out.assignments.Count | Should -Be 1
        $a = $out.assignments[0]
        $a.resourceId | Should -Be 'G-INNER'
        $a.principalId | Should -Be 'U1'
        $a.assignmentType | Should -Be 'Direct'
        $a.principalType | Should -Be 'MachineAccount'
    }

    It 'adds the primary group from primaryGroupID, once, even when memberOf also lists it' {
        $out = ConvertTo-LdapMembership -GroupIdByDn $script:groupIdByDn -GroupIdByRid $script:groupIdByRid -Members @(
            @{ id = 'U1'; kind = 'principal'; principalType = 'User'; memberOf = @('CN=Domain Users,DC=x'); primaryGroupId = '513' },
            @{ id = 'U2'; kind = 'principal'; principalType = 'User'; memberOf = @(); primaryGroupId = '513' })
        @($out.assignments | Where-Object { $_.resourceId -eq 'G-DU' }).Count | Should -Be 2
        @($out.assignments | Where-Object { $_.principalId -eq 'U1' }).Count | Should -Be 1
    }

    It 'turns a group member into a Contains relationship and an edge, never an assignment' {
        $out = ConvertTo-LdapMembership -GroupIdByDn $script:groupIdByDn -Members @(
            @{ id = 'G-INNER'; kind = 'group'; memberOf = @('cn=g-outer,dc=x') })
        $out.assignments.Count | Should -Be 0
        $out.relationships.Count | Should -Be 1
        $out.relationships[0].parentResourceId | Should -Be 'G-OUTER'
        $out.relationships[0].childResourceId | Should -Be 'G-INNER'
        $out.relationships[0].relationshipType | Should -Be 'Contains'
        $out.edges[0].memberKind | Should -Be 'group'
    }

    It 'counts memberOf values outside the read groups and skips self-membership' {
        $out = ConvertTo-LdapMembership -GroupIdByDn $script:groupIdByDn -Members @(
            @{ id = 'G-OUTER'; kind = 'group'; memberOf = @('CN=G-Outer,DC=x', 'CN=Elsewhere,DC=other') },
            $null,
            @{ id = ''; kind = 'principal'; memberOf = @('CN=G-Outer,DC=x') })
        $out.unresolved | Should -Be 1
        $out.relationships.Count | Should -Be 0
        $out.assignments.Count | Should -Be 0
    }
}

Describe 'Membership helpers' {
    It 'Get-LdapPrimaryGroupRid reads the RID and gives $null for none' {
        Get-LdapPrimaryGroupRid '513' | Should -Be 513
        Get-LdapPrimaryGroupRid $null | Should -BeNullOrEmpty
        Get-LdapPrimaryGroupRid '' | Should -BeNullOrEmpty
    }
    It 'Get-LdapMemberGroupId resolves memberOf and the primary group, counting DNs outside the read' {
        $m = @{ id = 'u'; memberOf = @('CN=A,DC=x', 'CN=Gone,DC=x'); primaryGroupId = 513 }
        $r = Get-LdapMemberGroupId -Member $m -GroupIdByDn @{ 'cn=a,dc=x' = 'ga' } -GroupIdByRid @{ [int64]513 = 'du' }
        @($r.ids | Sort-Object) | Should -Be @('du', 'ga')
        $r.unresolved | Should -Be 1
    }
    It 'Split-LdapMembershipEdge indexes nested groups and direct members per group' {
        $i = Split-LdapMembershipEdge -Edges @(
            @{ groupId = 'g1'; memberId = 'g2'; memberKind = 'group' }, $null,
            @{ groupId = 'g1'; memberId = 'u1'; memberKind = 'principal' }, @{ groupId = 'g1'; memberId = 'u1'; memberKind = 'principal' })
        @($i.childGroups['g1']) | Should -Be @('g2')
        $i.directUsers['g1'].Count | Should -Be 1
        $i.childGroups.ContainsKey('g2') | Should -BeFalse
    }
    It 'New-LdapIndirectAssignment takes the known principal type, User otherwise' {
        (New-LdapIndirectAssignment -GroupId 'g' -PrincipalId 'p' -PrincipalTypeById @{ p = 'MachineAccount' }).principalType | Should -Be 'MachineAccount'
        $row = New-LdapIndirectAssignment -GroupId 'g' -PrincipalId 'q'
        $row.principalType | Should -Be 'User'
        $row.assignmentType | Should -Be 'Indirect'
        $row.resourceId | Should -Be 'g'
    }
}

Describe 'ConvertTo-LdapNestedGroupIndirectAssignments' {
    It 'gives every outer group an Indirect row for members of nested groups, through a cycle' {
        # OUTER ⊃ MID ⊃ INNER ⊃ MID (cycle); U1 in INNER, U2 in MID, U2 also directly in OUTER.
        $edges = @(
            @{ groupId = 'OUTER'; memberId = 'MID'; memberKind = 'group' },
            @{ groupId = 'MID'; memberId = 'INNER'; memberKind = 'group' },
            @{ groupId = 'INNER'; memberId = 'MID'; memberKind = 'group' },
            @{ groupId = 'INNER'; memberId = 'U1'; memberKind = 'principal' },
            @{ groupId = 'MID'; memberId = 'U2'; memberKind = 'principal' },
            @{ groupId = 'OUTER'; memberId = 'U2'; memberKind = 'principal' }
        )
        $rows = ConvertTo-LdapNestedGroupIndirectAssignments -Edges $edges -PrincipalTypeById @{ U1 = 'MachineAccount' }
        $keys = @($rows | ForEach-Object { "$($_.resourceId)/$($_.principalId)" } | Sort-Object)
        $keys | Should -Be @('INNER/U2', 'MID/U1', 'OUTER/U1')
        ($rows | Where-Object { $_.principalId -eq 'U1' } | Select-Object -First 1).principalType | Should -Be 'MachineAccount'
        ($rows | Where-Object { $_.principalId -eq 'U2' }).principalType | Should -Be 'User'
        $rows[0].assignmentType | Should -Be 'Indirect'
    }

    It 'returns an empty array (not $null) when there is no nesting, and a single row as an array' {
        $none = ConvertTo-LdapNestedGroupIndirectAssignments -Edges @(@{ groupId = 'G'; memberId = 'U'; memberKind = 'principal' })
        , $none | Should -BeOfType [array]
        $none.Count | Should -Be 0
        $one = ConvertTo-LdapNestedGroupIndirectAssignments -Edges @(
            @{ groupId = 'A'; memberId = 'B'; memberKind = 'group' }, @{ groupId = 'B'; memberId = 'U'; memberKind = 'principal' })
        $one.Count | Should -Be 1
        $one[0].resourceId | Should -Be 'A'
    }
}

Describe 'ConvertTo-LdapGroupOwnership' {
    It 'writes one GroupOwnership resource, link and owner assignment per owned group' {
        $out = ConvertTo-LdapGroupOwnership -PrincipalIdByDn @{ 'cn=ann,dc=x' = 'U-ANN' } -Groups @(
            @{ id = 'G1'; name = 'SHR-Finance'; managedBy = 'CN=Ann,DC=X' },
            @{ id = 'G2'; name = 'GRP-Nest-A'; managedBy = 'CN=GRP-Nest-B,DC=X' },
            @{ id = 'G3'; name = 'No owner'; managedBy = $null })
        $out.resources.Count | Should -Be 1
        $out.skipped | Should -Be 1
        $res = $out.resources[0]
        $res.resourceType | Should -Be 'GroupOwnership'
        $res.displayName | Should -Be 'SHR-Finance'
        $res.extendedAttributes.ownedResourceId | Should -Be 'G1'
        $res.id | Should -Be (Get-CapabilityId -TargetNodeId 'G1' -CapabilityId 'ldap-group-ownership')
        $out.relationships[0].parentResourceId | Should -Be 'G1'
        $out.relationships[0].childResourceId | Should -Be $res.id
        $out.relationships[0].relationshipType | Should -Be 'HasOwnership'
        $out.assignments[0].principalId | Should -Be 'U-ANN'
        $out.assignments[0].resourceId | Should -Be $res.id
        $out.assignments[0].assignmentType | Should -Be 'Direct'
    }

    It 'gives two groups different ownership ids' {
        $out = ConvertTo-LdapGroupOwnership -PrincipalIdByDn @{ 'cn=ann,dc=x' = 'U' } -Groups @(
            @{ id = 'G1'; name = 'a'; managedBy = 'cn=ann,dc=x' }, @{ id = 'G2'; name = 'b'; managedBy = 'cn=ann,dc=x' })
        $out.resources[0].id | Should -Not -Be $out.resources[1].id
    }
}
