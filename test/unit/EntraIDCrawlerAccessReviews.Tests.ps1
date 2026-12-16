#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for the incremental access-review phase of the Entra ID
    crawler (EntraIDCrawler.AccessReviews.ps1 + Sync-EntraGovernanceReviews).

.DESCRIPTION
    The access-review API is throttled to roughly one call per 17 s on a large
    tenant, so the phase must not re-read finished review rounds, must never
    lose stored rounds it did not re-read, and must stop within a time budget
    and resume where it stopped. Every test below pins one of those promises.

    Graph (Invoke-FGGetRequest), the ingest boundary (Invoke-CrawlerIngestBatch)
    and the stored-state / cursor calls are mocked; the decision logic and the
    record shapers run for real.

.USAGE
    Invoke-Pester -Path test/unit/EntraIDCrawlerAccessReviews.Tests.ps1 -Output Detailed
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $script:entraDir = Join-Path $script:repoRoot 'tools' 'crawlers' 'entra-id'

    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'Invoke-CrawlerIngest.ps1')
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'shared' 'Invoke-CrawlerDeltaToken.ps1')
    . (Join-Path $script:entraDir 'EntraIDCrawler.Functions.ps1')
    . (Join-Path $script:entraDir 'EntraIDCrawler.Transform.ps1')
    . (Join-Path $script:entraDir 'EntraIDCrawler.Phases.ps1')
    . (Join-Path $script:entraDir 'EntraIDCrawler.ReviewRecords.ps1')
    . (Join-Path $script:entraDir 'EntraIDCrawler.AccessReviews.ps1')

    $script:ApiKey     = 'fgc_testkey'
    $script:ApiBaseUrl = 'https://example.test/api'
    $script:JobId      = 0

    function Invoke-FGGetRequest { param([string]$URI, [int]$MaxRetries, [int]$TimeoutSec) }

    $script:ap = '11111111-2222-3333-4444-555555555555'

    # An access-package-scoped review definition.
    function New-TestDef {
        param([string]$Id, [string]$Status = 'InProgress', [bool]$AutoApply = $false)
        [pscustomobject]@{
            id            = $Id
            displayName   = "Review $Id"
            status        = $Status
            resourceScope = [pscustomobject]@{ query = "/identityGovernance/entitlementManagement/accessPackages/$($script:ap)/assignments" }
            settings      = [pscustomobject]@{ autoApplyDecisionsEnabled = $AutoApply }
        }
    }

    # Stored state as the API returns it: one campaign per round.
    function New-TestState {
        param([object[]]$Rows)
        # @(@('i1', 'rd1', 'Applied')) flattens to one row's three strings: re-wrap it.
        if ($Rows.Count -gt 0 -and $Rows[0] -is [string]) { $Rows = @(, $Rows) }
        ConvertTo-EntraCertificationState -Campaigns @($Rows | ForEach-Object {
            [pscustomobject]@{ id = $_[0]; seriesId = $_[1]; campaignStatus = $_[2] }
        })
    }

    # One decision per round, named after the round, so uploads are traceable.
    function Set-TestDecisions {
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match '/instances/([^/]+)/decisions' } -MockWith {
            $null = $URI -match '/instances/([^/]+)/decisions'
            @([pscustomobject]@{ id = "dec-$($Matches[1])"; decision = 'Approve'; principal = [pscustomobject]@{ id = 'u1'; displayName = 'Alice' } })
        }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'contactedReviewers' } -MockWith { @() }
    }

    function Reset-ReviewTestState {
        $script:phaseErrors = [System.Collections.Generic.List[string]]::new()
        $script:phases      = [System.Collections.Generic.List[object]]::new()
        $script:sent        = [System.Collections.Generic.List[object]]::new()
        $script:said        = [System.Collections.Generic.List[string]]::new()
        Mock Write-Host { $script:said.Add([string]$Object) }
        Mock Invoke-CrawlerIngestBatch -MockWith {
            $script:sent.Add([pscustomobject]@{ Endpoint = $Endpoint; SyncMode = $SyncMode; Scope = $Scope; Records = @($Records | Where-Object { $null -ne $_ }); DeletedIds = @($DeletedIds | Where-Object { $null -ne $_ }) })
            @{ inserted = @($Records).Count; updated = 0; deleted = 0 }
        }
        Mock Get-FGDeltaToken -MockWith { $null }
        Mock Set-FGDeltaToken -MockWith { }
        Mock Remove-FGDeltaToken -MockWith { }
    }

    # The rounds that were uploaded, as "<roundId>:<recordCount>".
    function Get-Uploads {
        @($script:sent | Where-Object { $_.Endpoint -eq 'ingest/governance/certifications' } |
            ForEach-Object { "$($_.Scope.certificationCampaignId):$(@($_.Records).Count)" })
    }

    # What was sent to one of the two campaign endpoints.
    function Get-Sent {
        param([string]$Entity)
        @($script:sent | Where-Object { $_.Endpoint -eq "ingest/governance/$Entity" })
    }
}

Describe 'ConvertTo-EntraCertificationState' {
    It 'indexes the stored campaigns by round and by review, and drops rows without an id' {
        $s = ConvertTo-EntraCertificationState -Campaigns @(
            [pscustomobject]@{ id = 'i1'; seriesId = 'd1'; campaignStatus = 'Applied' }
            [pscustomobject]@{ id = 'i2'; seriesId = 'd1'; campaignStatus = $null }
            [pscustomobject]@{ id = 'i3'; seriesId = 'd2'; campaignStatus = 'Completed' }
            [pscustomobject]@{ id = $null; seriesId = 'd3'; campaignStatus = 'Applied' }
            $null
        )
        @($s.ByInstance.Keys | Sort-Object) | Should -Be @('i1', 'i2', 'i3')
        $s.ByInstance['i1'].status | Should -Be 'Applied'
        $s.ByInstance['i2'].status | Should -Be ''
        $s.ByInstance['i3'].definitionId | Should -Be 'd2'
        @($s.ByDefinition['d1'].id) | Should -Be @('i1', 'i2')
        $s.ByDefinition.ContainsKey('d3') | Should -BeFalse
    }
}

Describe 'Get-EntraCertificationState' {
    It 'asks the API for this system and indexes the answer' {
        Mock Invoke-RestMethod -MockWith {
            [pscustomobject]@{ campaigns = @([pscustomobject]@{ id = 'i1'; seriesId = 'd1'; campaignStatus = 'Applied' }) }
        }
        $s = Get-EntraCertificationState -SystemId 42
        $s.ByInstance['i1'].status | Should -Be 'Applied'
        $s.ByInstance['i1'].definitionId | Should -Be 'd1'
        Should -Invoke Invoke-RestMethod -Times 1 -Exactly -ParameterFilter { $Uri -eq 'https://example.test/api/crawlers/certification-state?systemId=42' }
    }

    It 'returns $null — "know nothing" — when the API cannot answer' {
        Mock Write-Host { }
        Mock Invoke-RestMethod -MockWith { throw '404' }
        Get-EntraCertificationState -SystemId 42 | Should -BeNullOrEmpty
    }
}

Describe 'Test-EntraReviewInstanceSettled' {
    It 'is settled only when finished AND unchanged since it was stored' -ForEach @(
        @{ now = 'Completed';  stored = 'Completed';  expected = $true }
        @{ now = 'Applied';    stored = 'Applied';    expected = $true }
        @{ now = 'Applied';    stored = 'Completed';  expected = $false }  # auto-apply ran since: read once more
        @{ now = 'InProgress'; stored = 'InProgress'; expected = $false }  # reviewers still deciding
        @{ now = 'Completed';  stored = '';           expected = $false }  # stored rows disagreed on the status
    ) {
        Test-EntraReviewInstanceSettled -Instance ([pscustomobject]@{ status = $now }) -Stored @{ status = $stored } | Should -Be $expected
    }

    It 'is never settled when the round is not stored' {
        Test-EntraReviewInstanceSettled -Instance ([pscustomobject]@{ status = 'Applied' }) -Stored $null | Should -BeFalse
    }
}

Describe 'Test-EntraReviewDefinitionSettled' {
    It 'skips a Completed review whose stored rounds are all final' {
        $def = New-TestDef -Id 'rd1' -Status 'Completed'
        Test-EntraReviewDefinitionSettled -Definition $def -Known @(@{ status = 'Completed' }, @{ status = 'Applied' }) | Should -BeTrue
    }

    It 'does not skip a review that is still running, even when every stored round is final' {
        $def = New-TestDef -Id 'rd1' -Status 'InProgress'
        Test-EntraReviewDefinitionSettled -Definition $def -Known @(@{ status = 'Applied' }) | Should -BeFalse
    }

    It 'does not skip a Completed review it has no stored rounds for' {
        Test-EntraReviewDefinitionSettled -Definition (New-TestDef -Id 'rd1' -Status 'Completed') -Known @() | Should -BeFalse
    }

    It 'does not skip a Completed review with a round that is not final' {
        $def = New-TestDef -Id 'rd1' -Status 'Completed'
        Test-EntraReviewDefinitionSettled -Definition $def -Known @(@{ status = 'Applied' }, @{ status = 'InProgress' }) | Should -BeFalse
    }

    It 'treats a Completed round of an auto-applying review as not final yet, but an Applied one as final' {
        $def = New-TestDef -Id 'rd1' -Status 'Completed' -AutoApply $true
        Test-EntraReviewDefinitionSettled -Definition $def -Known @(@{ status = 'Completed' }) | Should -BeFalse
        Test-EntraReviewDefinitionSettled -Definition $def -Known @(@{ status = 'Applied' }) | Should -BeTrue
    }
}

Describe 'Get-EntraReviewDefinitionOrder' {
    BeforeAll {
        $script:defs = @('rd-c', 'rd-a', 'rd-b') | ForEach-Object { [pscustomobject]@{ id = $_ } }
    }

    It 'sorts by id without a cursor' {
        @((Get-EntraReviewDefinitionOrder -Definitions $script:defs).id) | Should -Be @('rd-a', 'rd-b', 'rd-c')
    }

    It 'starts right after the cursor and wraps around' {
        @((Get-EntraReviewDefinitionOrder -Definitions $script:defs -Cursor 'rd-a').id) | Should -Be @('rd-b', 'rd-c', 'rd-a')
    }

    It 'starts after where the cursor would sit when that review is gone' {
        @((Get-EntraReviewDefinitionOrder -Definitions $script:defs -Cursor 'rd-bb').id) | Should -Be @('rd-c', 'rd-a', 'rd-b')
    }

    It 'starts at the beginning when the cursor is past the last review' {
        @((Get-EntraReviewDefinitionOrder -Definitions $script:defs -Cursor 'rd-z').id) | Should -Be @('rd-a', 'rd-b', 'rd-c')
    }

    It 'orders ordinally, as the cursor is compared' {
        @((Get-EntraReviewDefinitionOrder -Definitions @([pscustomobject]@{ id = 'a' }, [pscustomobject]@{ id = 'B' })).id) | Should -Be @('B', 'a')
    }

    It 'returns nothing for no definitions' {
        @(Get-EntraReviewDefinitionOrder -Definitions @()).Count | Should -Be 0
    }
}

Describe 'Sync-EntraGovernanceReviews (incremental)' {
    BeforeEach { Reset-ReviewTestState }

    It 'reads only the rounds that can still change, skips finished reviews, and removes vanished rounds' {
        # rd1: a running recurring review. i1 finished and stored as such (skip);
        #      i2 still running (read); i4 new and finished (read).
        # rd2: a Completed review whose only round is stored as Applied (not even listed).
        # i9:  stored for a review that no longer exists in Entra (removed).
        Mock Get-EntraCertificationState -MockWith {
            New-TestState -Rows @(@('i1', 'rd1', 'Applied'), @('i2', 'rd1', 'InProgress'), @('i3', 'rd2', 'Applied'), @('i9', 'rd9', 'Completed'))
        }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @((New-TestDef -Id 'rd1'), (New-TestDef -Id 'rd2' -Status 'Completed')) }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd1/instances\?' } -MockWith {
            @([pscustomobject]@{ id = 'i1'; status = 'Applied' }, [pscustomobject]@{ id = 'i2'; status = 'InProgress' }, [pscustomobject]@{ id = 'i4'; status = 'Completed' })
        }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd2/instances\?' } -MockWith { throw 'must not be listed' }
        Set-TestDecisions

        Sync-EntraGovernanceReviews -SystemId 3

        $script:phaseErrors.Count | Should -Be 0
        @(Get-Uploads | Sort-Object) | Should -Be @('i2:1', 'i4:1', 'i9:0')
        @(Get-Sent 'certifications' | Where-Object { $_.SyncMode -ne 'full' }).Count | Should -Be 0
        # The two rounds that were read became campaigns; the vanished one was removed.
        @(Get-Sent 'certification-campaigns' | ForEach-Object { $_.Records.id } | Sort-Object) | Should -Be @('i2', 'i4')
        @(Get-Sent 'certification-campaigns' | ForEach-Object { $_.DeletedIds }) | Should -Be @('i9')
        Should -Invoke Invoke-FGGetRequest -ParameterFilter { $URI -match '/decisions' } -Exactly -Times 2
        Should -Invoke Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd2/instances' } -Exactly -Times 0
        ($script:said -join "`n") | Should -Match ([regex]::Escape('Review rounds: 2 read (2 decisions), 1 finished and unchanged, 1 finished review(s) skipped, 0 failed, 1 removed'))
    }

    It 'uploads each round as a full sync scoped to its campaign, carrying its own decisions' {
        Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @() }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @(New-TestDef -Id 'rd1') }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd1/instances\?' } -MockWith {
            @([pscustomobject]@{ id = 'i1'; status = 'InProgress' }, [pscustomobject]@{ id = 'i2'; status = 'Completed' })
        }
        Set-TestDecisions

        Sync-EntraGovernanceReviews -SystemId 3

        $byRound = @{}; foreach ($s in (Get-Sent 'certifications')) { $byRound[$s.Scope.certificationCampaignId] = $s }
        $byRound['i1'].Records[0].id | Should -Be 'dec-i1'
        $byRound['i1'].SyncMode | Should -Be 'full'
        $byRound['i1'].Scope.Count | Should -Be 1
        $byRound['i2'].Records[0].id | Should -Be 'dec-i2'
        $byRound['i2'].Records[0].resourceId | Should -Be $script:ap
        $byRound['i1'].Records[0].certificationCampaignId | Should -Be 'i1'
        $byRound['i2'].Records[0].certificationCampaignId | Should -Be 'i2'
    }

    It 'sends the decisions first, then the campaign that marks the round as stored, then its reviewers' {
        Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @() }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @(New-TestDef -Id 'rd1' -AutoApply $true) }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd1/instances\?' } -MockWith {
            @([pscustomobject]@{ id = 'i1'; status = 'InProgress'; startDateTime = '2026-10-01T00:00:00Z'; endDateTime = '2026-10-15T00:00:00Z' })
        }
        Set-TestDecisions
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'contactedReviewers' } -MockWith {
            @([pscustomobject]@{ id = 'r-ann'; displayName = 'Ann'; userPrincipalName = 'ann@x' }, [pscustomobject]@{ id = 'r-bob'; displayName = 'Bob' })
        }

        Sync-EntraGovernanceReviews -SystemId 3

        @($script:sent | ForEach-Object { $_.Endpoint -replace '^ingest/governance/', '' }) |
            Should -Be @('certifications', 'certification-campaigns', 'certification-reviewers')
        $campaign = (Get-Sent 'certification-campaigns')[0]
        $campaign.SyncMode | Should -Be 'delta'
        $c = $campaign.Records[0]
        $c.id | Should -Be 'i1'
        $c.externalId | Should -Be 'i1'
        $c.displayName | Should -Be 'Review rd1'
        $c.seriesId | Should -Be 'rd1'
        $c.seriesDisplayName | Should -Be 'Review rd1'
        $c.campaignStatus | Should -Be 'InProgress'
        $c.campaignType | Should -Be 'AccessPackageAssignment'
        $c.startDateTime | Should -Be '2026-10-01T00:00:00Z'
        $c.endDateTime | Should -Be '2026-10-15T00:00:00Z'
        $c.extendedAttributes.autoApplyDecisions | Should -BeTrue
        $c.extendedAttributes.defaultDecision | Should -Be 'None'

        $reviewers = (Get-Sent 'certification-reviewers')[0]
        $reviewers.SyncMode | Should -Be 'full'
        $reviewers.Scope.certificationCampaignId | Should -Be 'i1'
        @($reviewers.Records.principalId) | Should -Be @('r-ann', 'r-bob')
        @($reviewers.Records.certificationCampaignId) | Should -Be @('i1', 'i1')
        $reviewers.Records[0].principalDisplayName | Should -Be 'Ann'
        $reviewers.Records[0].extendedAttributes.userPrincipalName | Should -Be 'ann@x'
        $reviewers.Records[1].Contains('extendedAttributes') | Should -BeFalse
    }

    It 'replaces the stored reviewers with none when Entra says nobody was contacted' {
        Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @() }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @(New-TestDef -Id 'rd1') }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd1/instances\?' } -MockWith { @([pscustomobject]@{ id = 'i1'; status = 'InProgress' }) }
        Set-TestDecisions

        Sync-EntraGovernanceReviews -SystemId 3

        $reviewers = @(Get-Sent 'certification-reviewers')
        $reviewers.Count | Should -Be 1
        $reviewers[0].Scope.certificationCampaignId | Should -Be 'i1'
        @($reviewers[0].Records).Count | Should -Be 0
    }

    It 'leaves the stored reviewers alone when they cannot be read, and still uploads the round' {
        Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @() }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @(New-TestDef -Id 'rd1') }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd1/instances\?' } -MockWith { @([pscustomobject]@{ id = 'i1'; status = 'InProgress' }) }
        Set-TestDecisions
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'contactedReviewers' } -MockWith { throw 'HTTP 403' }

        Sync-EntraGovernanceReviews -SystemId 3

        @(Get-Uploads) | Should -Be @('i1:1')
        @(Get-Sent 'certification-campaigns').Count | Should -Be 1
        @(Get-Sent 'certification-reviewers').Count | Should -Be 0
    }

    It 'counts the round as read when only the reviewers upload fails' {
        Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @() }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @(New-TestDef -Id 'rd1') }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd1/instances\?' } -MockWith { @([pscustomobject]@{ id = 'i1'; status = 'InProgress' }) }
        Set-TestDecisions
        Mock Invoke-CrawlerIngestBatch -ParameterFilter { $Endpoint -match 'certification-reviewers' } -MockWith { throw 'HTTP 500' }

        Sync-EntraGovernanceReviews -SystemId 3

        ($script:said -join "`n") | Should -Match '1 read \(1 decisions\).*0 failed'
        ($script:said -join "`n") | Should -Match 'Upload of the reviewers of round i1 failed'
    }

    It 'counts the round as failed when its campaign cannot be stored, so the next run reads it again' {
        Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @() }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @(New-TestDef -Id 'rd1') }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd1/instances\?' } -MockWith { @([pscustomobject]@{ id = 'i1'; status = 'Completed' }) }
        Set-TestDecisions
        Mock Invoke-CrawlerIngestBatch -ParameterFilter { $Endpoint -match 'certification-campaigns' } -MockWith { throw 'HTTP 500' }

        Sync-EntraGovernanceReviews -SystemId 3

        # The decisions went in; without a stored campaign the round is not known as read.
        @(Get-Uploads) | Should -Be @('i1:1')
        @(Get-Sent 'certification-reviewers').Count | Should -Be 0
        ($script:said -join "`n") | Should -Match '0 read \(0 decisions\).*1 failed'
        ($script:said -join "`n") | Should -Match 'Upload of review round i1 failed'
    }

    It 'stores no campaign for a round whose decisions cannot be uploaded' {
        # The stored campaign is what tells the next run a finished round is in:
        # it must never be there without its decisions.
        Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @() }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @(New-TestDef -Id 'rd1') }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd1/instances\?' } -MockWith { @([pscustomobject]@{ id = 'i1'; status = 'Completed' }) }
        Set-TestDecisions
        Mock Invoke-CrawlerIngestBatch -ParameterFilter { $Endpoint -match 'governance/certifications$' } -MockWith { throw 'HTTP 500' }

        Sync-EntraGovernanceReviews -SystemId 3

        @($script:sent).Count | Should -Be 0
        ($script:said -join "`n") | Should -Match '0 read \(0 decisions\).*1 failed'
    }

    It 'removes the decisions of a vanished round before its campaign' {
        Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @(@('i9', 'rd9', 'Completed')) }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @() }

        Sync-EntraGovernanceReviews -SystemId 3

        @($script:sent | ForEach-Object { $_.Endpoint -replace '^ingest/governance/', '' }) | Should -Be @('certifications', 'certification-campaigns')
        @(Get-Uploads) | Should -Be @('i9:0')
        @((Get-Sent 'certification-campaigns')[0].DeletedIds) | Should -Be @('i9')
        ($script:said -join "`n") | Should -Match '1 removed'
    }

    It 'keeps the campaign of a vanished round when its decisions cannot be removed, so the next run tries again' {
        Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @(@('i9', 'rd9', 'Completed')) }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @() }
        Mock Invoke-CrawlerIngestBatch -ParameterFilter { $Endpoint -match 'governance/certifications$' } -MockWith { throw 'HTTP 500' }

        Sync-EntraGovernanceReviews -SystemId 3

        @($script:sent).Count | Should -Be 0
        ($script:said -join "`n") | Should -Match '0 removed'
    }

    It 'does not count a vanished round as removed when its campaign cannot be removed' {
        Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @(@('i9', 'rd9', 'Completed')) }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @() }
        Mock Invoke-CrawlerIngestBatch -ParameterFilter { $Endpoint -match 'certification-campaigns' } -MockWith { throw 'HTTP 500' }

        Sync-EntraGovernanceReviews -SystemId 3

        @(Get-Uploads) | Should -Be @('i9:0')
        ($script:said -join "`n") | Should -Match '0 removed'
        ($script:said -join "`n") | Should -Match 'Removal of review round i9 failed'
    }

    It 'keeps a stored round whose decisions cannot be read, instead of emptying it' {
        Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @(@('i1', 'rd1', 'InProgress')) }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @(New-TestDef -Id 'rd1') }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd1/instances\?' } -MockWith { @([pscustomobject]@{ id = 'i1'; status = 'InProgress' }) }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match '/decisions' } -MockWith { throw 'HTTP 400 bad decisions' }

        Sync-EntraGovernanceReviews -SystemId 3

        @(Get-Uploads).Count | Should -Be 0
        ($script:said -join "`n") | Should -Match '0 read \(0 decisions\), 0 finished and unchanged, 0 finished review\(s\) skipped, 1 failed, 0 removed'
    }

    It 'keeps the stored rounds of a review whose rounds cannot be listed' {
        Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @(@('i1', 'rd1', 'Applied'), @('i2', 'rd1', 'InProgress')) }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @(New-TestDef -Id 'rd1') }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd1/instances\?' } -MockWith { throw 'HTTP 429 gave up' }

        Sync-EntraGovernanceReviews -SystemId 3

        @(Get-Uploads).Count | Should -Be 0
    }

    It 'removes a stored round that its (still existing) review no longer lists' {
        Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @(@('i1', 'rd1', 'Applied'), @('i-old', 'rd1', 'Applied')) }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @(New-TestDef -Id 'rd1') }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd1/instances\?' } -MockWith { @([pscustomobject]@{ id = 'i1'; status = 'Applied' }) }

        Sync-EntraGovernanceReviews -SystemId 3

        @(Get-Uploads) | Should -Be @('i-old:0')
    }

    It 'reads every round and removes nothing when the stored state is unknown' {
        Mock Get-EntraCertificationState -MockWith { $null }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @(New-TestDef -Id 'rd1' -Status 'Completed') }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd1/instances\?' } -MockWith {
            @([pscustomobject]@{ id = 'i1'; status = 'Applied' }, [pscustomobject]@{ id = 'i2'; status = 'Applied' })
        }
        Set-TestDecisions

        Sync-EntraGovernanceReviews -SystemId 3

        @(Get-Uploads | Sort-Object) | Should -Be @('i1:1', 'i2:1')
    }

    It 'empties a round that has no decisions any more, without asking for its reviewers' {
        Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @(@('i1', 'rd1', 'InProgress')) }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @(New-TestDef -Id 'rd1') }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd1/instances\?' } -MockWith { @([pscustomobject]@{ id = 'i1'; status = 'Completed' }) }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match '/decisions' } -MockWith { @() }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'contactedReviewers' } -MockWith { @() }

        Sync-EntraGovernanceReviews -SystemId 3

        @(Get-Uploads) | Should -Be @('i1:0')
        # No items left to review: the campaign goes too, and nothing is upserted.
        $campaigns = @(Get-Sent 'certification-campaigns')
        $campaigns.Count | Should -Be 1
        @($campaigns[0].DeletedIds) | Should -Be @('i1')
        @($campaigns[0].Records).Count | Should -Be 0
        @(Get-Sent 'certification-reviewers').Count | Should -Be 0
        Should -Invoke Invoke-FGGetRequest -ParameterFilter { $URI -match 'contactedReviewers' } -Exactly -Times 0
    }

    It 'counts a round whose upload fails as failed and carries on with the next' {
        Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @() }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @(New-TestDef -Id 'rd1') }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd1/instances\?' } -MockWith {
            @([pscustomobject]@{ id = 'i1'; status = 'InProgress' }, [pscustomobject]@{ id = 'i2'; status = 'InProgress' })
        }
        Set-TestDecisions
        Mock Invoke-CrawlerIngestBatch -ParameterFilter { $Endpoint -match 'governance/certifications$' -and $Scope.certificationCampaignId -eq 'i1' } -MockWith { throw 'HTTP 500' }

        Sync-EntraGovernanceReviews -SystemId 3

        @(Get-Uploads) | Should -Be @('i2:1')
        @(Get-Sent 'certification-campaigns' | ForEach-Object { $_.Records.id }) | Should -Be @('i2')
        ($script:said -join "`n") | Should -Match '1 read \(1 decisions\).*1 failed'
    }

    It 'removes nothing when the definitions cannot be listed' {
        Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @(@('i1', 'rd1', 'Applied')) }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { throw 'Graph 400' }

        Sync-EntraGovernanceReviews -SystemId 3

        @(Get-Uploads).Count | Should -Be 0
        $script:phaseErrors[0] | Should -BeLike 'Governance/AccessReviews:*'
    }
}

Describe 'Sync-EntraGovernanceReviews (time budget and cursor)' {
    BeforeEach {
        Reset-ReviewTestState
        $script:clock = [datetime]'2026-12-07T01:00:00'
        Mock Get-Date -ParameterFilter { -not $Format } -MockWith { $script:clock }
    }

    It 'stops at the budget, keeps what it did not reach, and saves where it stopped' {
        Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @(@('i3', 'rd3', 'InProgress')) }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @((New-TestDef -Id 'rd1'), (New-TestDef -Id 'rd2'), (New-TestDef -Id 'rd3')) }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd1/instances\?' } -MockWith { @([pscustomobject]@{ id = 'i1'; status = 'InProgress' }) }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd2/instances\?' } -MockWith {
            @([pscustomobject]@{ id = 'i2a'; status = 'InProgress' }, [pscustomobject]@{ id = 'i2b'; status = 'InProgress' })
        }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd3/instances\?' } -MockWith { throw 'must not be listed' }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'contactedReviewers' } -MockWith { @() }
        # Reading round i2a uses up the budget (30 minutes).
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match '/decisions' } -MockWith {
            if ($URI -match 'i2a') { $script:clock = $script:clock.AddMinutes(31) }
            @([pscustomobject]@{ id = 'd'; decision = 'Approve' })
        }

        Sync-EntraGovernanceReviews -SystemId 3

        # rd1 and i2a were read; i2b and rd3 were not reached. rd3's stored round stays.
        @(Get-Uploads | Sort-Object) | Should -Be @('i1:1', 'i2a:1')
        Should -Invoke Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd3/instances' } -Exactly -Times 0
        # rd2 was not finished, so the next run starts after rd1 — and re-reads rd2.
        Should -Invoke Set-FGDeltaToken -Exactly -Times 1 -ParameterFilter { $Endpoint -eq 'accessReviews/definitions/cursor' -and $Token -eq 'rd1' }
        Should -Invoke Remove-FGDeltaToken -Exactly -Times 0
        ($script:said -join "`n") | Should -Match 'Time budget for access reviews reached'
    }

    It 'starts after the saved cursor and clears it once every review was reached' {
        Mock Get-FGDeltaToken -ParameterFilter { $Endpoint -eq 'accessReviews/definitions/cursor' } -MockWith { 'rd1' }
        Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @() }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @((New-TestDef -Id 'rd1'), (New-TestDef -Id 'rd2')) }
        $script:listed = [System.Collections.Generic.List[string]]::new()
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match '/instances\?' } -MockWith {
            $null = $URI -match 'definitions/([^/]+)/instances'
            $script:listed.Add($Matches[1]); @()
        }

        Sync-EntraGovernanceReviews -SystemId 3

        @($script:listed) | Should -Be @('rd2', 'rd1')
        Should -Invoke Remove-FGDeltaToken -Exactly -Times 1 -ParameterFilter { $Endpoint -eq 'accessReviews/definitions/cursor' }
        Should -Invoke Set-FGDeltaToken -Exactly -Times 0
    }

    It 'leaves the cursor alone when there was none and every review was reached' {
        Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @() }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @(New-TestDef -Id 'rd1') }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match '/instances\?' } -MockWith { @() }

        Sync-EntraGovernanceReviews -SystemId 3

        Should -Invoke Remove-FGDeltaToken -Exactly -Times 0
        Should -Invoke Set-FGDeltaToken -Exactly -Times 0
    }

    It 'keeps the old cursor when the budget runs out inside the very first review' {
        Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @() }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith { @(New-TestDef -Id 'rd1') }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'rd1/instances\?' } -MockWith {
            $script:clock = $script:clock.AddMinutes(31)
            @([pscustomobject]@{ id = 'i1'; status = 'InProgress' })
        }

        Sync-EntraGovernanceReviews -SystemId 3

        @(Get-Uploads).Count | Should -Be 0
        Should -Invoke Set-FGDeltaToken -Exactly -Times 0
        Should -Invoke Remove-FGDeltaToken -Exactly -Times 0
    }
}

Describe 'Sync-EntraGovernanceReviews (reporting)' {
    BeforeEach { Reset-ReviewTestState; Mock Get-EntraCertificationState -MockWith { New-TestState -Rows @() } }

    It 'reports how many definitions were skipped, why, and how many were kept' {
        # One definition of each kind makes all three numbers distinct; two no-scope
        # against one no-match tells the two counters apart.
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith {
            @(
                (New-TestDef -Id 'rd1')                                                                               # kept
                [pscustomobject]@{ id = 'rd2'; displayName = 'Quarterly'; descriptionForReviewers = 'SENTINEL-DEF-BODY' } # no scope
                [pscustomobject]@{ id = 'rd4' }                                                                       # no scope
                [pscustomobject]@{ id = 'rd3'; scope = [pscustomobject]@{ query = '/users' } }                        # no AP id
            )
        }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match '/instances\?' } -MockWith { @() }

        Sync-EntraGovernanceReviews -SystemId 3

        $out = $script:said -join "`n"
        $out | Should -Match ([regex]::Escape('4 total; skipped 2 (no scope) + 1 (no access-package id) = 3 skipped; kept 1'))
        # Two sample lines for three skips: the sample is a budget, not a per-skip log.
        @($script:said | Where-Object { $_ -match 'sample skip' }) | Should -HaveCount 2
        # SEC-2026-09 L-10: the sample names the definition, never the raw Graph object.
        $out | Should -Match ([regex]::Escape("def rd2 'Quarterly'"))
        $out | Should -Not -Match 'SENTINEL-DEF-BODY'
    }

    It 'writes progress to the transcript every 25 definitions' {
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'definitions\?' } -MockWith {
            1..26 | ForEach-Object { [pscustomobject]@{ id = ('rd{0:d2}' -f $_) } }
        }
        Sync-EntraGovernanceReviews -SystemId 3
        @($script:said | Where-Object { $_ -match 'Access reviews: \d+ of 26 definitions' }) | Should -Be @('  Access reviews: 1 of 26 definitions...', '  Access reviews: 26 of 26 definitions...')
    }
}

Describe 'Get-EntraReviewRound' {
    BeforeEach { Mock Write-Host { } }

    It 'returns each round''s decisions and the reviewers that round contacted' {
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'instances/inst1/decisions' } -MockWith { @([pscustomobject]@{ id = 'd1' }, [pscustomobject]@{ id = 'd2' }) }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'instances/inst2/decisions' } -MockWith { @([pscustomobject]@{ id = 'd3' }) }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'instances/inst1/contactedReviewers' } -MockWith {
            @([pscustomobject]@{ id = 'r-ann'; displayName = 'Ann'; userPrincipalName = 'ann@x' })
        }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'instances/inst2/contactedReviewers' } -MockWith {
            @([pscustomobject]@{ id = 'r-bob'; displayName = 'Bob' }, [pscustomobject]@{ id = 'r-cy'; displayName = 'Cy' })
        }
        $def = New-TestDef -Id 'rd1'

        $r1 = Get-EntraReviewRound -Definition $def -Instance ([pscustomobject]@{ id = 'inst1' }) -ApId 'ap-1'
        $r2 = Get-EntraReviewRound -Definition $def -Instance ([pscustomobject]@{ id = 'inst2' }) -ApId 'ap-1'

        $r1.Decisions.Count | Should -Be 2
        @($r1.Decisions.certificationCampaignId) | Should -Be @('inst1', 'inst1')
        @($r1.Decisions.resourceId) | Should -Be @('ap-1', 'ap-1')
        @($r2.Decisions.id) | Should -Be @('d3')
        @($r1.Reviewers.principalId) | Should -Be @('r-ann')
        @($r2.Reviewers.principalId) | Should -Be @('r-bob', 'r-cy')
        @($r2.Reviewers.certificationCampaignId) | Should -Be @('inst2', 'inst2')
    }

    It 'keeps the decisions when the contacted-reviewers call fails' {
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match '/decisions' } -MockWith { @([pscustomobject]@{ id = 'd1'; decision = 'Deny' }) }
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match 'contactedReviewers' } -MockWith { throw 'HTTP 403' }

        $recs = Get-EntraReviewRound -Definition (New-TestDef -Id 'rd1') -Instance ([pscustomobject]@{ id = 'inst1' }) -ApId 'ap-1'

        $recs.Decisions.Count | Should -Be 1
        $recs.Decisions[0].decision | Should -Be 'Deny'
        # Unknown, not "nobody": the caller must not replace the stored reviewers.
        $null -eq $recs.Reviewers | Should -BeTrue
    }

    It 'returns an empty list (not $null) for a round without decisions' {
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match '/decisions' } -MockWith { @() }
        $recs = Get-EntraReviewRound -Definition (New-TestDef -Id 'rd1') -Instance ([pscustomobject]@{ id = 'inst1' }) -ApId 'ap-1'
        $null -eq $recs | Should -BeFalse
        $recs.Decisions.Count | Should -Be 0
        @($recs.Reviewers).Count | Should -Be 0
    }

    It 'returns $null when the decisions cannot be read' {
        Mock Invoke-FGGetRequest -ParameterFilter { $URI -match '/decisions' } -MockWith { throw 'HTTP 400' }
        $null -eq (Get-EntraReviewRound -Definition (New-TestDef -Id 'rd1') -Instance ([pscustomobject]@{ id = 'inst1' }) -ApId 'ap-1') | Should -BeTrue
    }
}
