#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester tests for the SharePoint Online crawler's read, model and write phases,
    run against the canned lab tenant (Test-SharePointFixtures.ps1 + dev/lab-plan.json).
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $script:dir = Join-Path $script:repoRoot 'tools' 'crawlers' 'sharepoint'
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'Get-CapabilityId.ps1')
    foreach ($f in 'Functions', 'Transform', 'Read', 'Model', 'Activity', 'Phases') { . (Join-Path $script:dir "SharePointCrawler.$f.ps1") }
    . (Join-Path $script:dir 'Test-SharePointFixtures.ps1')
    # The shared ingest helpers, as mock targets.
    function Update-CrawlerProgress { param($Step, $Pct) }
    function Invoke-IngestAPI { param($Endpoint, $Body) }
    function Invoke-CrawlerIngestBatch { param($Endpoint, $SystemId, $SyncMode, $Scope, $Records) }
    $script:plan = Get-Content (Join-Path $script:dir 'dev' 'lab-plan.json') -Raw | ConvertFrom-Json
    $script:tid = 'aaaaaaaa-0000-0000-0000-000000000001'
    $script:fabien = '0f0f0f0f-0000-0000-0000-00000000000f'
    $script:hrOwners = '22222222-2222-2222-2222-222222222222'
    $script:cert = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=t', [System.Security.Cryptography.RSA]::Create(2048), 'SHA256', [System.Security.Cryptography.RSASignaturePadding]::Pkcs1).CreateSelfSigned([DateTimeOffset]::UtcNow.AddMinutes(-1), [DateTimeOffset]::UtcNow.AddDays(1))

    function script:New-TestSettings([hashtable]$Over = @{}) {
        $s = @{ tenantId = $script:tid; rootUrl = 'https://iidemos.sharepoint.com'; siteUrls = @(); excludeUrls = @(); includeSubsites = $true; includeLists = $true; includeLimitedAccess = $false; maxSubsiteDepth = 5 }
        foreach ($k in $Over.Keys) { $s[$k] = $Over[$k] }
        return $s
    }

    function script:New-TestSession { return @{ tenantId = $script:tid; clientId = 'c'; rootUrl = 'https://iidemos.sharepoint.com'; certificate = $script:cert; tokens = @{}; calls = 0 } }

    function script:Use-Fixture([int]$PageSize = 0, [hashtable]$Directory = @{ users = @{ 'fabien@iidemos.com' = $script:fabien }; groups = @{ 'SP-HR-Owners' = $script:hrOwners } }) {
        $script:fx = New-SpoFixtureTenant -Plan $script:plan -Directory $Directory -TenantId $script:tid -PageSize $PageSize
    }

    function script:Get-Node($Model, [string]$Url) { @($Model.nodes | Where-Object { $_.extendedAttributes.url -eq $Url })[0] }
    function script:Get-Edge($Model, [string]$ChildId) { @($Model.edges | Where-Object { $_.childResourceId -eq $ChildId })[0] }
}

Describe 'Read + model against the lab tenant' {
    BeforeAll {
        Use-Fixture -PageSize 2
        Mock Invoke-SpoHttp { Invoke-SpoFixtureRequest -Tenant $script:fx -Method $Method -Uri $Uri -Body $Body }
        Mock Update-CrawlerProgress { }
        $script:model = Read-SpoTenant -Session (New-TestSession) -Settings (New-TestSettings)
        $script:inv = Get-SpoFixtureInventory -Tenant $script:fx
    }

    It 'reads every site collection, subsite and list in the plan, and skips OneDrive' {
        $script:model.sites | Should -Be 15
        @($script:model.nodes | Where-Object resourceType -eq 'SharePointSite' | ForEach-Object id | Sort-Object) | Should -Be @($script:inv.siteIds | Sort-Object)
        @($script:model.nodes | Where-Object resourceType -eq 'SharePointWeb' | ForEach-Object id | Sort-Object) | Should -Be @($script:inv.subwebIds | Sort-Object)
        @($script:model.nodes | Where-Object resourceType -eq 'SharePointList' | ForEach-Object { $_.extendedAttributes.listId } | Sort-Object) | Should -Be @($script:inv.listIds | ForEach-Object { ([string]$_).ToLowerInvariant() } | Sort-Object)
        $script:model.spGroups.Count | Should -Be $script:inv.groups
        $script:model.brokenInheritance | Should -Be $script:inv.brokenInheritance
        $script:model.nodes.extendedAttributes.url | Should -Not -Contain 'https://iidemos-my.sharepoint.com/personal/someone'
    }

    It 'lists the site collections from the admin site across its pages, without redirect sites, and never asks Graph' {
        $posts = @($script:fx.requests | Where-Object { $_ -like 'POST https://iidemos-admin.sharepoint.com/_api/SPO.Tenant/GetSitePropertiesFromSharePointByFilters' })
        $posts.Count | Should -Be 8
        @($script:fx.requests | Where-Object { $_ -like '*getAllSites*' }).Count | Should -Be 0
        $script:fx.requests | Should -Not -Contain 'GET https://iidemos.sharepoint.com/sites/old-name/_api/site?$select=Id,Url'
    }

    It 'stops inheritance exactly where a subsite or list breaks it' {
        $payroll = Get-Node $script:model 'https://iidemos.sharepoint.com/sites/hr/payroll'
        (Get-Edge $script:model $payroll.id).extendedAttributes.propagates | Should -BeFalse
        $controlling = Get-Node $script:model 'https://iidemos.sharepoint.com/sites/finance/controlling'
        (Get-Edge $script:model $controlling.id).extendedAttributes.propagates | Should -BeTrue
        $runbooks = Get-Node $script:model 'https://iidemos.sharepoint.com/sites/engineering/platform/runbooks'
        $platform = Get-Node $script:model 'https://iidemos.sharepoint.com/sites/engineering/platform'
        (Get-Edge $script:model $runbooks.id).parentResourceId | Should -Be $platform.id
        $runbooks.extendedAttributes.depth | Should -Be 2
    }

    It 'writes permission levels only where a node declares its own' {
        $controlling = Get-Node $script:model 'https://iidemos.sharepoint.com/sites/finance/controlling'
        @($script:model.capabilities.Values | Where-Object { $_.extendedAttributes.targetNodeId -eq $controlling.id }).Count | Should -Be 0
        $payroll = Get-Node $script:model 'https://iidemos.sharepoint.com/sites/hr/payroll'
        @($script:model.capabilities.Values | Where-Object { $_.extendedAttributes.targetNodeId -eq $payroll.id } | ForEach-Object displayName | Sort-Object) | Should -Be @('Edit @ Payroll', 'Full Control @ Payroll', 'Read @ Payroll')
    }

    It 'gives every site collection a Site Collection Administrator level and marks custom levels' {
        @($script:model.capabilities.Values | Where-Object { $_.extendedAttributes.capabilityId -eq 'Site Collection Administrator' }).Count | Should -Be 15
        $allowed = { param($name) @($script:model.capabilities.Values | Where-Object { $_.extendedAttributes.capabilityId -eq $name } | ForEach-Object { $_.enabledActivities -join ',' } | Sort-Object -Unique) }
        & $allowed 'Site Collection Administrator' | Should -Be @('Read,Write,Delete,Administer')
        & $allowed 'Read' | Should -Be @('Read')
        & $allowed 'Edit' | Should -Be @('Read,Write,Delete')
        $custom = @($script:model.capabilities.Values | Where-Object { $_.extendedAttributes.isCustom } | ForEach-Object { $_.extendedAttributes.capabilityId } | Sort-Object -Unique)
        $custom | Should -Be @('Approve', 'Contribute without Delete', 'Read and Approve')
    }
}

Describe 'Holders: who a grant goes to' {
    BeforeAll {
        Use-Fixture
        Mock Invoke-SpoHttp { Invoke-SpoFixtureRequest -Tenant $script:fx -Method $Method -Uri $Uri -Body $Body }
        Mock Update-CrawlerProgress { }
        $script:session = New-TestSession
        $script:model = Read-SpoTenant -Session $script:session -Settings (New-TestSettings)
        $script:ids = Resolve-SpoUserIds -Session $script:session -Upns (Get-SpoPendingUpns -Model $script:model)
        $script:holders = ConvertTo-SpoHolderRecords -Model $script:model -UserIds $script:ids
    }

    It 'resolves a user Graph knows to its objectId and keeps an unknown one as an orphan' {
        $script:ids['fabien@iidemos.com'] | Should -Be $script:fabien
        $script:ids['aisha.allen@iidemos.com'] | Should -BeNullOrEmpty
        $script:holders.grants.principalId | Should -Contain $script:fabien
        $script:holders.userStubs.Keys | Should -Not -Contain $script:fabien
        @($script:holders.userStubs.Values | Where-Object { $_.userPrincipalName -eq 'aisha.allen@iidemos.com' }).Count | Should -Be 1
    }

    It 'grants to an Entra group by its objectId and puts it in the SharePoint group' {
        $script:holders.directoryIds[$script:hrOwners] | Should -Be 'Group'
        $hrOwnersGroup = @($script:model.spGroups | Where-Object displayName -eq 'HR Portal Owners')[0]
        @($script:holders.memberships | Where-Object { $_.resourceId -eq $hrOwnersGroup.id }).principalId | Should -Contain $script:hrOwners
    }

    It 'keeps an empty SharePoint group that still holds Full Control' {
        $legacy = @($script:model.spGroups | Where-Object displayName -eq 'IT Legacy Admins')[0]
        @($script:holders.memberships | Where-Object { $_.resourceId -eq $legacy.id }).Count | Should -Be 0
        $adminTools = Get-Node $script:model 'https://iidemos.sharepoint.com/sites/it/admin-tools'
        $fc = Get-CapabilityId -TargetNodeId $adminTools.id -CapabilityId 'Full Control'
        @($script:holders.grants | Where-Object { $_.resourceId -eq $fc }).principalId | Should -Contain $legacy.id
    }

    It 'turns Everyone except external users into one claim resource that holds access' {
        $script:holders.claims.Count | Should -Be 1
        $claimId = @($script:holders.claims.Keys)[0]
        @($script:holders.grants | Where-Object principalId -eq $claimId).Count | Should -BeGreaterThan 0
        @($script:holders.memberships | Where-Object principalId -eq $claimId).Count | Should -BeGreaterThan 0
    }

    It 'writes no duplicate (resource, holder) pairs' {
        $pairs = @($script:holders.grants + $script:holders.memberships | ForEach-Object { "$($_.resourceId)|$($_.principalId)" })
        $pairs.Count | Should -Be @($pairs | Sort-Object -Unique).Count
    }

    It 'asks Graph in batches of at most 20' {
        $batches = @($script:fx.requests | Where-Object { $_ -like 'POST https://graph.microsoft.com/v1.0/$batch' })
        $upns = @(Get-SpoPendingUpns -Model $script:model).Count
        $batches.Count | Should -Be ([Math]::Ceiling($upns / 20))
    }
}

Describe 'Scope settings' {
    BeforeEach {
        Use-Fixture
        Mock Invoke-SpoHttp { Invoke-SpoFixtureRequest -Tenant $script:fx -Method $Method -Uri $Uri -Body $Body }
        Mock Update-CrawlerProgress { }
    }

    It 'reads only the configured sites and honours exclusions' {
        $m = Read-SpoTenant -Session (New-TestSession) -Settings (New-TestSettings @{ siteUrls = @('https://iidemos.sharepoint.com/sites/hr', 'https://iidemos.sharepoint.com/sites/it') })
        $m.sites | Should -Be 2
        $m2 = Read-SpoTenant -Session (New-TestSession) -Settings (New-TestSettings @{ excludeUrls = @('https://iidemos.sharepoint.com/sites/hr') })
        $m2.sites | Should -Be 14
    }

    It 'skips an excluded subsite with everything below it, and keeps its siblings' {
        $m = Read-SpoTenant -Session (New-TestSession) -Settings (New-TestSettings @{ siteUrls = @('https://iidemos.sharepoint.com/sites/engineering'); excludeUrls = @('https://iidemos.sharepoint.com/sites/engineering/platform') })
        $urls = @($m.nodes | Where-Object resourceType -ne 'SharePointList' | ForEach-Object { $_.extendedAttributes.url })
        $urls | Should -Be @('https://iidemos.sharepoint.com/sites/engineering', 'https://iidemos.sharepoint.com/sites/engineering/architecture')
        $m.nodes.displayName | Should -Not -Contain 'Runbooks'
    }

    It 'reads an included subsite and what is below it, plus only the webs on the way to it' {
        $m = Read-SpoTenant -Session (New-TestSession) -Settings (New-TestSettings @{ siteUrls = @('https://iidemos.sharepoint.com/sites/engineering/platform', 'https://iidemos.sharepoint.com/sites/hr/payroll') })
        $m.sites | Should -Be 2
        $webs = @($m.nodes | Where-Object resourceType -eq 'SharePointWeb' | ForEach-Object { $_.extendedAttributes.url } | Sort-Object)
        $webs | Should -Be @('https://iidemos.sharepoint.com/sites/engineering/platform', 'https://iidemos.sharepoint.com/sites/engineering/platform/runbooks', 'https://iidemos.sharepoint.com/sites/hr/payroll')
        # Lists only at and below an included subsite; the collection root is read for its permissions only.
        $listIds = @($m.nodes | Where-Object resourceType -eq 'SharePointList' | ForEach-Object id)
        $listParents = @($m.edges | Where-Object { $_.childResourceId -in $listIds } | ForEach-Object parentResourceId | Sort-Object -Unique)
        $engineering = Get-Node $m 'https://iidemos.sharepoint.com/sites/engineering'
        $runbooks = Get-Node $m 'https://iidemos.sharepoint.com/sites/engineering/platform/runbooks'
        $payroll = Get-Node $m 'https://iidemos.sharepoint.com/sites/hr/payroll'
        @($listParents | Sort-Object) | Should -Be @(@($runbooks.id, $payroll.id) | Sort-Object)
        @($m.capabilities.Values | Where-Object { $_.extendedAttributes.targetNodeId -eq $engineering.id }).Count | Should -BeGreaterThan 0
        @($script:fx.requests | Where-Object { $_ -like 'GET https://iidemos.sharepoint.com/sites/hr/_api/web/lists*' }).Count | Should -Be 0
        @($script:fx.requests | Where-Object { $_ -like 'GET https://iidemos.sharepoint.com/sites/hr/recruitment/*' }).Count | Should -Be 0
    }

    It 'leaves subsites and lists out when told to' {
        $m = Read-SpoTenant -Session (New-TestSession) -Settings (New-TestSettings @{ includeSubsites = $false; includeLists = $false })
        $m.webs | Should -Be 0
        $m.lists | Should -Be 0
        $m.sites | Should -Be 15
    }

    It 'stops at the subsite depth' {
        $m = Read-SpoTenant -Session (New-TestSession) -Settings (New-TestSettings @{ maxSubsiteDepth = 1 })
        $m.nodes.extendedAttributes.url | Should -Not -Contain 'https://iidemos.sharepoint.com/sites/engineering/platform/runbooks'
        $m.nodes.extendedAttributes.url | Should -Contain 'https://iidemos.sharepoint.com/sites/engineering/platform'
    }
}

Describe 'Get-SpoSiteCollectionUrls' {
    BeforeEach {
        Use-Fixture
        Mock Invoke-SpoHttp { Invoke-SpoFixtureRequest -Tenant $script:fx -Method $Method -Uri $Uri -Body $Body }
        Mock Write-Host { }
    }

    It 'asks the admin site for the start index it was given on the previous page' {
        $script:fx.pageSize = 4
        $urls = Get-SpoSiteCollectionUrls -Session (New-TestSession)
        $urls.Count | Should -Be 15
        Should -Invoke Invoke-SpoHttp -Times 1 -Exactly -ParameterFilter { $Method -eq 'POST' -and $null -eq $Body.speFilter.StartIndex -and $Body.speFilter.IncludePersonalSite -eq 0 }
        Should -Invoke Invoke-SpoHttp -Times 1 -Exactly -ParameterFilter { $Method -eq 'POST' -and $Body.speFilter.StartIndex -eq '12' }
        Should -Invoke Invoke-SpoHttp -Times 0 -Exactly -ParameterFilter { $Uri -like '*getAllSites*' }
    }

    It 'falls back to Graph, saying why, when the admin site refuses the app' {
        $script:fx.adminRefuses = $true
        $urls = Get-SpoSiteCollectionUrls -Session (New-TestSession)
        @($urls | Where-Object { $_ -notlike '*-my.sharepoint.com*' }).Count | Should -Be 15
        Should -Invoke Write-Host -Times 1 -Exactly -ParameterFilter { $Object -like '*403 (Forbidden)*' }
    }

    It 'falls back to Graph when the admin site lists nothing, so no run reads an empty tenant' {
        Mock Get-SpoAdminSiteUrls { return ,[System.Collections.Generic.List[string]]::new() }
        $urls = Get-SpoSiteCollectionUrls -Session (New-TestSession)
        $urls.Count | Should -BeGreaterThan 0
        Should -Invoke Write-Host -Times 1 -Exactly -ParameterFilter { $Object -like '*it listed no sites*' }
    }

    It 'derives the admin site from the tenant root' {
        Get-SpoAdminUrl -RootUrl 'https://contoso.sharepoint.com' | Should -Be 'https://contoso-admin.sharepoint.com'
    }
}

Describe 'Get-SpoSitePlans' {
    BeforeEach {
        Mock Get-SpoAdminSiteUrls { throw 'admin site refuses the app' }
        Mock Write-Host { }
        Mock Invoke-SpoGraph {
            switch -Wildcard ($Path) {
                '/sites/getAllSites*' { [pscustomobject]@{ value = @(@{ webUrl = 'https://c.sharepoint.com/sites/b/' }, @{ webUrl = $null }, @{ webUrl = 'https://c-my.sharepoint.com/personal/x' }); '@odata.nextLink' = 'https://graph.microsoft.com/v1.0/sites/page2' } }
                '/sites/page2' { [pscustomobject]@{ value = @(@{ webUrl = 'https://c.sharepoint.com/sites/a' }, @{ webUrl = 'https://c.sharepoint.com/sites/b' }) } }
                default { throw "unexpected Graph path $Path" }
            }
        }
        # SharePoint names the site collection a URL belongs to.
        Mock Invoke-SpoRest { [pscustomobject]@{ Id = 'x'; Url = ($Url -replace '^(https://c\.sharepoint\.com/sites/[^/]+).*$', '$1') + '/' } }
    }

    It 'reads every site Graph knows across pages, trimmed, unique and without OneDrive' {
        $plans = Get-SpoSitePlans -Session @{} -Settings (New-TestSettings)
        @($plans | ForEach-Object url) | Should -Be @('https://c.sharepoint.com/sites/a', 'https://c.sharepoint.com/sites/b')
        @($plans | Where-Object { @($_.include).Count -gt 0 }).Count | Should -Be 0
        Should -Invoke Invoke-SpoGraph -Times 1 -Exactly -ParameterFilter { $Path -eq '/sites/page2' }
    }

    It 'reads only the configured list, asking SharePoint (not Graph) which collection each URL is in' {
        $plans = Get-SpoSitePlans -Session @{} -Settings (New-TestSettings @{ siteUrls = @('https://c.sharepoint.com/sites/z', 'https://c.sharepoint.com/sites/y/sub', 'https://c.sharepoint.com/sites/y/sub2/deep') })
        @($plans | ForEach-Object url) | Should -Be @('https://c.sharepoint.com/sites/y', 'https://c.sharepoint.com/sites/z')
        $plans[0].include | Should -Be @('https://c.sharepoint.com/sites/y/sub', 'https://c.sharepoint.com/sites/y/sub2/deep')
        @($plans[1].include).Count | Should -Be 0
        Should -Invoke Invoke-SpoGraph -Times 0 -Exactly
        Should -Invoke Invoke-SpoRest -Times 1 -Exactly -ParameterFilter { $Url -eq 'https://c.sharepoint.com/sites/y/sub/_api/site?$select=Id,Url' }
    }

    It 'asks Graph when the list holds a wildcard, and keeps the plain entries as the include filter' {
        $plans = Get-SpoSitePlans -Session @{} -Settings (New-TestSettings @{ siteUrls = @('https://c.sharepoint.com/sites/*', 'https://c.sharepoint.com/sites/a') })
        @($plans | ForEach-Object url) | Should -Be @('https://c.sharepoint.com/sites/a')
        Should -Invoke Invoke-SpoGraph -Times 2 -Exactly
        Should -Invoke Invoke-SpoRest -Times 0 -Exactly
    }
}

Describe 'New-SpoSitePlans' {
    BeforeAll {
        $script:cols = @('https://c.sharepoint.com', 'https://c.sharepoint.com/sites/hr', 'https://c.sharepoint.com/sites/it/', 'https://c-my.sharepoint.com/personal/x')
    }

    It 'reads every wanted collection whole when nothing is included' {
        $p = New-SpoSitePlans -Collections $script:cols -Exclude @('https://c.sharepoint.com/sites/it')
        @($p | ForEach-Object url) | Should -Be @('https://c.sharepoint.com', 'https://c.sharepoint.com/sites/hr')
    }

    It 'gives an included subsite to its own collection, not the root collection above every URL' {
        $p = New-SpoSitePlans -Collections $script:cols -Include @('https://c.sharepoint.com/sites/hr/payroll')
        $p.Count | Should -Be 1
        $p[0].url | Should -Be 'https://c.sharepoint.com/sites/hr'
        $p[0].include | Should -Be @('https://c.sharepoint.com/sites/hr/payroll')
    }

    It 'reads a collection whole when it is included itself, even with a subsite of it listed too' {
        $p = New-SpoSitePlans -Collections $script:cols -Include @('https://c.sharepoint.com/sites/hr', 'https://c.sharepoint.com/sites/hr/payroll', 'https://c.sharepoint.com/subsite')
        @($p | ForEach-Object url) | Should -Be @('https://c.sharepoint.com', 'https://c.sharepoint.com/sites/hr')
        $p[0].include | Should -Be @('https://c.sharepoint.com/subsite')
        @($p[1].include).Count | Should -Be 0
    }

    It 'lets an exclude of a collection win over an include of its subsite' {
        $p = New-SpoSitePlans -Collections $script:cols -Include @('https://c.sharepoint.com/sites/hr/payroll') -Exclude @('https://c.sharepoint.com/sites/hr')
        $p.Count | Should -Be 0
    }
}

Describe 'Get-SpoWebScope' {
    It 'reads in full what is included or below it, and everything when nothing is' {
        Get-SpoWebScope -Url 'https://c.sharepoint.com/sites/hr/payroll' | Should -Be 'full'
        Get-SpoWebScope -Url 'https://c.sharepoint.com/sites/hr/payroll/x' -Include @('https://c.sharepoint.com/sites/hr/payroll') | Should -Be 'full'
    }

    It 'passes through the webs above an included subsite' {
        Get-SpoWebScope -Url 'https://c.sharepoint.com/sites/hr/' -Include @('https://c.sharepoint.com/sites/hr/payroll') | Should -Be 'path'
    }

    It 'skips siblings, look-alike names and anything excluded (an exclude wins)' {
        Get-SpoWebScope -Url 'https://c.sharepoint.com/sites/hr/recruitment' -Include @('https://c.sharepoint.com/sites/hr/payroll') | Should -Be 'skip'
        Get-SpoWebScope -Url 'https://c.sharepoint.com/sites/hr/pay' -Include @('https://c.sharepoint.com/sites/hr/payroll') | Should -Be 'skip'
        Get-SpoWebScope -Url 'https://c.sharepoint.com/sites/hr/payroll/x' -Include @('https://c.sharepoint.com/sites/hr') -Exclude @('https://c.sharepoint.com/sites/hr/payroll') | Should -Be 'skip'
    }
}

Describe 'Test-SpoDescend' {
    It 'always walks on from a path web, and from a full web only within the subsite settings' {
        Test-SpoDescend -Settings (New-TestSettings @{ includeSubsites = $false }) -Mode 'path' -Depth 9 | Should -BeTrue
        Test-SpoDescend -Settings (New-TestSettings @{ includeSubsites = $false }) -Mode 'full' -Depth 0 | Should -BeFalse
        Test-SpoDescend -Settings (New-TestSettings @{ maxSubsiteDepth = 2 }) -Mode 'full' -Depth 1 | Should -BeTrue
        Test-SpoDescend -Settings (New-TestSettings @{ maxSubsiteDepth = 2 }) -Mode 'full' -Depth 2 | Should -BeFalse
    }
}

Describe 'Test-SpoSiteWanted' {
    It 'drops OneDrive and plumbing sites, and matches include / exclude on whole path segments' {
        Test-SpoSiteWanted -Url 'https://c-my.sharepoint.com/personal/x' | Should -BeFalse
        Test-SpoSiteWanted -Url 'https://c.sharepoint.com/portals/hub' | Should -BeFalse
        Test-SpoSiteWanted -Url 'https://c.sharepoint.com/sites/appcatalog' | Should -BeFalse
        Test-SpoSiteWanted -Url 'https://c.sharepoint.com/sites/hr' -Include @('https://c.sharepoint.com/sites/hr') | Should -BeTrue
        Test-SpoSiteWanted -Url 'https://c.sharepoint.com/sites/hrx' -Include @('https://c.sharepoint.com/sites/hr') | Should -BeFalse
        Test-SpoSiteWanted -Url 'https://c.sharepoint.com/sites/hr/' -Exclude @('https://c.sharepoint.com/sites/hr') | Should -BeFalse
        Test-SpoSiteWanted -Url 'https://c.sharepoint.com/' | Should -BeTrue
    }
}

Describe 'Directory presence and stubs' {
    BeforeAll {
        $script:h = @{ directoryIds = @{ 'u1' = 'User'; 'g1' = 'Group'; 'g2' = 'Group' }; groupTitles = @{ 'g1' = 'DEP-HR' } }
    }

    It 'stubs only what the directory has not loaded' {
        $present = [System.Collections.Generic.HashSet[string]]::new([string[]]@('g2'))
        $s = Get-SpoDirectoryStubs -Holders $script:h -Present $present
        $s.users.id | Should -Be @('u1')
        $s.groups.id | Should -Be @('g1')
        $s.groups[0].displayName | Should -Be 'DEP-HR'
        $s.users[0].Keys | Sort-Object | Should -Be @('id', 'principalType')
    }

    It 'stubs everything when no directory data exists yet, naming an untitled group by its id' {
        $s = Get-SpoDirectoryStubs -Holders $script:h -Present $null
        $s.users.Count | Should -Be 1
        $s.groups.Count | Should -Be 2
        @($s.groups | Where-Object id -eq 'g2')[0].displayName | Should -Be 'g2'
    }

    It 'asks the API with this system id and reads crawlerDataAvailable' {
        Mock Invoke-IngestAPI { @{ crawlerDataAvailable = $true; present = @('A') } }
        $p = Get-SpoDirectoryPresence -SystemId 9 -TenantId 't' -Ids @('a', 'b')
        $p.Contains('a') | Should -BeTrue
        Should -Invoke Invoke-IngestAPI -Times 1 -Exactly -ParameterFilter { $Endpoint -eq 'ingest/principals-presence' -and $Body.systemId -eq 9 -and $Body.tenantId -eq 't' }
        Mock Invoke-IngestAPI { @{ crawlerDataAvailable = $false } }
        Get-SpoDirectoryPresence -SystemId 9 -TenantId 't' -Ids @('a') | Should -BeNullOrEmpty
        (Get-SpoDirectoryPresence -SystemId 9 -TenantId 't' -Ids @()).Count | Should -Be 0
    }
}

Describe 'Invoke-SpoSyncPhases writes every bucket as a scoped full sync' {
    BeforeAll {
        Use-Fixture
        Mock Invoke-SpoHttp { Invoke-SpoFixtureRequest -Tenant $script:fx -Method $Method -Uri $Uri -Body $Body }
        Mock Update-CrawlerProgress { }
        Mock Invoke-IngestAPI { @{ crawlerDataAvailable = $true; present = @($script:hrOwners) } }
        $script:batches = [System.Collections.Generic.List[object]]::new()
        Mock Invoke-CrawlerIngestBatch { $script:batches.Add(@{ endpoint = $Endpoint; mode = $SyncMode; scope = $Scope; n = @($Records).Count; records = $Records }) }
        $script:run = Invoke-SpoSyncPhases -SystemId 7 -Session (New-TestSession) -Settings (New-TestSettings)
    }

    It 'sends each resource type in its own full batch' {
        foreach ($t in 'SharePointSite', 'SharePointWeb', 'SharePointList', 'SharePointGroup', 'SharePointRoleAssignment', 'Group') {
            $b = @($script:batches | Where-Object { $_.endpoint -eq 'ingest/resources' -and $_.scope.resourceType -eq $t })
            $b.Count | Should -Be 1 -Because $t
            $b[0].mode | Should -Be 'full'
        }

        @($script:batches | Where-Object { $_.scope.resourceType -eq 'SharePointSite' })[0].n | Should -Be 15
    }

    It 'does not stub a group the directory has, but stubs the ones it lacks' {
        $groups = @($script:batches | Where-Object { $_.endpoint -eq 'ingest/resources' -and $_.scope.resourceType -eq 'Group' })[0].records
        $groups.id | Should -Not -Contain $script:hrOwners
        @($groups | Where-Object { $_.extendedAttributes.wellKnownClaim }).Count | Should -Be 1
    }

    It 'sends user stubs as a delta so they never reconcile directory rows away' {
        $u = @($script:batches | Where-Object { $_.endpoint -eq 'ingest/principals' })
        $u.Count | Should -Be 1
        $u[0].mode | Should -Be 'delta'
    }

    It 'sends grants and memberships separately, and the Contains edges' {
        @($script:batches | Where-Object { $_.endpoint -eq 'ingest/resource-assignments' } | ForEach-Object { $_.scope.resourceType } | Sort-Object) | Should -Be @('SharePointGroup', 'SharePointRoleAssignment')
        @($script:batches | Where-Object { $_.endpoint -eq 'ingest/resource-relationships' })[0].n | Should -Be ($script:run.model.edges.Count)
    }
}

Describe 'Add-SpoListNodes across site collections' {
    It 'gives the same list GUID in two site collections two nodes (sites from one template share library GUIDs)' {
        $m = New-SpoModel -TenantId 't'
        $list = [pscustomobject]@{ Id = '729B27BF-84E8-453C-BDE1-FA5DB3F9BC1E'; Title = 'Site Pages'; BaseTemplate = 119; ItemCount = 1; HasUniqueRoleAssignments = $false; RootFolder = @{ ServerRelativeUrl = '/sites/a/SitePages' } }
        foreach ($site in 'site-a', 'site-b') {
            $entry = @{ web = [pscustomobject]@{ Title = $site; Url = "https://t/$site" }; lists = @(@{ list = $list; roleAssignments = @() }) }
            Add-SpoListNodes -Model $m -WebEntry $entry -WebNodeId $site -SiteId $site
        }
        $ids = @($m.nodes | ForEach-Object id)
        $ids.Count | Should -Be 2
        $ids[0] | Should -Not -Be $ids[1]
        $ids | Should -Not -Contain '729b27bf-84e8-453c-bde1-fa5db3f9bc1e'
        @($m.nodes | ForEach-Object { $_.extendedAttributes.listId } | Select-Object -Unique) | Should -Be @('729b27bf-84e8-453c-bde1-fa5db3f9bc1e')
        @($m.edges | ForEach-Object childResourceId) | Should -Be $ids
    }
}