#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for tools/crawlers/fileshare/FileShareCrawler.Activity.ps1: the
    usage a file server exports to a share, turned into activity observations.

.DESCRIPTION
    The shaping functions run for real on small hand-made inputs. For the read and the
    write, the SMB tool and the ingest send are replaced; the tests assert WHICH files
    are fetched and WHICH scopes are sent, because a day sent empty erases that day.
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $crawler = Join-Path $script:repoRoot 'tools' 'crawlers' 'fileshare'
    $ApiBaseUrl = 'http://test/api'
    $ApiKey = 'k'
    $JobId = 0
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'Invoke-CrawlerIngest.ps1')
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'Get-CapabilityId.ps1')
    foreach ($part in 'Parse', 'Transform', 'Functions', 'Activity') { . (Join-Path $crawler "FileShareCrawler.$part.ps1") }

    $script:h = 'fs01.corp.local'
    $script:tessa = 'S-1-5-21-1-1001'
    $script:ghost = 'S-1-5-21-1-4040'
    $script:nodes = @(
        New-FsNodeRecord -UncPath "\\$script:h\Finance" -ResourceType 'FileShare'
        New-FsNodeRecord -UncPath "\\$script:h\Finance\Invoices" -ResourceType 'Folder'
        New-FsNodeRecord -UncPath "\\$script:h\HR" -ResourceType 'FileShare'
    )
    $script:map = Get-FsUsageNodeMap -Nodes $script:nodes
    $script:id = { param($unc) Get-FsNodeId -UncPath $unc }
    $script:matches = @{ $script:tessa = @{ id = '11111111-1111-1111-1111-111111111111'; kind = 'principal'; type = 'User' }
                         'S-1-5-21-1-2000' = @{ id = '22222222-2222-2222-2222-222222222222'; kind = 'resource'; type = 'Group' } }
    function script:New-UsageRow([string]$Folder = 'Invoices', [string]$Activity = 'Write', [int]$Count = 1, [string]$Sid = $script:tessa, [string]$Account = 'tessa',
        [string]$Share = 'Finance', [string]$Outcome = 'Success', [string]$First = '2026-12-15T09:00:00Z', [string]$Last = '2026-12-15T09:00:00Z') {
        [pscustomobject]@{ date = '2026-12-15'; sid = $Sid; account = $Account; share = $Share; folder = $Folder; activity = $Activity; outcome = $Outcome; count = "$Count"; first = $First; last = $Last }
    }
    $script:convert = { param($rows) ConvertTo-FsUsageObservations -Rows $rows -Day '2026-12-15' -NodeMap $script:map -DirectoryMatches $script:matches -HostName $script:h -MeasuredAt '2026-12-16T02:00:00.0000000Z' }
}

Describe 'Select-FsUsageDays' {
    It 'keeps the day files of the last days, today included, oldest first' {
        $names = @('usage-2026-12-16.csv', 'coverage.json', 'usage-2026-12-14.csv', 'usage-2026-12-13.csv', 'state.json', 'usage-2026-12-15.csv')
        $r = Select-FsUsageDays -Names $names -Now ([datetime]'2026-12-16T10:00:00Z') -Days 3
        $r | Should -Be @('2026-12-14', '2026-12-15', '2026-12-16')
    }
    It 'ignores names that only look like a day file' {
        $names = @('usage-2026-12-16.csv.bak', 'old-usage-2026-12-16.csv', 'usage-2026-12-1.csv', 'USAGE-2026-12-16.CSV')
        $r = Select-FsUsageDays -Names $names -Now ([datetime]'2026-12-16T10:00:00Z') -Days 30
        $r | Should -Be @('2026-12-16')
    }
    It 'gives an empty list, not nothing, when there is no day file' {
        $r = Select-FsUsageDays -Names @('coverage.json') -Now ([datetime]'2026-12-16T10:00:00Z')
        , $r | Should -BeOfType [array]
        $r.Count | Should -Be 0
    }
}

Describe 'Resolve-FsUsageNode' {
    It 'finds <Folder> on <Share> at <Expected>' -ForEach @(
        @{ Share = 'Finance'; Folder = 'Invoices'; Expected = '\\fs01.corp.local\Finance\Invoices' }
        @{ Share = 'finance'; Folder = 'INVOICES'; Expected = '\\fs01.corp.local\Finance\Invoices' }          # case does not matter
        @{ Share = 'Finance'; Folder = 'Invoices\2026\Q4'; Expected = '\\fs01.corp.local\Finance\Invoices' }   # deeper than was read
        @{ Share = 'Finance'; Folder = 'Budgets\2025'; Expected = '\\fs01.corp.local\Finance' }                # no folder read: the share
        @{ Share = 'Finance'; Folder = ''; Expected = '\\fs01.corp.local\Finance' }
        @{ Share = 'HR'; Folder = 'Payroll/2026'; Expected = '\\fs01.corp.local\HR' }                          # forward slashes too
    ) {
        Resolve-FsUsageNode -NodeMap $script:map -HostName $script:h -Share $Share -Folder $Folder | Should -Be (& $script:id $Expected)
    }
    It 'gives nothing for a share that was not read' {
        Resolve-FsUsageNode -NodeMap $script:map -HostName $script:h -Share 'Legal' -Folder 'Contracts' | Should -BeNullOrEmpty
    }
}

Describe 'Get-FsUsageActor' {
    It 'points at the directory account when the SID is one (whatever its case)' {
        $a = Get-FsUsageActor -Row (New-UsageRow -Sid $script:tessa.ToLowerInvariant()) -DirectoryMatches $script:matches
        $a.principalId | Should -Be '11111111-1111-1111-1111-111111111111'
        $a.ContainsKey('actorRef') | Should -BeFalse
    }
    It 'keeps the logged name when the directory does not know the SID' {
        $a = Get-FsUsageActor -Row (New-UsageRow -Sid $script:ghost -Account 'old.account') -DirectoryMatches $script:matches
        $a.actorRef | Should -Be 'old.account'
        $a.ContainsKey('principalId') | Should -BeFalse
    }
    It 'does not point at a group: only an account can have used a file' {
        (Get-FsUsageActor -Row (New-UsageRow -Sid 'S-1-5-21-1-2000' -Account 'grp') -DirectoryMatches $script:matches).actorRef | Should -Be 'grp'
    }
    It 'falls back on the SID when no name was logged' {
        (Get-FsUsageActor -Row (New-UsageRow -Sid $script:ghost -Account '')).actorRef | Should -Be $script:ghost
    }
}

Describe 'ConvertTo-FsUsageObservations' {
    It 'turns a row into one counted observation for that day' {
        $r = & $script:convert @(New-UsageRow -Count 3 -First '2026-12-15T09:00:00Z' -Last '2026-12-15T16:30:00Z')
        $r.skipped | Should -Be 0
        $r.records.Count | Should -Be 1
        $o = $r.records[0]
        $o.principalId | Should -Be '11111111-1111-1111-1111-111111111111'
        $o.resourceId | Should -Be (& $script:id '\\fs01.corp.local\Finance\Invoices')
        $o.activityType | Should -Be 'Write'
        $o.outcome | Should -Be 'Success'
        $o.observationKind | Should -Be 'Events'
        $o.eventCount | Should -Be 3
        $o.periodStart | Should -Be '2026-12-15T00:00:00.0000000Z'
        $o.periodEnd | Should -Be '2026-12-16T00:00:00.0000000Z'
        $o.firstObservedAt | Should -Be '2026-12-15T09:00:00Z'
        $o.lastObservedAt | Should -Be '2026-12-15T16:30:00Z'
        $o.measuredAt | Should -Be '2026-12-16T02:00:00.0000000Z'
        $o.activityDetail.folders | Should -Be @('Invoices')
        $o.activityDetail.folderCount | Should -Be 1
        $o.ContainsKey('folders') | Should -BeFalse
    }
    It 'adds up the folders that land on one node, with the earliest first and the latest last time' {
        $r = & $script:convert @(
            New-UsageRow -Folder 'Invoices\2026' -Count 2 -First '2026-12-15T10:00:00Z' -Last '2026-12-15T11:00:00Z'
            New-UsageRow -Folder 'Invoices\2025' -Count 5 -First '2026-12-15T08:00:00Z' -Last '2026-12-15T09:00:00Z'
            New-UsageRow -Folder 'Invoices' -Count 1 -First '2026-12-15T12:00:00Z' -Last '2026-12-15T13:00:00Z')
        $r.records.Count | Should -Be 1
        $r.records[0].eventCount | Should -Be 8
        $r.records[0].firstObservedAt | Should -Be '2026-12-15T08:00:00Z'
        $r.records[0].lastObservedAt | Should -Be '2026-12-15T13:00:00Z'
        $r.records[0].activityDetail.folders | Should -Be @('Invoices', 'Invoices\2025', 'Invoices\2026')
        $r.records[0].activityDetail.folderCount | Should -Be 3
    }
    It 'keeps apart what differs in <Name>' -ForEach @(
        @{ Name = 'activity'; Other = @{ Activity = 'Read' } }
        @{ Name = 'outcome'; Other = @{ Outcome = 'Failure' } }
        @{ Name = 'account'; Other = @{ Sid = 'S-1-5-21-1-4040'; Account = 'old.account' } }
        @{ Name = 'node'; Other = @{ Folder = 'Budgets' } }
    ) {
        (& $script:convert @((New-UsageRow), (New-UsageRow @Other))).records.Count | Should -Be 2
    }
    It 'leaves out and counts the rows of a share that was not read' {
        $r = & $script:convert @((New-UsageRow -Share 'Legal'), (New-UsageRow -Share 'Legal' -Folder 'x'), (New-UsageRow))
        $r.skipped | Should -Be 2
        $r.records.Count | Should -Be 1
    }
    It 'lists at most 25 folders but says how many there were' {
        $r = & $script:convert @(1..30 | ForEach-Object { New-UsageRow -Folder ('Invoices\{0:d2}' -f $_) })
        $r.records[0].activityDetail.folders.Count | Should -Be 25
        $r.records[0].activityDetail.folderCount | Should -Be 30
        $r.records[0].eventCount | Should -Be 30
    }
    It 'gives no records for a day without rows' {
        $r = & $script:convert @()
        $r.records.Count | Should -Be 0
        $r.skipped | Should -Be 0
    }
}

Describe 'ConvertTo-FsUsageCoverage' {
    BeforeAll {
        $script:coverage = { param($extra = @{})
            $c = @{ auditingSince = '2026-12-15T15:11:00Z'; exportedThrough = '2026-12-16T11:40:45Z'
                    shares = @('Finance', 'Legal', 'HR'); activities = @('Read', 'Write'); gaps = [pscustomobject]@{}; note = 'Counted from file auditing.' }
            foreach ($k in $extra.Keys) { $c[$k] = $extra[$k] }
            [pscustomobject]$c }
    }
    It 'gives a row per share that was read and per activity, for the audited window' {
        $rows = ConvertTo-FsUsageCoverage -Coverage (& $script:coverage) -NodeMap $script:map -HostName $script:h
        $rows.Count | Should -Be 4
        ($rows | ForEach-Object { "$($_.resourceId)|$($_.activityType)" }) | Should -Be @(
            "$(& $script:id '\\fs01.corp.local\Finance')|Read", "$(& $script:id '\\fs01.corp.local\Finance')|Write",
            "$(& $script:id '\\fs01.corp.local\HR')|Read", "$(& $script:id '\\fs01.corp.local\HR')|Write")
        $rows[0].observationKind | Should -Be 'Events'
        $rows[0].coveredFrom | Should -Be '2026-12-15T15:11:00.0000000Z'
        $rows[0].coveredTo | Should -Be '2026-12-16T11:40:45.0000000Z'
        $rows[0].actorsKnown | Should -BeTrue
        $rows[0].note | Should -Be 'Counted from file auditing.'
    }
    It 'says in the note how many gaps the log had' {
        $gaps = [pscustomobject]@{ '2026-12-15T20:00:00Z' = 'lost'; '2026-12-16T03:00:00Z' = 'lost' }
        $rows = ConvertTo-FsUsageCoverage -Coverage (& $script:coverage @{ gaps = $gaps }) -NodeMap $script:map -HostName $script:h
        $rows[0].note | Should -Be '2 gap(s) where the audit log overflowed before it was read. Counted from file auditing.'
    }
    It 'cuts a note that is too long for the column' {
        $rows = ConvertTo-FsUsageCoverage -Coverage (& $script:coverage @{ note = 'x' * 1500 }) -NodeMap $script:map -HostName $script:h
        $rows[0].note.Length | Should -Be 1000
    }
    It 'claims nothing without <Missing>' -ForEach @(
        @{ Missing = 'auditingSince' }, @{ Missing = 'exportedThrough' }, @{ Missing = 'activities' }
    ) {
        $c = & $script:coverage
        $c.$Missing = $null
        (ConvertTo-FsUsageCoverage -Coverage $c -NodeMap $script:map -HostName $script:h).Count | Should -Be 0
    }
    It 'claims nothing without a coverage file' {
        (ConvertTo-FsUsageCoverage -Coverage $null -NodeMap $script:map -HostName $script:h).Count | Should -Be 0
    }
}

Describe 'reading the usage share' {
    BeforeAll {
        $script:settings = @{ host = $script:h; usageShare = 'IAUsage$'; usageDays = 2 }
        $script:listing = @(
            '  .                                   D        0  Wed Dec 16 12:40:07 2026',
            '  coverage.json                       A     1614  Wed Dec 16 12:40:07 2026',
            '  state.json                          A      185  Wed Dec 16 12:40:07 2026',
            '  usage-2026-12-14.csv                A      100  Mon Dec 14 12:40:07 2026',
            '  usage-2026-12-15.csv                A      100  Tue Dec 15 12:40:07 2026',
            '  usage-2026-12-16.csv                A     6232  Wed Dec 16 10:38:56 2026')
    }

    It 'lists the files of the share' {
        Mock Invoke-FsSmbTool { @{ lines = $script:listing; exitCode = 0 } }
        $r = Get-FsUsageFileNames -HostName $script:h -AuthFile 'a' -Share 'IAUsage$'
        $r | Should -Be @('coverage.json', 'state.json', 'usage-2026-12-14.csv', 'usage-2026-12-15.csv', 'usage-2026-12-16.csv')
        Should -Invoke Invoke-FsSmbTool -Times 1 -Exactly -ParameterFilter { $Tool -eq 'smbclient' -and $Arguments[0] -eq '//fs01.corp.local/IAUsage$' -and $Arguments[-1] -eq 'ls' }
    }
    It 'gives nothing, not an empty list, when the share cannot be listed' {
        Mock Invoke-FsSmbTool { @{ lines = @('NT_STATUS_ACCESS_DENIED'); exitCode = 1 } }
        Get-FsUsageFileNames -HostName $script:h -AuthFile 'a' -Share 'IAUsage$' | Should -Be $null
    }
    It 'fetches a file into a temporary file, returns its text and removes the file' {
        Mock Invoke-FsSmbTool {
            $script:command = $Arguments[-1]
            $script:tmp = ($Arguments[-1] -replace '^get "usage-2026-12-16\.csv" "(.+)"$', '$1')
            Set-Content -LiteralPath $script:tmp -Value 'hello' -NoNewline
            @{ lines = @(); exitCode = 0 }
        }
        Get-FsUsageFile -HostName $script:h -AuthFile 'a' -Share 'IAUsage$' -Name 'usage-2026-12-16.csv' | Should -Be 'hello'
        $script:command | Should -Match '^get "usage-2026-12-16\.csv" ".+"$'
        Test-Path -LiteralPath $script:tmp | Should -BeFalse
    }
    It 'gives nothing when the file cannot be fetched' {
        Mock Invoke-FsSmbTool { @{ lines = @('NT_STATUS_OBJECT_NAME_NOT_FOUND'); exitCode = 1 } }
        Get-FsUsageFile -HostName $script:h -AuthFile 'a' -Share 'IAUsage$' -Name 'coverage.json' | Should -Be $null
    }
    It 'refuses <Name>: only the names it knows reach the command line' -ForEach @(
        @{ Name = 'state.json' }, @{ Name = 'usage-2026-12-16.csv"; put x "y' }, @{ Name = '..\coverage.json' }
    ) {
        Mock Invoke-FsSmbTool {}
        { Get-FsUsageFile -HostName $script:h -AuthFile 'a' -Share 'IAUsage$' -Name $Name } | Should -Throw '*Not a usage file*'
        Should -Invoke Invoke-FsSmbTool -Times 0 -Exactly
    }

    It 'reads the days inside the window and the coverage' {
        Mock Get-FsUsageFileNames { , @('coverage.json', 'state.json', 'usage-2026-12-14.csv', 'usage-2026-12-15.csv', 'usage-2026-12-16.csv') }
        Mock Get-FsUsageFile {
            if ($Name -eq 'coverage.json') { return '{ "note": "n" }' }
            "`"date`",`"sid`",`"count`"`n`"$($Name.Substring(6, 10))`",`"S-1`",`"2`""
        }
        $u = Read-FsUsage -Settings $script:settings -AuthFile 'a' -Now ([datetime]'2026-12-16T12:00:00Z')
        @($u.days.Keys) | Should -Be @('2026-12-15', '2026-12-16')
        $u.days['2026-12-15'].Count | Should -Be 1
        $u.days['2026-12-15'][0].date | Should -Be '2026-12-15'
        $u.days['2026-12-15'][0].count | Should -Be '2'
        $u.coverage.note | Should -Be 'n'
        Should -Invoke Get-FsUsageFile -Times 0 -Exactly -ParameterFilter { $Name -eq 'usage-2026-12-14.csv' -or $Name -eq 'state.json' }
    }
    It 'leaves out a day it could not fetch instead of reading it as empty' {
        Mock Get-FsUsageFileNames { , @('usage-2026-12-15.csv', 'usage-2026-12-16.csv') }
        Mock Get-FsUsageFile { if ($Name -eq 'usage-2026-12-15.csv') { return $null }; "`"date`"`n`"2026-12-16`"" }
        $u = Read-FsUsage -Settings $script:settings -AuthFile 'a' -Now ([datetime]'2026-12-16T12:00:00Z') 3>$null
        @($u.days.Keys) | Should -Be @('2026-12-16')
        $u.coverage | Should -Be $null
    }
    It 'reads a day file that holds only its header as a day without rows' {
        Mock Get-FsUsageFileNames { , @('usage-2026-12-16.csv') }
        Mock Get-FsUsageFile { '"date","sid"' }
        $u = Read-FsUsage -Settings $script:settings -AuthFile 'a' -Now ([datetime]'2026-12-16T12:00:00Z')
        @($u.days.Keys) | Should -Be @('2026-12-16')
        $u.days['2026-12-16'].Count | Should -Be 0
    }
    It 'stops with what to do when the share cannot be read' {
        Mock Get-FsUsageFileNames { $null }
        { Read-FsUsage -Settings $script:settings -AuthFile 'a' } | Should -Throw '*\\fs01.corp.local\IAUsage$ cannot be read*usageShare*'
    }
}

Describe 'Sync-FsUsage' {
    BeforeEach {
        $script:sent = [System.Collections.Generic.List[object]]::new()
        Mock Update-CrawlerProgress {}
        Mock Invoke-CrawlerIngestBatch { $script:sent.Add(@{ endpoint = $Endpoint; scope = $Scope; records = @($Records); mode = $SyncMode; systemId = $SystemId }) }
        Mock Get-FsDirectoryMatches { @{ linked = $true; matches = $script:matches } }
        $script:usageSettings = @{ host = $script:h; usageShare = 'IAUsage$'; usageDays = 35 }
        $script:coverageJson = [pscustomobject]@{ auditingSince = '2026-12-15T15:11:00Z'; exportedThrough = '2026-12-16T11:40:45Z'; shares = @('Finance'); activities = @('Read', 'Write'); note = 'n' }
    }

    It 'sends each day as a full sync of that day, then the coverage' {
        Mock Read-FsUsage { @{ days = [ordered]@{ '2026-12-15' = @((New-UsageRow), (New-UsageRow -Sid $script:ghost -Account 'old.account')); '2026-12-16' = @(New-UsageRow -Activity 'Read') }; coverage = $script:coverageJson } }
        $r = Sync-FsUsage -SystemId 9 -Settings $script:usageSettings -AuthFile 'a' -Nodes $script:nodes 6>$null
        $script:sent.Count | Should -Be 3
        ($script:sent | ForEach-Object { $_.endpoint }) | Should -Be @('ingest/activity-observations', 'ingest/activity-observations', 'ingest/activity-coverage')
        ($script:sent | ForEach-Object { $_.mode } | Select-Object -Unique) | Should -Be 'full'
        ($script:sent | ForEach-Object { $_.systemId } | Select-Object -Unique) | Should -Be 9
        $script:sent[0].scope.observationKind | Should -Be 'Events'
        $script:sent[0].scope.periodStart | Should -Be '2026-12-15T00:00:00.0000000Z'
        $script:sent[1].scope.periodStart | Should -Be '2026-12-16T00:00:00.0000000Z'
        $script:sent[0].records.Count | Should -Be 2
        $script:sent[0].records[0].principalId | Should -Be '11111111-1111-1111-1111-111111111111'
        $script:sent[0].records[1].actorRef | Should -Be 'old.account'
        $script:sent[2].scope.Keys | Should -Be @('observationKind')
        $script:sent[2].records.Count | Should -Be 2
        $r.days | Should -Be 2
        $r.rows | Should -Be 3
        $r.coverage | Should -Be 2
    }
    It 'asks the directory once, for the distinct SIDs of all days' {
        Mock Read-FsUsage { @{ days = [ordered]@{ '2026-12-15' = @((New-UsageRow), (New-UsageRow -Activity 'Read')); '2026-12-16' = @(New-UsageRow -Sid $script:ghost.ToLowerInvariant()) }; coverage = $null } }
        $null = Sync-FsUsage -SystemId 9 -Settings $script:usageSettings -AuthFile 'a' -Nodes $script:nodes 6>$null 3>$null
        Should -Invoke Get-FsDirectoryMatches -Times 1 -Exactly -ParameterFilter { $SystemId -eq 9 -and (@($Sids | Sort-Object) -join ',') -eq "$script:tessa,$script:ghost" }
    }
    It 'sends a day that became empty as an empty day, scoped to that day' {
        Mock Read-FsUsage { @{ days = [ordered]@{ '2026-12-15' = @() }; coverage = $script:coverageJson } }
        $null = Sync-FsUsage -SystemId 9 -Settings $script:usageSettings -AuthFile 'a' -Nodes $script:nodes 6>$null
        $script:sent[0].records.Count | Should -Be 0
        $script:sent[0].scope.periodStart | Should -Be '2026-12-15T00:00:00.0000000Z'
        Should -Invoke Get-FsDirectoryMatches -Times 0 -Exactly
    }
    It 'warns that not-used cannot be concluded when the share has no coverage, and still stores the usage' {
        Mock Read-FsUsage { @{ days = [ordered]@{ '2026-12-15' = @(New-UsageRow) }; coverage = $null } }
        $r = Sync-FsUsage -SystemId 9 -Settings $script:usageSettings -AuthFile 'a' -Nodes $script:nodes 6>$null 3>&1
        @($r | Where-Object { $_ -is [System.Management.Automation.WarningRecord] })[0].Message | Should -BeLike '*coverage.json*'
        $script:sent[0].records.Count | Should -Be 1
        $script:sent[1].endpoint | Should -Be 'ingest/activity-coverage'
        $script:sent[1].records.Count | Should -Be 0
    }
    It 'reports the rows of shares it does not read' {
        Mock Read-FsUsage { @{ days = [ordered]@{ '2026-12-15' = @((New-UsageRow -Share 'Legal'), (New-UsageRow)) }; coverage = $script:coverageJson } }
        $r = Sync-FsUsage -SystemId 9 -Settings $script:usageSettings -AuthFile 'a' -Nodes $script:nodes 6>$null
        $r.skipped | Should -Be 1
        $r.rows | Should -Be 1
    }
}
