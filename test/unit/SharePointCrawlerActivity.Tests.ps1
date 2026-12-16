#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester tests for the SharePoint Online crawler's usage evidence: who last wrote in
    each list (SharePointCrawler.Activity.ps1) and how it reaches the ingest.
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $script:dir = Join-Path $script:repoRoot 'tools' 'crawlers' 'sharepoint'
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'Get-CapabilityId.ps1')
    foreach ($f in 'Functions', 'Transform', 'Read', 'Model', 'Activity', 'Phases') { . (Join-Path $script:dir "SharePointCrawler.$f.ps1") }
    . (Join-Path $script:dir 'Test-SharePointFixtures.ps1')
    function Update-CrawlerProgress { param($Step, $Pct) }
    function Invoke-IngestAPI { param($Endpoint, $Body) }
    function Invoke-CrawlerIngestBatch { param($Endpoint, $SystemId, $SyncMode, $Scope, $Records) }

    $script:tid = 'aaaaaaaa-0000-0000-0000-000000000001'
    $script:fabien = '0f0f0f0f-0000-0000-0000-00000000000f'
    $script:login = { param($upn) "i:0#.f|membership|$upn" }
    function script:New-EditedItem([string]$Upn, $Modified) { @{ Modified = $Modified; Editor = @{ Name = (& $script:login $Upn) } } }
}

Describe 'ConvertTo-SpoInstant' {
    It 'writes a UTC DateTime, a local-offset text and a date-only text as the same kind of UTC text' {
        ConvertTo-SpoInstant ([datetime]::new(2026, 12, 16, 9, 37, 18, [System.DateTimeKind]::Utc)) | Should -Be '2026-12-16T09:37:18Z'
        ConvertTo-SpoInstant '2026-12-16T10:37:18+01:00' | Should -Be '2026-12-16T09:37:18Z'
        ConvertTo-SpoInstant '2026-12-16T09:37:18Z' | Should -Be '2026-12-16T09:37:18Z'
        ConvertTo-SpoInstant '2026-12-16' | Should -Be '2026-12-16T00:00:00Z'
        ConvertTo-SpoInstant ([datetimeoffset]::new(2026, 12, 16, 10, 0, 0, [timespan]::FromHours(2))) | Should -Be '2026-12-16T08:00:00Z'
    }

    It 'gives nothing for nothing and for text that is no moment' {
        ConvertTo-SpoInstant $null | Should -BeNullOrEmpty
        ConvertTo-SpoInstant '' | Should -BeNullOrEmpty
        ConvertTo-SpoInstant 'yesterday-ish' | Should -BeNullOrEmpty
    }
}

Describe 'Get-SpoLastWriters' {
    It 'keeps, per person, the latest moment and the number of items, whatever order the items come in' {
        $items = @(
            (New-EditedItem 'tessa@iidemos.com' '2026-12-15T14:00:00Z'),
            (New-EditedItem 'joshua@iidemos.com' '2026-12-16T09:00:00Z'),
            (New-EditedItem 'tessa@iidemos.com' '2026-12-16T08:00:00Z'),
            (New-EditedItem 'tessa@iidemos.com' '2026-12-14T23:59:59Z')
        )
        $w = Get-SpoLastWriters -Items $items
        $w.Count | Should -Be 2
        $tessa = @($w | Where-Object { $_.login -like '*tessa*' })[0]
        $tessa.lastModified | Should -Be '2026-12-16T08:00:00Z'
        $tessa.items | Should -Be 3
        $joshua = @($w | Where-Object { $_.login -like '*joshua*' })[0]
        $joshua.lastModified | Should -Be '2026-12-16T09:00:00Z'
        $joshua.items | Should -Be 1
    }

    It 'reads one login spelled in two cases as one person' {
        $w = Get-SpoLastWriters -Items @((New-EditedItem 'Tessa@IIDemos.com' '2026-12-15T10:00:00Z'), (New-EditedItem 'tessa@iidemos.com' '2026-12-15T11:00:00Z'))
        $w.Count | Should -Be 1
        $w[0].items | Should -Be 2
        $w[0].lastModified | Should -Be '2026-12-15T11:00:00Z'
    }

    It 'leaves out items without an editor or without a readable moment' {
        $items = @(@{ Modified = '2026-12-15T10:00:00Z'; Editor = $null }, @{ Modified = '2026-12-15T10:00:00Z'; Editor = @{ Name = '' } }, (New-EditedItem 'tessa@iidemos.com' 'not a date'))
        (Get-SpoLastWriters -Items $items).Count | Should -Be 0
        (Get-SpoLastWriters -Items @()).Count | Should -Be 0
    }
}

Describe 'Add-SpoListActivity' {
    BeforeEach { $script:m = New-SpoModel -TenantId $script:tid }

    It 'starts a model with no activity at all' {
        $script:m.activity.Count | Should -Be 0
        $script:m.activityCoverage.Count | Should -Be 0
        $script:m.activitySkipped | Should -Be 0
    }

    It 'keeps a person as a pending writer on the list, lower-cased, with the site' {
        Add-SpoListActivity -Model $script:m -NodeId 'list-1' -SiteId 'site-1' -ListCreated '2026-12-10T06:59:53Z' -Items @((New-EditedItem 'Tessa@iidemos.com' '2026-12-16T08:00:00Z'))
        $script:m.activity.Count | Should -Be 1
        $a = $script:m.activity[0]
        $a.resourceId | Should -Be 'list-1'
        $a.ref.kind | Should -Be 'user'
        $a.ref.upn | Should -Be 'tessa@iidemos.com'
        $a.ref.siteId | Should -Be 'site-1'
        $a.lastModified | Should -Be '2026-12-16T08:00:00Z'
        $a.items | Should -Be 1
    }

    It 'counts a system account, an app and a group as left out, and keeps none of them' {
        $items = @(
            @{ Modified = '2026-12-16T08:00:00Z'; Editor = @{ Name = 'SHAREPOINT\system' } },
            @{ Modified = '2026-12-16T08:00:00Z'; Editor = @{ Name = 'i:0i.t|00000003-0000-0ff1-ce00-000000000000|app@sharepoint' } },
            @{ Modified = '2026-12-16T08:00:00Z'; Editor = @{ Name = 'c:0t.c|tenant|22222222-2222-2222-2222-222222222222' } }
        )
        Add-SpoListActivity -Model $script:m -NodeId 'list-1' -SiteId 'site-1' -ListCreated '2026-12-10T06:59:53Z' -Items $items
        $script:m.activity.Count | Should -Be 0
        $script:m.activitySkipped | Should -Be 3
    }

    It 'records coverage for the list even when nobody wrote in it' {
        Add-SpoListActivity -Model $script:m -NodeId 'list-empty' -SiteId 'site-1' -ListCreated ([datetime]::new(2026, 12, 10, 6, 59, 53, [System.DateTimeKind]::Utc)) -Items @()
        $script:m.activityCoverage.Count | Should -Be 1
        $script:m.activityCoverage[0].resourceId | Should -Be 'list-empty'
        $script:m.activityCoverage[0].coveredFrom | Should -Be '2026-12-10T06:59:53Z'
    }
}

Describe 'Get-SpoActivityUpns' {
    It 'lists each writer once, across lists' {
        $m = New-SpoModel -TenantId $script:tid
        Add-SpoListActivity -Model $m -NodeId 'a' -SiteId 's' -Items @((New-EditedItem 'tessa@iidemos.com' '2026-12-16T08:00:00Z'), (New-EditedItem 'joshua@iidemos.com' '2026-12-16T08:00:00Z'))
        Add-SpoListActivity -Model $m -NodeId 'b' -SiteId 's' -Items @((New-EditedItem 'tessa@iidemos.com' '2026-12-16T09:00:00Z'))
        $upns = Get-SpoActivityUpns -Model $m
        $upns | Should -Be @('joshua@iidemos.com', 'tessa@iidemos.com')
        (Get-SpoActivityUpns -Model (New-SpoModel -TenantId $script:tid)).Count | Should -Be 0
    }
}

Describe 'ConvertTo-SpoActivityRecords' {
    BeforeAll {
        $m = New-SpoModel -TenantId $script:tid
        Add-SpoListActivity -Model $m -NodeId 'list-1' -SiteId 's' -ListCreated '2026-12-10T06:59:53Z' -Items @(
            (New-EditedItem 'fabien@iidemos.com' '2026-12-16T08:00:00Z'), (New-EditedItem 'fabien@iidemos.com' '2026-12-15T08:00:00Z'), (New-EditedItem 'ghost@iidemos.com' '2026-11-01T08:00:00Z'))
        Add-SpoListActivity -Model $m -NodeId 'list-2' -SiteId 's' -ListCreated $null -Items @()
        $script:out = ConvertTo-SpoActivityRecords -Model $m -UserIds @{ 'fabien@iidemos.com' = $script:fabien; 'ghost@iidemos.com' = $null } -MeasuredAt '2026-12-16T12:00:00Z'
    }

    It 'names a known writer by Entra objectId, as a latest-known write on the list' {
        $r = @($script:out.observations | Where-Object { $_.principalId -eq $script:fabien })[0]
        $r.resourceId | Should -Be 'list-1'
        $r.activityType | Should -Be 'Write'
        $r.observationKind | Should -Be 'LastKnown'
        $r.lastObservedAt | Should -Be '2026-12-16T08:00:00Z'
        $r.measuredAt | Should -Be '2026-12-16T12:00:00Z'
        $r.activityDetail.itemsLastModifiedBy | Should -Be 2
        $r.ContainsKey('actorRef') | Should -BeFalse
    }

    It 'sends no period, count or outcome: the source keeps only the latest moment' {
        foreach ($r in $script:out.observations) {
            foreach ($k in 'periodStart', 'periodEnd', 'eventCount', 'outcome', 'firstObservedAt', 'id') { $r.ContainsKey($k) | Should -BeFalse -Because $k }
        }
    }

    It 'keeps a writer the directory does not know by name instead of dropping the write' {
        $r = @($script:out.observations | Where-Object { $_.actorRef })[0]
        $r.actorRef | Should -Be 'ghost@iidemos.com'
        $r.ContainsKey('principalId') | Should -BeFalse
        $r.lastObservedAt | Should -Be '2026-11-01T08:00:00Z'
        $script:out.observations.Count | Should -Be 2
    }

    It 'says for every list what was seen: writes, last writer only, since the list exists' {
        $script:out.coverage.Count | Should -Be 2
        $c = @($script:out.coverage | Where-Object { $_.resourceId -eq 'list-1' })[0]
        $c.activityType | Should -Be 'Write'
        $c.observationKind | Should -Be 'LastKnown'
        $c.coveredFrom | Should -Be '2026-12-10T06:59:53Z'
        $c.coveredTo | Should -Be '2026-12-16T12:00:00Z'
        $c.actorsKnown | Should -BeTrue
        $c.note | Should -Match 'Last writer per item only'
    }

    It 'claims nothing about before the crawl for a list without a creation date' {
        $c = @($script:out.coverage | Where-Object { $_.resourceId -eq 'list-2' })[0]
        $c.coveredFrom | Should -Be '2026-12-16T12:00:00Z'
    }
}

Describe 'Reading last writers' {
    BeforeAll { $script:session = @{ rootUrl = 'https://iidemos.sharepoint.com'; calls = 0 } }

    It 'asks one list for the modified moment and editor login of its items, nothing else' {
        Mock Invoke-SpoRest { @((New-EditedItem 'tessa@iidemos.com' '2026-12-16T08:00:00Z')) }
        $rows = Read-SpoListLastWriters -Session $script:session -WebUrl 'https://iidemos.sharepoint.com/sites/finance' -ListId 'abc-1'
        $rows.Count | Should -Be 1
        Should -Invoke Invoke-SpoRest -Times 1 -Exactly -ParameterFilter {
            $Url -eq "https://iidemos.sharepoint.com/sites/finance/_api/web/lists(guid'abc-1')/items?`$select=Modified,Editor/Name&`$expand=Editor&`$top=5000"
        }
    }

    It 'reads the items of every list only when usage is asked for' {
        Mock Invoke-SpoRest { @(@{ Id = 'l1'; Title = 'Invoices'; HasUniqueRoleAssignments = $false }, @{ Id = 'l2'; Title = 'Budgets'; HasUniqueRoleAssignments = $false }) } -ParameterFilter { $Url -like '*/_api/web/lists?*' }
        Mock Read-SpoListLastWriters { , @((New-EditedItem 'tessa@iidemos.com' '2026-12-16T08:00:00Z')) }

        $plain = Read-SpoLists -Session $script:session -WebUrl 'https://x/sites/finance'
        $plain.Count | Should -Be 2
        $plain[0].ContainsKey('lastWriters') | Should -BeFalse
        Should -Invoke Read-SpoListLastWriters -Times 0 -Exactly

        $with = Read-SpoLists -Session $script:session -WebUrl 'https://x/sites/finance' -WithActivity
        $with[1].lastWriters.Count | Should -Be 1
        Should -Invoke Read-SpoListLastWriters -Times 1 -Exactly -ParameterFilter { $ListId -eq 'l1' -and $WebUrl -eq 'https://x/sites/finance' }
        Should -Invoke Read-SpoListLastWriters -Times 1 -Exactly -ParameterFilter { $ListId -eq 'l2' }
    }

    It 'asks the lists for their creation date, which coverage starts from' {
        Mock Invoke-SpoRest { @() }
        $null = Read-SpoLists -Session $script:session -WebUrl 'https://x/sites/finance'
        Should -Invoke Invoke-SpoRest -Times 1 -Exactly -ParameterFilter { $Url -match '\$select=[^&]*\bCreated\b' }
    }
}

Describe 'Send-SpoActivity' {
    It 'replaces this system''s last-writer rows and their coverage, and nothing else' {
        $script:sent = [System.Collections.Generic.List[object]]::new()
        Mock Update-CrawlerProgress { }
        Mock Invoke-CrawlerIngestBatch { $script:sent.Add(@{ endpoint = $Endpoint; system = $SystemId; mode = $SyncMode; scope = $Scope; n = @($Records).Count }) }
        Send-SpoActivity -SystemId 7 -Activity @{ observations = @(@{ a = 1 }, @{ a = 2 }); coverage = @(@{ c = 1 }) }

        $script:sent.Count | Should -Be 2
        $script:sent[0].endpoint | Should -Be 'ingest/activity-observations'
        $script:sent[0].system | Should -Be 7
        $script:sent[0].mode | Should -Be 'full'
        $script:sent[0].n | Should -Be 2
        $script:sent[0].scope.observationKind | Should -Be 'LastKnown'
        $script:sent[0].scope.activityType | Should -Be 'Write'
        $script:sent[0].scope.Count | Should -Be 2
        $script:sent[1].endpoint | Should -Be 'ingest/activity-coverage'
        $script:sent[1].mode | Should -Be 'full'
        $script:sent[1].n | Should -Be 1
        $script:sent[1].scope.observationKind | Should -Be 'LastKnown'
        $script:sent[1].scope.Count | Should -Be 1
    }
}

Describe 'Invoke-SpoSyncPhases with and without usage' {
    BeforeAll {
        $script:plan = Get-Content (Join-Path $script:dir 'dev' 'lab-plan.json') -Raw | ConvertFrom-Json
        $script:cert = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=t', [System.Security.Cryptography.RSA]::Create(2048), 'SHA256', [System.Security.Cryptography.RSASignaturePadding]::Pkcs1).CreateSelfSigned([DateTimeOffset]::UtcNow.AddMinutes(-1), [DateTimeOffset]::UtcNow.AddDays(1))
        $script:fx = New-SpoFixtureTenant -Plan $script:plan -Directory @{ users = @{ 'fabien@iidemos.com' = $script:fabien }; groups = @{} } -TenantId $script:tid -PageSize 0
        function script:Invoke-Run([bool]$IncludeActivity) {
            $script:batches = [System.Collections.Generic.List[object]]::new()
            $settings = @{ tenantId = $script:tid; rootUrl = 'https://iidemos.sharepoint.com'; siteUrls = @(); excludeUrls = @(); includeSubsites = $true; includeLists = $true; includeLimitedAccess = $false; maxSubsiteDepth = 5; includeActivity = $IncludeActivity }
            $session = @{ tenantId = $script:tid; clientId = 'c'; rootUrl = 'https://iidemos.sharepoint.com'; certificate = $script:cert; tokens = @{}; calls = 0 }
            return Invoke-SpoSyncPhases -SystemId 7 -Session $session -Settings $settings
        }
    }

    BeforeEach {
        Mock Invoke-SpoHttp { Invoke-SpoFixtureRequest -Tenant $script:fx -Method $Method -Uri $Uri -Body $Body }
        Mock Update-CrawlerProgress { }
        Mock Invoke-IngestAPI { @{ crawlerDataAvailable = $true; present = @() } }
        Mock Invoke-CrawlerIngestBatch { $script:batches.Add(@{ endpoint = $Endpoint; scope = $Scope; records = @($Records) }) }
        Mock Read-SpoListLastWriters { , @((New-EditedItem 'fabien@iidemos.com' '2026-12-16T08:00:00Z'), (New-EditedItem 'ghost@iidemos.com' '2026-12-01T08:00:00Z'), @{ Modified = '2026-12-16T08:00:00Z'; Editor = @{ Name = 'SHAREPOINT\system' } }) }
    }

    It 'reads no items and sends no activity when usage is off' {
        $run = Invoke-Run $false
        $run.activity | Should -BeNullOrEmpty
        @($script:batches | Where-Object { $_.endpoint -like 'ingest/activity-*' }).Count | Should -Be 0
        Should -Invoke Read-SpoListLastWriters -Times 0 -Exactly
    }

    It 'sends one observation per list and writer, after the lists themselves, when usage is on' {
        $run = Invoke-Run $true
        $lists = $run.model.lists
        $lists | Should -BeGreaterThan 0
        [string[]]$endpoints = @($script:batches | ForEach-Object { $_.endpoint })
        [array]::IndexOf($endpoints, 'ingest/activity-observations') | Should -BeGreaterThan ([array]::LastIndexOf($endpoints, 'ingest/resource-assignments'))
        $obs = @($script:batches | Where-Object { $_.endpoint -eq 'ingest/activity-observations' })[0].records
        $obs.Count | Should -Be ($lists * 2)
        @($obs | Where-Object { $_.principalId -eq $script:fabien }).Count | Should -Be $lists
        @($obs | Where-Object { $_.actorRef -eq 'ghost@iidemos.com' }).Count | Should -Be $lists
        $run.model.activitySkipped | Should -Be $lists
        # Every observation names a list this run wrote.
        $listIds = @($run.model.nodes | Where-Object { $_.resourceType -eq 'SharePointList' }).id
        foreach ($o in $obs) { $listIds | Should -Contain $o.resourceId }
        @($script:batches | Where-Object { $_.endpoint -eq 'ingest/activity-coverage' })[0].records.Count | Should -Be $lists
    }
}
