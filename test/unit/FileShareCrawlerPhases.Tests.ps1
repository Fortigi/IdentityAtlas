#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for tools/crawlers/fileshare/FileShareCrawler.Functions.ps1 and
    FileShareCrawler.Phases.ps1.

.DESCRIPTION
    The SMB tools (Invoke-FsSmbTool) answer from the canned server in
    Test-FileShareFixtures.ps1, and the ingest send (Invoke-CrawlerIngestBatch /
    Invoke-IngestAPI) is captured; settings, the walk, SID resolution and the model
    run for real. The orchestration tests assert WHICH scopes are sent and what is
    in them, because a full-sync batch built from a half-read server deletes rows.

.USAGE
    Invoke-Pester -Path test/unit/FileShareCrawlerPhases.Tests.ps1 -Output Detailed
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $crawler = Join-Path $script:repoRoot 'tools' 'crawlers' 'fileshare'
    $ApiBaseUrl = 'http://test/api'
    $ApiKey = 'k'
    $JobId = 0
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'Invoke-CrawlerIngest.ps1')
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'Get-CapabilityId.ps1')
    . (Join-Path $crawler 'FileShareCrawler.Parse.ps1')
    . (Join-Path $crawler 'FileShareCrawler.Transform.ps1')
    . (Join-Path $crawler 'FileShareCrawler.Functions.ps1')
    . (Join-Path $crawler 'FileShareCrawler.Activity.ps1')
    . (Join-Path $crawler 'FileShareCrawler.Phases.ps1')
    . (Join-Path $crawler 'Test-FileShareFixtures.ps1')

    $script:settings = { param($extra = @{}) $c = [pscustomobject](@{ host = 'fs01.corp.local' } + $extra); ConvertTo-FsSettings -Cfg $c }
}

Describe 'ConvertTo-FsSettings' {
    It 'applies the defaults: NETLOGON/SYSVOL/print$ excluded, depth 4, 5000 folders, directory from the host' {
        $s = & $script:settings
        $s.excludeShares | Should -Be @('NETLOGON', 'SYSVOL', 'print$')
        $s.maxDepth | Should -Be 4
        $s.maxFolders | Should -Be 5000
        $s.directoryBaseDn | Should -Be 'dc=corp,dc=local'
        $s.includeHidden | Should -BeFalse
        $s.requestedMode | Should -Be 'full'
        $s.usageShare | Should -Be ''
        $s.usageDays | Should -Be 35
    }

    It 'takes the usage share (trimmed) and the number of days to read' {
        $s = & $script:settings @{ usageShare = ' IAUsage$ '; usageDays = 7 }
        $s.usageShare | Should -Be 'IAUsage$'
        $s.usageDays | Should -Be 7
    }

    It 'keeps an explicit empty exclusion list, the limits and upper-cases excluded SIDs' {
        $s = & $script:settings @{ excludeShares = @(); maxDepth = 1; maxFolders = 7; excludeTrusteeSids = @(' s-1-5-21-1 ', ''); includeHiddenShares = $true; _syncMode = 'delta' }
        $s.excludeShares.Count | Should -Be 0
        $s.maxDepth | Should -Be 1
        $s.maxFolders | Should -Be 7
        $s.excludeSids | Should -Be @('S-1-5-21-1')
        $s.includeHidden | Should -BeTrue
        $s.requestedMode | Should -Be 'delta'
    }

    It 'throws without a host' {
        { ConvertTo-FsSettings -Cfg ([pscustomobject]@{ host = ' ' }) } | Should -Throw '*host*'
    }
}

Describe 'Get-FsDirectoryBaseDn / Split-FsUserName / Select-FsShares' {
    It 'prefers a configured DN, normalised; derives one from a host name; none from an address' {
        Get-FsDirectoryBaseDn -HostName 'x' -Configured ' DC=Corp , DC=Local ' | Should -Be 'dc=corp,dc=local'
        Get-FsDirectoryBaseDn -HostName 'LAB-DC-01.lab.identityatlas.io' | Should -Be 'dc=lab,dc=identityatlas,dc=io'
        Get-FsDirectoryBaseDn -HostName '10.12.0.157' | Should -BeNullOrEmpty
        Get-FsDirectoryBaseDn -HostName 'fs01' | Should -BeNullOrEmpty
    }

    It 'splits DOMAIN\user and leaves a UPN whole' {
        $a = Split-FsUserName -UserName 'LAB\svc-fs' -Domain 'IGNORED'
        $a.domain | Should -Be 'LAB'
        $a.user | Should -Be 'svc-fs'
        $b = Split-FsUserName -UserName 'svc-fs@lab.local' -Domain ' LAB '
        $b.domain | Should -Be 'LAB'
        $b.user | Should -Be 'svc-fs@lab.local'
    }

    It 'selects by include list first, then exclusions and hidden shares' {
        $shares = @('Finance', 'HR', 'NETLOGON', 'Hidden$') | ForEach-Object { [pscustomobject]@{ name = $_ } }
        (Select-FsShares -Shares $shares -Include @('Hidden$', 'HR')).name | Should -Be @('HR', 'Hidden$')
        (Select-FsShares -Shares $shares -Exclude @('NETLOGON')).name | Should -Be @('Finance', 'HR')
        (Select-FsShares -Shares $shares -Exclude @('NETLOGON') -IncludeHidden $true).name | Should -Be @('Finance', 'HR', 'Hidden$')
    }
}

Describe 'SMB wrappers' {
    It 'passes the credential as a file, never on the command line' {
        Mock Invoke-FsSmbTool { @{ lines = @('Disk|A|'); exitCode = 0 } }
        Get-FsShareList -HostName 'fs01' -AuthFile '/tmp/auth' | Out-Null
        Should -Invoke Invoke-FsSmbTool -Times 1 -Exactly -ParameterFilter { $Tool -eq 'smbclient' -and ($Arguments -join ' ') -eq '-L fs01 -A /tmp/auth -g' }
    }

    It 'throws when listing fails and returns nothing usable' {
        Mock Invoke-FsSmbTool { @{ lines = @('session setup failed: NT_STATUS_LOGON_FAILURE'); exitCode = 1 } }
        { Get-FsShareList -HostName 'fs01' -AuthFile 'a' } | Should -Throw '*NT_STATUS_LOGON_FAILURE*'
    }

    It 'returns null for an unreadable ACL, listing or share info' {
        Mock Invoke-FsSmbTool { @{ lines = @('NT_STATUS_ACCESS_DENIED'); exitCode = 1 } }
        Get-FsFolderAcl -HostName 'h' -AuthFile 'a' -Share 'S' -RelativePath 'x' | Should -BeNullOrEmpty
        Get-FsSubfolders -HostName 'h' -AuthFile 'a' -Share 'S' | Should -BeNullOrEmpty
        Get-FsShareInfo -HostName 'h' -AuthFile 'a' -Share 'S' | Should -BeNullOrEmpty
    }

    It 'asks smbcacls for the share root as / and gives smbclient the folder as its own -D argument' {
        Mock Invoke-FsSmbTool { @{ lines = @(); exitCode = 0 } }
        Get-FsFolderAcl -HostName 'h' -AuthFile 'a' -Share 'S' | Out-Null
        Should -Invoke Invoke-FsSmbTool -ParameterFilter { $Tool -eq 'smbcacls' -and $Arguments[1] -eq '/' -and $Arguments[-1] -eq '--numeric' }
        Get-FsSubfolders -HostName 'h' -AuthFile 'a' -Share 'S' -RelativePath 'Q1 Plans' | Out-Null
        Should -Invoke Invoke-FsSmbTool -Times 1 -Exactly -ParameterFilter { $Tool -eq 'smbclient' -and ($Arguments -join '|') -eq '//h/S|-A|a|-D|Q1 Plans|-c|ls' }
        Get-FsSubfolders -HostName 'h' -AuthFile 'a' -Share 'S' | Out-Null
        Should -Invoke Invoke-FsSmbTool -Times 1 -Exactly -ParameterFilter { $Tool -eq 'smbclient' -and ($Arguments -join '|') -eq '//h/S|-A|a|-c|ls' }
    }

    It 'never puts a folder name into the smbclient command string, even one that holds smbclient commands' {
        Mock Invoke-FsSmbTool { @{ lines = @(); exitCode = 0 } }
        $evil = 'x;lcd ..;put .builtin-worker-key k.txt'
        Get-FsSubfolders -HostName 'h' -AuthFile 'a' -Share 'S' -RelativePath "Dept/$evil" | Out-Null
        Should -Invoke Invoke-FsSmbTool -Times 1 -Exactly -ParameterFilter {
            $c = [array]::IndexOf($Arguments, '-c'); $d = [array]::IndexOf($Arguments, '-D')
            $Arguments[$c + 1] -eq 'ls' -and $Arguments[$d + 1] -eq "Dept/$evil" -and $Arguments.Count -eq 7
        }
    }

    It 'does not call rpcclient for a share whose name could end its command string' {
        Mock Invoke-FsSmbTool { @{ lines = @('netname: S'); exitCode = 0 } }
        foreach ($bad in @('A;netsharedel B', 'A"B', "A`nB")) {
            Get-FsShareInfo -HostName 'h' -AuthFile 'a' -Share $bad -WarningAction SilentlyContinue | Should -BeNullOrEmpty
        }
        Should -Invoke Invoke-FsSmbTool -Times 0 -Exactly
        Get-FsShareInfo -HostName 'h' -AuthFile 'a' -Share 'Finance $' | Out-Null
        Should -Invoke Invoke-FsSmbTool -Times 1 -Exactly -ParameterFilter { $Tool -eq 'rpcclient' -and $Arguments[-1] -eq 'netsharegetinfo "Finance $" 502' }
    }

    It 'Test-FsSafeCommandArgument accepts ordinary names and refuses separators, quotes and line breaks' {
        Test-FsSafeCommandArgument 'Q1 Plans (2026) & co' | Should -BeTrue
        Test-FsSafeCommandArgument '' | Should -BeTrue
        Test-FsSafeCommandArgument 'a;b' | Should -BeFalse
        Test-FsSafeCommandArgument 'a"b' | Should -BeFalse
        Test-FsSafeCommandArgument "a`rb" | Should -BeFalse
    }

    It 'turns the config password into a read-only credential, and refuses an empty one' {
        $c = New-FsCredential -UserName 'svc' -Cfg @{ password = 'p w!' }
        $c.UserName | Should -Be 'svc'
        $c.GetNetworkCredential().Password | Should -Be 'p w!'
        $c.Password.IsReadOnly() | Should -BeTrue
        { New-FsCredential -UserName 'svc' -Cfg @{ password = '' } } | Should -Throw '*password is required*'
    }

    It 'writes an auth file with the credential and the domain' {
        $p = New-FsAuthFile -Credential (New-FsCredential -UserName 'u' -Cfg @{ password = 'p w' }) -Domain 'LAB'
        try { Get-Content $p | Should -Be @('username=u', 'password=p w', 'domain=LAB') }
        finally { Remove-Item $p }
    }
}

Describe 'Get-FsDirectoryMatches' {
    It 'asks in chunks and merges the answers' {
        Mock Invoke-IngestAPI { @{ directoryLinked = $true; matches = [pscustomobject]@{ ($Body.sids[0]) = [pscustomobject]@{ id = "id-$($Body.sids[0])"; kind = 'principal'; type = 'User' } } } }
        $r = Get-FsDirectoryMatches -SystemId 5 -Sids @('S-1-1', 'S-1-2', 'S-1-3') -ChunkSize 2
        Should -Invoke Invoke-IngestAPI -Times 2 -Exactly -ParameterFilter { $Endpoint -eq 'ingest/directory-sids' -and $Body.systemId -eq 5 }
        $r.linked | Should -BeTrue
        $r.matches.Keys | Sort-Object | Should -Be @('S-1-1', 'S-1-3')
        $r.matches['S-1-3'].id | Should -Be 'id-S-1-3'
    }

    It 'reports an unlinked directory and stops asking' {
        Mock Invoke-IngestAPI { @{ directoryLinked = $false; matches = [pscustomobject]@{} } }
        $r = Get-FsDirectoryMatches -SystemId 5 -Sids @('S-1-1', 'S-1-2') -ChunkSize 1
        $r.linked | Should -BeFalse
        Should -Invoke Invoke-IngestAPI -Times 1 -Exactly
    }
}

Describe 'Invoke-FsSyncPhases against the fixture server' {
    BeforeAll {
        $script:sent = [System.Collections.Generic.List[object]]::new()
        Mock Invoke-FsSmbTool { Get-FsFixtureToolOutput -Tool $Tool -Arguments $Arguments }
        Mock Update-CrawlerProgress {}
        Mock Invoke-CrawlerIngestBatch { $script:sent.Add(@{ endpoint = $Endpoint; scope = $Scope; records = @($Records); mode = $SyncMode }) }
        Mock Get-FsDirectoryMatches { @{ linked = $true; matches = (Get-FsFixtureDirectory) } }
        $s = & $script:settings @{ excludeTrusteeSids = @($script:FsFixtureSid.crawler) }
        $script:model = Invoke-FsSyncPhases -SystemId 9 -Settings $s -AuthFile 'a' 6>$null
        $script:batch = { param($endpoint, $key, $value) $script:sent | Where-Object { $_.endpoint -eq $endpoint -and $_.scope[$key] -eq $value } }
        $script:node = { param($unc) Get-FsNodeId -UncPath $unc }
    }

    It 'reads the server, the two selected shares and every folder below them' {
        ($script:model.nodes | ForEach-Object { $_.externalId }) | Should -Be @('\\fs01.corp.local', '\\fs01.corp.local\Finance', '\\fs01.corp.local\Finance\Budgets', '\\fs01.corp.local\Finance\Payroll', '\\fs01.corp.local\Finance\Budgets\2026', '\\fs01.corp.local\HR')
    }

    It 'blocks propagation into the folder whose inheritance is disabled, and only there' {
        $blocked = @($script:model.edges | Where-Object { -not $_.extendedAttributes.propagates })
        $blocked.Count | Should -Be 1
        $blocked[0].childResourceId | Should -Be (& $script:node '\\fs01.corp.local\Finance\Payroll')
        ($script:model.nodes | Where-Object externalId -eq '\\fs01.corp.local\Finance\Payroll').extendedAttributes.inheritanceDisabled | Should -BeTrue
    }

    It 'declares the root ACL including what it inherits from the volume, but nothing inherited below it' {
        $finance = & $script:node '\\fs01.corp.local\Finance'
        $rootCaps = @($script:model.capabilities | Where-Object { $_.extendedAttributes.targetNodeId -eq $finance -and $_.resourceType -eq 'NtfsPermission' })
        ($rootCaps.extendedAttributes.capabilityId | Sort-Object) | Should -Be @('ntfs-FullControl', 'ntfs-Modify', 'ntfs-ReadAndExecute')
        $y2026 = & $script:node '\\fs01.corp.local\Finance\Budgets\2026'
        @($script:model.capabilities | Where-Object { $_.extendedAttributes.targetNodeId -eq $y2026 }).Count | Should -Be 0
    }

    It 'writes the direct user grant, the deny and the deleted account on the folders that hold them' {
        $ids = Get-FsFixtureDirectory
        $bob = @($script:model.grants | Where-Object principalId -eq $ids[$script:FsFixtureSid.bob].id)
        $bob.Count | Should -Be 1
        $bob[0].principalType | Should -Be 'User'
        $deny = @($script:model.grants | Where-Object effect -eq 'deny')
        $deny.Count | Should -Be 1
        $deny[0].principalId | Should -Be $ids[$script:FsFixtureSid.carol].id
        $script:model.stubPrincipals.Count | Should -Be 1
        $script:model.stubPrincipals[0].extendedAttributes.objectSid | Should -Be $script:FsFixtureSid.deleted
    }

    It 'leaves out the excluded crawler account, SYSTEM and CREATOR OWNER' {
        $ids = Get-FsFixtureDirectory
        @($script:model.grants | Where-Object principalId -eq $ids[$script:FsFixtureSid.crawler].id).Count | Should -Be 0
        @($script:model.grants | Where-Object { $_.extendedAttributes.sid -in @('S-1-5-18', 'S-1-3-0') }).Count | Should -Be 0
    }

    It 'writes share permissions, with Everyone and Authenticated Users as well-known groups' {
        $share = @($script:model.capabilities | Where-Object resourceType -eq 'SharePermission')
        ($share.displayName | Sort-Object) | Should -Be @('Share Change @ \\fs01.corp.local\Finance', 'Share Change @ \\fs01.corp.local\HR', 'Share Full @ \\fs01.corp.local\Finance', 'Share Read @ \\fs01.corp.local\Finance')
        ($script:model.stubGroups.displayName | Sort-Object) | Should -Be @('Authenticated Users', 'Everyone')
    }

    It 'sends every scope it owns as a full sync, even when empty' {
        @($script:sent | Where-Object mode -ne 'full').Count | Should -Be 0
        foreach ($t in 'FileServer', 'FileShare', 'Folder', 'SharePermission', 'NtfsPermission', 'Group') {
            @(& $script:batch 'ingest/resources' 'resourceType' $t).Count | Should -Be 1 -Because "resources of type $t"
        }
        (& $script:batch 'ingest/resources' 'resourceType' 'Folder').records.Count | Should -Be 3
        (& $script:batch 'ingest/principals' 'principalType' 'User').records.Count | Should -Be 1
        (& $script:batch 'ingest/resource-relationships' 'relationshipType' 'Contains').records.Count | Should -Be 5
    }

    It 'sends each grant once, under the type of the capability it points at' {
        $share = (& $script:batch 'ingest/resource-assignments' 'resourceType' 'SharePermission').records
        $ntfs = (& $script:batch 'ingest/resource-assignments' 'resourceType' 'NtfsPermission').records
        $share.Count | Should -Be 4
        ($share.Count + $ntfs.Count) | Should -Be $script:model.grants.Count
        $shareCaps = @($script:model.capabilities | Where-Object resourceType -eq 'SharePermission').id
        @($ntfs | Where-Object { $shareCaps -contains $_.resourceId }).Count | Should -Be 0
    }
}

Describe 'Invoke-FsSyncPhases refusals' {
    BeforeEach {
        Mock Invoke-FsSmbTool { Get-FsFixtureToolOutput -Tool $Tool -Arguments $Arguments }
        Mock Update-CrawlerProgress {}
        Mock Invoke-CrawlerIngestBatch {}
    }

    It 'writes nothing and says what to do when no Active Directory is linked' {
        Mock Get-FsDirectoryMatches { @{ linked = $false; matches = @{} } }
        { Invoke-FsSyncPhases -SystemId 9 -Settings (& $script:settings) -AuthFile 'a' 6>$null } | Should -Throw '*Active Directory (LDAP) crawler first*'
        Should -Invoke Invoke-CrawlerIngestBatch -Times 0 -Exactly
    }

    It 'writes nothing when the folder limit cuts the read short' {
        Mock Get-FsDirectoryMatches { @{ linked = $true; matches = @{} } }
        { Invoke-FsSyncPhases -SystemId 9 -Settings (& $script:settings @{ maxFolders = 2 }) -AuthFile 'a' 6>$null } | Should -Throw '*maxFolders (2)*'
        Should -Invoke Invoke-CrawlerIngestBatch -Times 0 -Exactly
    }

    It 'reads no usage unless a usage share is set, and does when one is' {
        Mock Get-FsDirectoryMatches { @{ linked = $true; matches = (Get-FsFixtureDirectory) } }
        Mock Sync-FsUsage { @{} }
        $null = Invoke-FsSyncPhases -SystemId 9 -Settings (& $script:settings) -AuthFile 'a' 6>$null
        Should -Invoke Sync-FsUsage -Times 0 -Exactly
        $m = Invoke-FsSyncPhases -SystemId 9 -Settings (& $script:settings @{ usageShare = 'IAUsage$' }) -AuthFile 'a' 6>$null
        Should -Invoke Sync-FsUsage -Times 1 -Exactly -ParameterFilter { $SystemId -eq 9 -and $Settings.usageShare -eq 'IAUsage$' -and @($Nodes).Count -eq @($m.nodes).Count }
    }

    It 'reads only the share roots at depth 0' {
        Mock Get-FsDirectoryMatches { @{ linked = $true; matches = (Get-FsFixtureDirectory) } }
        $m = Invoke-FsSyncPhases -SystemId 9 -Settings (& $script:settings @{ maxDepth = 0 }) -AuthFile 'a' 6>$null
        @($m.nodes | Where-Object resourceType -eq 'Folder').Count | Should -Be 0
        @($m.nodes | Where-Object resourceType -eq 'FileShare').Count | Should -Be 2
    }
}

Describe 'Read-FsShare without rights' {
    It 'records the share, warns, and reads no folders when its permissions cannot be read' {
        Mock Invoke-FsSmbTool { @{ lines = @('NT_STATUS_ACCESS_DENIED'); exitCode = 1 } }
        Mock Update-CrawlerProgress {}
        $state = New-FsWalkState
        Read-FsShare -State $state -Share ([pscustomobject]@{ name = 'Locked'; comment = '' }) -Settings (& $script:settings) -AuthFile 'a' -ServerId 's'
        $state.nodes.Count | Should -Be 1
        $state.nodes[0].extendedAttributes.ntfsRead | Should -BeFalse
        $state.nodes[0].extendedAttributes.sharePermissionsRead | Should -BeFalse
        $state.acls.Count | Should -Be 0
        $state.warnings.Count | Should -Be 2
    }
}
