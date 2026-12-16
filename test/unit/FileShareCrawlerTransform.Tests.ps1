#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for tools/crawlers/fileshare/FileShareCrawler.Parse.ps1 and
    FileShareCrawler.Transform.ps1 — the pure layer, no mocks.

.DESCRIPTION
    The parser inputs are verbatim output of smbclient / smbcacls / rpcclient 4.17,
    captured against a Samba file server. The access-mask inputs are the masks
    Windows writes for its standard levels, chosen so each sits just inside or just
    outside the next level up.

.USAGE
    Invoke-Pester -Path test/unit/FileShareCrawlerTransform.Tests.ps1 -Output Detailed
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $crawler = Join-Path $script:repoRoot 'tools' 'crawlers' 'fileshare'
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'Get-CapabilityId.ps1')
    . (Join-Path $crawler 'FileShareCrawler.Parse.ps1')
    . (Join-Path $crawler 'FileShareCrawler.Transform.ps1')
}

Describe 'ConvertFrom-SmbShareList' {
    It 'keeps disk shares with their comment and drops IPC, printers and noise' {
        $r = ConvertFrom-SmbShareList -Lines @('Disk|Finance|Finance department', 'Disk|HR|', 'Disk|Odd|a|b', 'IPC|IPC$|IPC Service (Samba 4.17.12-Debian)', 'Printer|P1|', 'SMB1 disabled -- no workgroup available')
        $r.name | Should -Be @('Finance', 'HR', 'Odd')
        $r[0].comment | Should -Be 'Finance department'
        $r[1].comment | Should -Be ''
        $r[2].comment | Should -Be 'a|b'
    }

    It 'returns an empty array for no output' {
        $r = ConvertFrom-SmbShareList -Lines @()
        $r.Count | Should -Be 0
    }
}

Describe 'ConvertFrom-RpcShareInfo' {
    BeforeAll {
        $script:info = @(
            'netname: Finance', "`tremark:`tFinance department", "`tpath:`tC:\srv\Finance", "`tpassword:`t", "`ttype:`t0x0",
            'revision: 1', 'type: 0x8004: SEC_DESC_DACL_PRESENT SEC_DESC_SELF_RELATIVE ', 'DACL', "`tACL`tNum ACEs:`t2`trevision:`t2", "`t---",
            "`tACE", "`t`ttype: ACCESS ALLOWED (0) flags: 0x00 ", "`t`tSpecific bits: 0xa9", "`t`tPermissions: 0x1200a9: SYNCHRONIZE_ACCESS READ_CONTROL_ACCESS ", "`t`tSID: S-1-1-0", '',
            "`tACE", "`t`ttype: ACCESS DENIED (1) flags: 0x00 ", "`t`tSpecific bits: 0x1ff", "`t`tPermissions: 0x1f01ff: SYNCHRONIZE_ACCESS WRITE_OWNER_ACCESS ", "`t`tSID: S-1-5-21-1-2-3-1001", ''
        )
    }

    It 'reads the path, the remark and each ACE with its type, mask and SID' {
        $r = ConvertFrom-RpcShareInfo -Lines $script:info
        $r.path | Should -Be 'C:\srv\Finance'
        $r.remark | Should -Be 'Finance department'
        $r.hasDacl | Should -BeTrue
        $r.aces.Count | Should -Be 2
        $r.aces[0].type | Should -Be 'allowed'
        $r.aces[0].mask | Should -Be 0x1200a9
        $r.aces[0].sid | Should -Be 'S-1-1-0'
        $r.aces[1].type | Should -Be 'denied'
        $r.aces[1].mask | Should -Be 0x1f01ff
    }

    It 'reports no DACL when the descriptor has none' {
        $r = ConvertFrom-RpcShareInfo -Lines @('netname: X', "`tpath:`tC:\x", 'revision: 1')
        $r.hasDacl | Should -BeFalse
        $r.aces.Count | Should -Be 0
    }

    It 'drops an ACE block that never names its mask' {
        $r = ConvertFrom-RpcShareInfo -Lines @('DACL', 'ACE', 'type: ACCESS ALLOWED (0) flags: 0x00', 'SID: S-1-1-0')
        $r.aces.Count | Should -Be 0
    }
}

Describe 'ConvertFrom-SmbCaclsNumeric' {
    It 'reads control, owner and allow/deny ACEs with flags and mask' {
        $r = ConvertFrom-SmbCaclsNumeric -Lines @(
            'REVISION:1', 'CONTROL:0x9004', 'OWNER:S-1-22-1-0', 'GROUP:S-1-22-2-0',
            'ACL:S-1-5-21-1-2-3-1003:1/0x3/0x001301ff', 'ACL:S-1-5-21-1-2-3-1000:0/0xb/0x001f01ff', 'ACL:S-1-5-21-1-2-3-1009:5/0x0/0x00000001')
        $r.control | Should -Be 0x9004
        $r.owner | Should -Be 'S-1-22-1-0'
        $r.aces.Count | Should -Be 2
        $r.aces[0].type | Should -Be 'denied'
        $r.aces[0].flags | Should -Be 3
        $r.aces[0].mask | Should -Be 0x1301ff
        $r.aces[1].type | Should -Be 'allowed'
        $r.aces[1].flags | Should -Be 0xb
    }
}

Describe 'ConvertFrom-SmbClientListing' {
    It 'returns sub-folders (names with spaces kept whole) and counts files, skipping . and ..' {
        $r = ConvertFrom-SmbClientListing -Lines @(
            '  .                                   D        0  Wed Dec  9 18:01:30 2026',
            '  ..                                  D        0  Wed Dec  9 17:54:58 2026',
            '  Q1 Plans                            D        0  Wed Dec  9 18:01:30 2026',
            '  readme.txt                          N        0  Wed Dec  9 17:54:58 2026',
            '  Archive                            DH        0  Thu Dec 10 07:01:30 2026',
            '  report 2026.xlsx                    A    12345  Wed Dec  9 17:54:58 2026',
            '', "`t`t63911928 blocks of size 1024. 56069580 blocks available")
        $r.folders | Should -Be @('Q1 Plans', 'Archive')
        $r.fileCount | Should -Be 2
        $r.files | Should -Be @('readme.txt', 'report 2026.xlsx')
    }
}

Describe 'Get-NtfsAccessLevel' {
    It 'maps <mask> to <level>' -TestCases @(
        @{ mask = 0x1f01ff; level = 'FullControl' }
        @{ mask = 0x10000000; level = 'FullControl' }
        @{ mask = 0x1f01fe; level = 'ChangePermissions' }
        @{ mask = 0x1601bf; level = 'ChangePermissions' }
        @{ mask = 0x1301bf; level = 'Modify' }
        @{ mask = 0x1301ff; level = 'Modify' }
        @{ mask = 0x1201bf; level = 'ReadWrite' }
        @{ mask = 0x100116; level = 'Write' }
        @{ mask = 0x40000000; level = 'Write' }
        @{ mask = 0x1200a9; level = 'ReadAndExecute' }
        @{ mask = 0xA0000000; level = 'ReadAndExecute' }
        @{ mask = 0x120089; level = 'Read' }
        @{ mask = 0x1000a0; level = 'Traverse' }
        @{ mask = 0x120080; level = 'Special' }
    ) {
        Get-NtfsAccessLevel -Mask $mask | Should -Be $level
    }
}

Describe 'Get-ShareAccessLevel' {
    It 'maps <mask> to <level>' -TestCases @(
        @{ mask = 0x1f01ff; level = 'Full' }
        @{ mask = 0x1301bf; level = 'Change' }
        @{ mask = 0x1301ff; level = 'Change' }
        @{ mask = 0x1201bf; level = 'Read' }
        @{ mask = 0x1200a9; level = 'Read' }
        @{ mask = 0x20000; level = 'Special' }
    ) {
        Get-ShareAccessLevel -Mask $mask | Should -Be $level
    }
}

Describe 'Get-FsPropagationScope / Test-FsDaclProtected' {
    It 'reads <flags> as <scope>' -TestCases @(
        @{ flags = 0x3; scope = 'selfAndDescendants' }
        @{ flags = 0x2; scope = 'selfAndDescendants' }
        @{ flags = 0x13; scope = 'selfAndDescendants' }
        @{ flags = 0xb; scope = 'descendants' }
        @{ flags = 0x0; scope = 'self' }
        @{ flags = 0x10; scope = 'self' }
    ) {
        Get-FsPropagationScope -Flags $flags | Should -Be $scope
    }

    It 'sees the protected bit and only it' {
        Test-FsDaclProtected 0x9004 | Should -BeTrue
        Test-FsDaclProtected 0x1000 | Should -BeTrue
        Test-FsDaclProtected 0x8404 | Should -BeFalse
    }
}

Describe 'paths and node ids' {
    It 'builds UNC paths from host, share and a slash or backslash path' {
        Get-FsUncPath -HostName 'fs01' | Should -Be '\\fs01'
        Get-FsUncPath -HostName 'fs01' -Share 'Finance' | Should -Be '\\fs01\Finance'
        Get-FsUncPath -HostName 'fs01' -Share 'Finance' -RelativePath 'Budgets/2026/' | Should -Be '\\fs01\Finance\Budgets\2026'
    }

    It 'gives one id per path whatever its case, and different ids for different paths' {
        $a = Get-FsNodeId -UncPath '\\FS01\Finance\Budgets'
        $a | Should -Be (Get-FsNodeId -UncPath '\\fs01\finance\budgets')
        $a | Should -Not -Be (Get-FsNodeId -UncPath '\\fs01\finance')
        $a | Should -Be (Get-CapabilityId -TargetNodeId '\\fs01\finance\budgets' -CapabilityId 'fileshare-node')
    }

    It 'shapes a node record, leaving empty extended values out' {
        $n = New-FsNodeRecord -UncPath '\\fs01\HR' -ResourceType 'FileShare' -Extended @{ comment = ''; shareName = 'HR'; x = $null }
        $n.resourceType | Should -Be 'FileShare'
        $n.displayName | Should -Be '\\fs01\HR'
        $n.externalId | Should -Be '\\fs01\HR'
        $n.extendedAttributes.Keys | Sort-Object | Should -Be @('shareName', 'uncPath')
    }

    It 'shapes a Contains edge with propagates' {
        (New-FsContainsEdge -ParentId 'p' -ChildId 'c' -Propagates $false).extendedAttributes.propagates | Should -BeFalse
        (New-FsContainsEdge -ParentId 'p' -ChildId 'c').relationshipType | Should -Be 'Contains'
    }
}

Describe 'capabilities' {
    It 'keys and names capabilities by layer, level and effect' {
        Get-FsCapabilityKey -Layer ntfs -Level Modify -Effect allow | Should -Be 'ntfs-Modify'
        Get-FsCapabilityKey -Layer ntfs -Level Modify -Effect deny | Should -Be 'ntfs-deny-Modify'
        Get-FsCapabilityName -Layer ntfs -Level ReadAndExecute -Effect allow | Should -Be 'Read And Execute'
        Get-FsCapabilityName -Layer share -Level Change -Effect deny | Should -Be 'Deny Share Change'
    }

    It 'says that <Layer> <Level> (<Effect>) allows <Expected>' -ForEach @(
        @{ Layer = 'ntfs'; Level = 'FullControl'; Effect = 'allow'; Expected = @('Read', 'Write', 'Delete', 'Execute', 'Administer') }
        @{ Layer = 'ntfs'; Level = 'ChangePermissions'; Effect = 'allow'; Expected = @('Administer') }
        @{ Layer = 'ntfs'; Level = 'Modify'; Effect = 'allow'; Expected = @('Read', 'Write', 'Delete', 'Execute') }
        @{ Layer = 'ntfs'; Level = 'ReadWrite'; Effect = 'allow'; Expected = @('Read', 'Write') }
        @{ Layer = 'ntfs'; Level = 'Write'; Effect = 'allow'; Expected = @('Write') }
        @{ Layer = 'ntfs'; Level = 'ReadAndExecute'; Effect = 'allow'; Expected = @('Read', 'Execute') }
        @{ Layer = 'ntfs'; Level = 'Read'; Effect = 'allow'; Expected = @('Read') }
        @{ Layer = 'share'; Level = 'Full'; Effect = 'allow'; Expected = @('Read', 'Write', 'Delete', 'Execute', 'Administer') }
        @{ Layer = 'share'; Level = 'Change'; Effect = 'allow'; Expected = @('Read', 'Write', 'Delete', 'Execute') }
        @{ Layer = 'share'; Level = 'Read'; Effect = 'allow'; Expected = @('Read', 'Execute') }
    ) {
        $r = Get-FsEnabledActivities -Layer $Layer -Level $Level -Effect $Effect
        $r | Should -Be $Expected
        (New-FsCapabilityRecord -NodeId 'n1' -NodePath 'p' -Layer $Layer -Level $Level -Effect $Effect).enabledActivities | Should -Be $Expected
    }
    It 'says that <Layer> <Level> (<Effect>) allows no activity: an empty list' -ForEach @(
        @{ Layer = 'ntfs'; Level = 'Traverse'; Effect = 'allow' }
        @{ Layer = 'ntfs'; Level = 'Modify'; Effect = 'deny' }
        @{ Layer = 'share'; Level = 'Full'; Effect = 'deny' }
        @{ Layer = 'ntfs'; Level = 'Special'; Effect = 'deny' }
    ) {
        $r = Get-FsEnabledActivities -Layer $Layer -Level $Level -Effect $Effect
        , $r | Should -BeOfType [array]
        $r.Count | Should -Be 0
        (New-FsCapabilityRecord -NodeId 'n1' -NodePath 'p' -Layer $Layer -Level $Level -Effect $Effect | ConvertTo-Json -Depth 4 -Compress) | Should -Match '"enabledActivities":\[\]'
    }
    It 'claims nothing for a mask that matches no level: null, and still sent' {
        Get-FsEnabledActivities -Layer ntfs -Level Special -Effect allow | Should -Be $null
        Get-FsEnabledActivities -Layer share -Level Special -Effect allow | Should -Be $null
        $c = New-FsCapabilityRecord -NodeId 'n1' -NodePath 'p' -Layer ntfs -Level Special -Effect allow
        $c.ContainsKey('enabledActivities') | Should -BeTrue
        ($c | ConvertTo-Json -Depth 4 -Compress) | Should -Match '"enabledActivities":null'
    }
    It 'sends one allowed activity as a list, not as a bare word' {
        (New-FsCapabilityRecord -NodeId 'n1' -NodePath 'p' -Layer ntfs -Level Read -Effect allow | ConvertTo-Json -Depth 4 -Compress) | Should -Match '"enabledActivities":\["Read"\]'
    }
    It 'knows every level the crawler can give, and only names activity types of the shared vocabulary' {
        $vocabulary = (Get-Content (Join-Path $PSScriptRoot '..' '..' 'tools' 'crawlers' 'shared' 'vocabularies' 'activity-types.json') -Raw | ConvertFrom-Json).values.value
        $script:FsLevelActivities.Values | ForEach-Object { $_ } | Where-Object { $_ -notin $vocabulary } | Should -BeNullOrEmpty
        # Every mask gives a level that is either known or Special.
        foreach ($mask in 0x1F01FF, 0x1301BF, 0x1200A9, 0x120089, 0x1, 0x2, 0x3, 0x20, 0x40000, 0x0) {
            $level = Get-NtfsAccessLevel $mask
            ($level -eq 'Special' -or $script:FsLevelActivities.ContainsKey("ntfs|$level")) | Should -BeTrue -Because $level
            $share = Get-ShareAccessLevel $mask
            ($share -eq 'Special' -or $script:FsLevelActivities.ContainsKey("share|$share")) | Should -BeTrue -Because $share
        }
    }

    It 'shapes the capability resource the engine would synthesize' {
        $c = New-FsCapabilityRecord -NodeId 'n1' -NodePath '\\fs\A' -Layer share -Level Read -Effect allow
        $c.id | Should -Be (Get-CapabilityId -TargetNodeId 'n1' -CapabilityId 'share-Read')
        $c.resourceType | Should -Be 'SharePermission'
        $c.displayName | Should -Be 'Share Read @ \\fs\A'
        $c.extendedAttributes.targetNodeId | Should -Be 'n1'
        (New-FsCapabilityRecord -NodeId 'n1' -NodePath 'p' -Layer ntfs -Level Read -Effect allow).resourceType | Should -Be 'NtfsPermission'
    }
}

Describe 'ConvertTo-FsAceGrant' {
    BeforeAll {
        $script:trustees = @{ 'S-1-5-21-1-2-3-1105' = @{ id = 'u1'; principalType = 'User' } }
        $script:ace = { param($flags, $type = 'allowed', $mask = 0x1301bf) [pscustomobject]@{ sid = 's-1-5-21-1-2-3-1105'; type = $type; flags = $flags; mask = $mask } }
    }

    It 'turns an explicit allow into a Direct grant on the capability, case-insensitive on the SID' {
        $r = ConvertTo-FsAceGrant -Ace (& $script:ace 3) -NodeId 'n' -NodePath 'p' -Layer ntfs -TrusteeBySid $script:trustees
        $r.capability.extendedAttributes.capabilityId | Should -Be 'ntfs-Modify'
        $r.grant.principalId | Should -Be 'u1'
        $r.grant.principalType | Should -Be 'User'
        $r.grant.assignmentType | Should -Be 'Direct'
        $r.grant.resourceType | Should -Be 'NtfsPermission' -Because 'the full-sync scope filters assignments on it'
        $r.grant.effect | Should -Be 'allow'
        $r.grant.propagationScope | Should -Be 'selfAndDescendants'
        $r.grant.extendedAttributes.accessMask | Should -Be '0x001301bf'
        $r.grant.extendedAttributes.ContainsKey('inheritedFromAbove') | Should -BeFalse
    }

    It 'turns a deny into a deny capability' {
        $r = ConvertTo-FsAceGrant -Ace (& $script:ace 3 'denied') -NodeId 'n' -NodePath 'p' -Layer ntfs -TrusteeBySid $script:trustees
        $r.grant.effect | Should -Be 'deny'
        $r.capability.extendedAttributes.capabilityId | Should -Be 'ntfs-deny-Modify'
    }

    It 'skips an inherited ACE unless asked to keep it, and marks a kept one' {
        ConvertTo-FsAceGrant -Ace (& $script:ace 0x13) -NodeId 'n' -NodePath 'p' -Layer ntfs -TrusteeBySid $script:trustees | Should -BeNullOrEmpty
        $kept = ConvertTo-FsAceGrant -Ace (& $script:ace 0x13) -NodeId 'n' -NodePath 'p' -Layer ntfs -TrusteeBySid $script:trustees -KeepInherited $true
        $kept.grant.extendedAttributes.inheritedFromAbove | Should -BeTrue
    }

    It 'skips ignored trustees and trustees nobody resolved' {
        ConvertTo-FsAceGrant -Ace ([pscustomobject]@{ sid = 'S-1-3-0'; type = 'allowed'; flags = 0xb; mask = 0x10000000 }) -NodeId 'n' -NodePath 'p' -Layer ntfs -TrusteeBySid @{ 'S-1-3-0' = @{ id = 'x' } } | Should -BeNullOrEmpty
        ConvertTo-FsAceGrant -Ace ([pscustomobject]@{ sid = 'S-1-5-21-9'; type = 'allowed'; flags = 3; mask = 0x1f01ff }) -NodeId 'n' -NodePath 'p' -Layer ntfs -TrusteeBySid $script:trustees | Should -BeNullOrEmpty
    }

    It 'gives share ACEs the whole share, whatever their flags' {
        $r = ConvertTo-FsAceGrant -Ace ([pscustomobject]@{ sid = 'S-1-5-21-1-2-3-1105'; type = 'allowed'; mask = 0x1200a9 }) -NodeId 'n' -NodePath 'p' -Layer share -TrusteeBySid $script:trustees
        $r.grant.propagationScope | Should -Be 'selfAndDescendants'
        $r.capability.extendedAttributes.capabilityId | Should -Be 'share-Read'
    }
}

Describe 'Add-FsGrant' {
    It 'keeps one capability per id and the widest reach per (capability, trustee)' {
        $caps = @{}
        $grants = @{}
        $mk = { param($scope, $pid2 = 'u1') @{ capability = @{ id = 'c1' }; grant = @{ resourceId = 'c1'; principalId = $pid2; propagationScope = $scope } } }
        Add-FsGrant -Capabilities $caps -Grants $grants -Converted (& $mk 'self')
        Add-FsGrant -Capabilities $caps -Grants $grants -Converted (& $mk 'selfAndDescendants')
        Add-FsGrant -Capabilities $caps -Grants $grants -Converted (& $mk 'descendants')
        Add-FsGrant -Capabilities $caps -Grants $grants -Converted (& $mk 'self' 'u2')
        Add-FsGrant -Capabilities $caps -Grants $grants -Converted $null
        $caps.Count | Should -Be 1
        $grants.Count | Should -Be 2
        $grants['c1|u1'].propagationScope | Should -Be 'selfAndDescendants'
    }
}

Describe 'Resolve-FsTrustees' {
    It 'uses the directory where it can, stubs the rest, and ignores SYSTEM' {
        $m = @{ 'S-1-5-21-1-2-3-1105' = @{ id = 'u1'; kind = 'principal'; type = 'User' }; 'S-1-5-21-1-2-3-2101' = @{ id = 'g1'; kind = 'resource'; type = 'Group' } }
        $r = Resolve-FsTrustees -Sids @('s-1-5-21-1-2-3-1105', 'S-1-5-21-1-2-3-2101', 'S-1-1-0', 'S-1-5-21-1-2-3-1999', 'S-1-5-18', 'S-1-1-0') -DirectoryMatches $m -HostName 'FS01'
        $r.bySid['S-1-5-21-1-2-3-1105'].id | Should -Be 'u1'
        $r.bySid['S-1-5-21-1-2-3-1105'].principalType | Should -Be 'User'
        $r.bySid['S-1-5-21-1-2-3-2101'].principalType | Should -Be 'Group'
        $r.bySid.ContainsKey('S-1-5-18') | Should -BeFalse
        $r.groups.Count | Should -Be 1
        $r.groups[0].displayName | Should -Be 'Everyone'
        $r.groups[0].resourceType | Should -Be 'Group'
        $r.bySid['S-1-1-0'].id | Should -Be $r.groups[0].id
        $r.principals.Count | Should -Be 1
        $r.principals[0].displayName | Should -Be 'Unresolved account (S-1-5-21-1-2-3-1999)'
        $r.principals[0].extendedAttributes.orphanedSid | Should -BeTrue
    }

    It 'derives stub ids from the server and the SID, stable across runs and case' {
        $a = (New-FsTrusteeStub -Sid 'S-1-1-0' -HostName 'FS01').record.id
        $a | Should -Be (New-FsTrusteeStub -Sid 's-1-1-0' -HostName 'fs01').record.id
        $a | Should -Not -Be (New-FsTrusteeStub -Sid 'S-1-1-0' -HostName 'fs02').record.id
    }
}
