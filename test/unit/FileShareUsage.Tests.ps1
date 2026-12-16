#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester tests for the pure part of the file-share usage lab
    (tools/crawlers/fileshare/dev/FileShareUsage.Functions.ps1): what a usage plan may hold,
    and how file audit events become counted usage rows.
#>

BeforeAll {
    $script:dev = Join-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) 'tools' 'crawlers' 'fileshare' 'dev'
    . (Join-Path $script:dev 'FileShareUsage.Functions.ps1')
    . (Join-Path $script:dev '..' '..' 'sharepoint' 'dev' 'SharePointLabUsage.Functions.ps1')

    $script:shares = @{ Finance = 'C:\Shares\Finance'; 'Home$' = 'C:\Shares\Home'; Deep = 'C:\Shares\Finance\Deep' }
    function script:New-Audit([string]$ObjectName = 'C:\Shares\Finance\Invoices\a.pdf', [long]$Mask = 0x2, [string]$Sid = 'S-1-5-21-1-1001', [string]$Account = 'tessa', [bool]$Failure = $false, [string]$Time = '2026-12-15T09:30:00Z') {
        [pscustomobject]@{ Time = [datetime]::Parse($Time).ToUniversalTime(); Sid = $Sid; Account = $Account; ObjectName = $ObjectName; AccessMask = $Mask; Failure = $Failure }
    }
    function script:New-Row([long]$Count, [string]$First, [string]$Last, [string]$Activity = 'Write', [string]$Folder = 'Invoices', [string]$Outcome = 'Success') {
        [pscustomobject]@{ date = '2026-12-15'; sid = 'S-1'; account = 'tessa'; share = 'Finance'; folder = $Folder; activity = $Activity; outcome = $Outcome; count = $Count; first = $First; last = $Last }
    }
    function script:New-FsPlan($Actions, [string]$Who = 'dept:FIN:0', $Idle = @(), $Everyone = @()) {
        [pscustomobject]@{ personas = @([pscustomobject]@{ who = $Who; actions = @($Actions) }); everyone = [pscustomobject]@{ actions = @($Everyone) }; idle = @($Idle) }
    }
    function script:New-FsAction([string]$Do, [string]$Share, [string]$Folder, $Chance = 1) {
        [pscustomobject]@{ do = $Do; share = $Share; folder = $Folder; chance = $Chance }
    }
}

Describe 'ConvertTo-FsUsageActivity' {
    It 'maps <Mask> to <Expected>' -ForEach @(
        @{ Mask = 0x1; Expected = @('Read') }
        @{ Mask = 0x2; Expected = @('Write') }
        @{ Mask = 0x4; Expected = @('Write') }
        @{ Mask = 0x6; Expected = @('Write') }
        @{ Mask = 0x20; Expected = @('Execute') }
        @{ Mask = 0x10000; Expected = @('Delete') }
        @{ Mask = 0x40; Expected = @('Delete') }
        @{ Mask = 0x40000; Expected = @('Administer') }
        @{ Mask = 0x80000; Expected = @('Administer') }
        @{ Mask = 0x3; Expected = @('Read', 'Write') }
        @{ Mask = 0x50001; Expected = @('Read', 'Delete', 'Administer') }
    ) {
        @(ConvertTo-FsUsageActivity -AccessMask $Mask) | Should -Be $Expected
    }
    It 'gives nothing for rights that are not use: <Mask>' -ForEach @(@{ Mask = 0x80 }, @{ Mask = 0x100 }, @{ Mask = 0x20000 }, @{ Mask = 0x100000 }, @{ Mask = 0x8 }, @{ Mask = 0x10 }) {
        @(ConvertTo-FsUsageActivity -AccessMask $Mask).Count | Should -Be 0
    }
}

Describe 'the activities the export says it counts' {
    It 'are exactly the ones an access mask can give' {
        @(ConvertTo-FsUsageActivity -AccessMask 0xFFFFFFFF) | Should -Be $script:FsUsageActivities
    }
}

Describe 'Split-FsUsagePath' {
    It 'gives the share and the folder below it, without the file name' {
        $p = Split-FsUsagePath -ObjectName 'C:\Shares\Finance\Budgets\2026\Budget.xlsx' -SharePaths $script:shares
        $p.Share | Should -Be 'Finance'
        $p.Folder | Should -Be 'Budgets\2026'
    }
    It 'gives an empty folder for a file in the share root' {
        (Split-FsUsagePath -ObjectName 'C:\Shares\Finance\a.txt' -SharePaths $script:shares).Folder | Should -Be ''
    }
    It 'picks the deepest share when shares nest' {
        $p = Split-FsUsagePath -ObjectName 'C:\Shares\Finance\Deep\x\a.txt' -SharePaths $script:shares
        $p.Share | Should -Be 'Deep'
        $p.Folder | Should -Be 'x'
    }
    It 'ignores case, and a share whose path is not the same as its name' {
        (Split-FsUsagePath -ObjectName 'c:\shares\HOME\dept-fin-0\notes.txt' -SharePaths $script:shares).Share | Should -Be 'Home$'
    }
    It 'takes the whole path as the folder when the object is a folder' {
        $p = Split-FsUsagePath -ObjectName 'C:\Shares\Finance\Budgets\2026' -SharePaths $script:shares -IsFolder
        $p.Share | Should -Be 'Finance'
        $p.Folder | Should -Be 'Budgets\2026'
    }
    It 'gives the share root itself as an empty folder, only when the object is a folder' {
        $p = Split-FsUsagePath -ObjectName 'C:\Shares\Finance' -SharePaths $script:shares -IsFolder
        $p.Share | Should -Be 'Finance'
        $p.Folder | Should -Be ''
        (Split-FsUsagePath -ObjectName 'c:\shares\finance\' -SharePaths $script:shares -IsFolder).Folder | Should -Be ''
    }
    It 'gives nothing outside every share, a look-alike folder included' {
        Split-FsUsagePath -ObjectName 'C:\Windows\a.txt' -SharePaths $script:shares | Should -BeNullOrEmpty
        Split-FsUsagePath -ObjectName 'C:\Shares\Finance2\a.txt' -SharePaths $script:shares | Should -BeNullOrEmpty
        Split-FsUsagePath -ObjectName 'C:\Shares\Finance' -SharePaths $script:shares | Should -BeNullOrEmpty
    }
}

Describe 'Test-FsUsageExcludedActor' {
    It 'leaves out <Name>' -ForEach @(
        @{ Name = 'the system'; Sid = 'S-1-5-18'; Account = 'SYSTEM' }
        @{ Name = 'local service'; Sid = 'S-1-5-19'; Account = 'LOCAL SERVICE' }
        @{ Name = 'network service'; Sid = 'S-1-5-20'; Account = 'NETWORK SERVICE' }
        @{ Name = 'a computer account'; Sid = 'S-1-5-21-1-1000'; Account = 'LAB-DC-01$' }
        @{ Name = 'a named account'; Sid = 'S-1-5-21-1-3145'; Account = 'svc-fileshare-reader' }
        @{ Name = 'an event without an actor'; Sid = ''; Account = 'x' }
    ) {
        Test-FsUsageExcludedActor -Sid $Sid -Account $Account -ExcludeSids 'S-1-5-21-1-3145' | Should -BeTrue
    }
    It 'keeps an ordinary account' {
        Test-FsUsageExcludedActor -Sid 'S-1-5-21-1-1001' -Account 'tessa' -ExcludeSids 'S-1-5-21-1-3145' | Should -BeFalse
    }
}

Describe 'ConvertTo-FsUsageRows' {
    It 'turns one event into one row with the day, the place and the moment' {
        $rows = @(ConvertTo-FsUsageRows -AuditEvent (New-Audit) -SharePaths $script:shares)
        $rows.Count | Should -Be 1
        $r = $rows[0]
        $r.date | Should -Be '2026-12-15'
        $r.sid | Should -Be 'S-1-5-21-1-1001'
        $r.account | Should -Be 'tessa'
        $r.share | Should -Be 'Finance'
        $r.folder | Should -Be 'Invoices'
        $r.activity | Should -Be 'Write'
        $r.outcome | Should -Be 'Success'
        $r.count | Should -Be 1
        $r.first | Should -Be '2026-12-15T09:30:00Z'
        $r.last | Should -Be '2026-12-15T09:30:00Z'
    }
    It 'marks a refused access as a failure' {
        @(ConvertTo-FsUsageRows -AuditEvent (New-Audit -Failure $true) -SharePaths $script:shares)[0].outcome | Should -Be 'Failure'
    }
    It 'gives one row per activity type in the mask' {
        @(ConvertTo-FsUsageRows -AuditEvent (New-Audit -Mask 0x10003) -SharePaths $script:shares).activity | Should -Be @('Read', 'Write', 'Delete')
    }
    It 'counts a file added to a folder as a write in that folder' {
        $e = New-Audit -ObjectName 'C:\Shares\Finance\Invoices' -Mask 0x2
        $e | Add-Member IsFolder $true
        $rows = @(ConvertTo-FsUsageRows -AuditEvent $e -SharePaths $script:shares)
        $rows.Count | Should -Be 1
        $rows[0].folder | Should -Be 'Invoices'
        $rows[0].activity | Should -Be 'Write'
    }
    It 'does not count listing or traversing a folder, but keeps what else the mask holds' {
        $e = New-Audit -ObjectName 'C:\Shares\Finance\Invoices' -Mask 0x63
        $e | Add-Member IsFolder $true
        @(ConvertTo-FsUsageRows -AuditEvent $e -SharePaths $script:shares).activity | Should -Be @('Write', 'Delete')
        $e.AccessMask = 0x21
        @(ConvertTo-FsUsageRows -AuditEvent $e -SharePaths $script:shares).Count | Should -Be 0
    }
    It 'uses the UTC day' {
        @(ConvertTo-FsUsageRows -AuditEvent (New-Audit -Time '2026-12-15T23:30:00-02:00') -SharePaths $script:shares)[0].date | Should -Be '2026-12-16'
    }
    It 'gives nothing for <Name>' -ForEach @(
        @{ Name = 'an excluded account'; Audit = { New-Audit -Sid 'S-1-5-21-1-3145' } }
        @{ Name = 'the system'; Audit = { New-Audit -Sid 'S-1-5-18' } }
        @{ Name = 'a file outside the shares'; Audit = { New-Audit -ObjectName 'C:\Windows\x.dll' } }
        @{ Name = 'an event without an object'; Audit = { New-Audit -ObjectName '' } }
        @{ Name = 'a right that is not use'; Audit = { New-Audit -Mask 0x80 } }
    ) {
        @(ConvertTo-FsUsageRows -AuditEvent (& $Audit) -SharePaths $script:shares -ExcludeSids 'S-1-5-21-1-3145').Count | Should -Be 0
    }
}

Describe 'Merge-FsUsageRows' {
    It 'adds the counts and keeps the earliest first and the latest last' {
        $got = @(Merge-FsUsageRows -Existing @(New-Row 3 '2026-12-15T09:00:00Z' '2026-12-15T10:00:00Z') -New @((New-Row 1 '2026-12-15T08:00:00Z' '2026-12-15T08:00:00Z'), (New-Row 2 '2026-12-15T11:00:00Z' '2026-12-15T12:00:00Z')))
        $got.Count | Should -Be 1
        $got[0].count | Should -Be 6
        $got[0].first | Should -Be '2026-12-15T08:00:00Z'
        $got[0].last | Should -Be '2026-12-15T12:00:00Z'
    }
    It 'keeps rows apart by activity, folder and outcome' {
        $got = @(Merge-FsUsageRows -New @(
                (New-Row 1 'a' 'a'), (New-Row 1 'a' 'a' -Activity 'Read'), (New-Row 1 'a' 'a' -Folder 'Budgets'), (New-Row 1 'a' 'a' -Outcome 'Failure'), (New-Row 1 'a' 'a')))
        $got.Count | Should -Be 4
        ($got | Where-Object { $_.activity -eq 'Write' -and $_.folder -eq 'Invoices' -and $_.outcome -eq 'Success' }).count | Should -Be 2
    }
    It 'treats the counts read back from a CSV (text) as numbers' {
        $existing = New-Row 9 'a' 'b'
        $existing.count = '9'
        @(Merge-FsUsageRows -Existing @($existing) -New @(New-Row 2 'a' 'b'))[0].count | Should -Be 11
    }
    It 'gives nothing for nothing' {
        @(Merge-FsUsageRows).Count | Should -Be 0
    }
}

Describe 'Test-FsUsageLogGap' {
    It 'last read <Last>, oldest in the log <Oldest>: gap <Expected>' -ForEach @(
        @{ Last = 0; Oldest = 5000; Expected = $false }     # first run: nothing was read yet
        @{ Last = 100; Oldest = 50; Expected = $false }     # the log still holds older records
        @{ Last = 100; Oldest = 100; Expected = $false }
        @{ Last = 100; Oldest = 101; Expected = $false }    # the very next record: nothing between
        @{ Last = 100; Oldest = 102; Expected = $true }     # record 101 was overwritten unread
    ) {
        Test-FsUsageLogGap -LastRecordId $Last -OldestRecordId $Oldest | Should -Be $Expected
    }
}

Describe 'ConvertTo-FsAuditEvent' {
    BeforeAll {
        $script:when = [datetime]::Parse('2026-12-15T09:30:00Z').ToUniversalTime()
        function script:New-Data([string]$Type = 'File', [string]$Mask = '0x10080') {
            @{ ObjectType = $Type; SubjectUserSid = 'S-1-5-21-1-1001'; SubjectUserName = 'tessa'; ObjectName = 'C:\Shares\Finance\a.pdf'; AccessMask = $Mask }
        }
    }
    It 'carries who, what, when and the access mask as a number' {
        $e = ConvertTo-FsAuditEvent -EventId 4663 -Failure $false -Time $script:when -Data (New-Data) -IsFolder $true
        $e.Sid | Should -Be 'S-1-5-21-1-1001'
        $e.Account | Should -Be 'tessa'
        $e.ObjectName | Should -Be 'C:\Shares\Finance\a.pdf'
        $e.AccessMask | Should -Be 65664
        $e.Time | Should -Be $script:when
        $e.Failure | Should -BeFalse
        $e.IsFolder | Should -BeTrue
    }
    It 'keeps a refused handle request (4656) as a failure' {
        $e = ConvertTo-FsAuditEvent -EventId 4656 -Failure $true -Time $script:when -Data (New-Data -Mask '0x2') -IsFolder $false
        $e.Failure | Should -BeTrue
        $e.AccessMask | Should -Be 2
        $e.IsFolder | Should -BeFalse
    }
    It 'drops a granted handle request: opening a handle is not use' {
        ConvertTo-FsAuditEvent -EventId 4656 -Failure $false -Time $script:when -Data (New-Data) -IsFolder $false | Should -BeNullOrEmpty
    }
    It 'drops what is not a file' {
        ConvertTo-FsAuditEvent -EventId 4663 -Failure $false -Time $script:when -Data (New-Data -Type 'Key') -IsFolder $false | Should -BeNullOrEmpty
    }
    It 'feeds ConvertTo-FsUsageRows' {
        $e = ConvertTo-FsAuditEvent -EventId 4663 -Failure $false -Time $script:when -Data (New-Data -Mask '0x2') -IsFolder $false
        $rows = @(ConvertTo-FsUsageRows -AuditEvent $e -SharePaths @{ Finance = 'C:\Shares\Finance' })
        $rows.Count | Should -Be 1
        $rows[0].activity | Should -Be 'Write'
        $rows[0].share | Should -Be 'Finance'
    }
}

Describe 'Test-FsUsagePlan' {
    It 'accepts a plan that fits' {
        @(Test-FsUsagePlan -Plan (New-FsPlan (New-FsAction read Finance 'Budgets\2025' 0.5) -Idle ([pscustomobject]@{ what = 'Archive' }))).Count | Should -Be 0
    }
    It 'reports <Name>' -ForEach @(
        @{ Name = 'an unknown action'; Action = { New-FsAction delete Finance Invoices }; Like = "*unknown action 'delete'*" }
        @{ Name = 'an action without a share'; Action = { New-FsAction read '' Invoices }; Like = '*no share*' }
        @{ Name = 'a chance of zero'; Action = { New-FsAction read Finance Invoices 0 }; Like = '*chance must be*' }
        @{ Name = 'a chance above one'; Action = { New-FsAction read Finance Invoices 1.5 }; Like = '*chance must be*' }
        @{ Name = 'an action on an idle share'; Action = { New-FsAction read Archive 'Finance 2019' }; Like = "*'Archive' is listed as idle*" }
        @{ Name = 'an action in an idle folder'; Action = { New-FsAction read IT Scripts }; Like = "*'IT\Scripts' is listed as idle*" }
        @{ Name = 'an action below an idle folder'; Action = { New-FsAction read IT 'Scripts\old' }; Like = "*'IT\Scripts' is listed as idle*" }
    ) {
        $idle = @([pscustomobject]@{ what = 'Archive' }, [pscustomobject]@{ what = 'IT\Scripts' })
        $errors = @(Test-FsUsagePlan -Plan (New-FsPlan (& $Action) -Idle $idle))
        $errors.Count | Should -Be 1
        $errors[0] | Should -BeLike $Like
    }
    It 'does not mistake a neighbour for an idle folder' {
        $idle = @([pscustomobject]@{ what = 'IT\Scripts' })
        @(Test-FsUsagePlan -Plan (New-FsPlan (New-FsAction read IT 'Scripts2') -Idle $idle)).Count | Should -Be 0
        @(Test-FsUsagePlan -Plan (New-FsPlan (New-FsAction read IT 'Runbooks') -Idle $idle)).Count | Should -Be 0
    }
    It 'reports a persona that is not a trustee spec' {
        @(Test-FsUsagePlan -Plan (New-FsPlan @() -Who 'tessa.jacobs')) | Should -Be @('tessa.jacobs: not a trustee spec (head: dept: contractor: emp:)')
    }
    It 'reports an idle persona that has actions' {
        @(Test-FsUsagePlan -Plan (New-FsPlan (New-FsAction read Finance Invoices) -Idle ([pscustomobject]@{ what = 'dept:FIN:0' }))) | Should -Be @('dept:FIN:0 is idle but has actions')
    }
    It 'reports a persona listed twice' {
        $plan = New-FsPlan @()
        $plan.personas = @($plan.personas[0], $plan.personas[0])
        @(Test-FsUsagePlan -Plan $plan) | Should -Be @('dept:FIN:0 is listed twice')
    }
    It 'checks the shared actions too' {
        @(Test-FsUsagePlan -Plan (New-FsPlan @() -Everyone (New-FsAction read Archive '') -Idle ([pscustomobject]@{ what = 'Archive' }))) | Should -Be @("everyone read Archive: 'Archive' is listed as idle")
    }
}

Describe 'the shipped file-share usage plan' {
    BeforeAll { $script:fsPlan = Get-Content -LiteralPath (Join-Path $script:dev 'fileshare-usage-plan.json') -Raw | ConvertFrom-Json }
    It 'is valid' {
        @(Test-FsUsagePlan -Plan $script:fsPlan) | Should -Be @()
    }
    It 'says for every persona what it is for and what to expect' {
        foreach ($p in $script:fsPlan.personas) {
            $p.story | Should -Not -BeNullOrEmpty -Because $p.who
            $p.expect | Should -Not -BeNullOrEmpty -Because $p.who
        }
    }
    It 'plans a day with the shared day-planner, keyed by who, share and folder' {
        $plan = New-FsPlan @((New-FsAction read Finance Invoices 1), (New-FsAction edit Finance Invoices 1))
        $got = @(Get-LabUsageActions -Plan $plan -Date '2026-12-15')
        @($got.upn | Select-Object -Unique) | Should -Be @('dept:FIN:0')
        @($got.do) | Should -Be @('read', 'edit')
        $got[0].action.share | Should -Be 'Finance'
        $got[0].action.folder | Should -Be 'Invoices'
        Get-LabUsageActionKey -Action $got[1].action | Should -Be 'edit|Finance|Invoices'
    }
}
