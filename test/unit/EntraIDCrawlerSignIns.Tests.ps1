#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for tools/crawlers/entra-id/EntraIDCrawler.SignIns.ps1:
    sign-ins as rows for ingest/activity-observations.

.DESCRIPTION
    Pure functions against in-memory Graph fixtures, no mocks. What is pinned:
    the row's moment is the NEWEST of what the source reports (not the first, not
    the interactive one), the separate timestamps keep the names the API reads,
    an account without any moment gets no row, and a successful sign-in to an
    application is never mixed with a failed one.

.USAGE
    Invoke-Pester -Path test/unit/EntraIDCrawlerSignIns.Tests.ps1 -Output Detailed
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'entra-id' 'EntraIDCrawler.SignIns.ps1')
    $script:Measured = '2026-12-16T06:00:00.000Z'

    function New-SignInEvent {
        param([string]$User = 'u1', [string]$App = 'a1', [string]$At, $ErrorCode = 0, [switch]$NoStatus)
        $ev = [ordered]@{ userId = $User; appId = $App; createdDateTime = $At }
        if (-not $NoStatus) { $ev['status'] = [pscustomobject]@{ errorCode = $ErrorCode } }
        [pscustomobject]$ev
    }
}

Describe 'Get-EntraNewestMoment' {

    It 'returns the newest moment wherever it sits in the list' {
        Get-EntraNewestMoment -Moment @('2026-01-01T00:00:00Z', '2026-03-01T00:00:00Z', '2026-02-01T00:00:00Z') |
            Should -Be '2026-03-01T00:00:00.000Z'
        Get-EntraNewestMoment -Moment @('2026-03-01T00:00:00Z', '2026-01-01T00:00:00Z') |
            Should -Be '2026-03-01T00:00:00.000Z'
    }

    It 'skips empty values instead of treating them as the oldest or the newest' {
        Get-EntraNewestMoment -Moment @($null, '', '2026-01-01T12:30:00Z', $null) | Should -Be '2026-01-01T12:30:00.000Z'
    }

    It 'returns $null when there is no moment at all' {
        Get-EntraNewestMoment -Moment @($null, '') | Should -BeNullOrEmpty
        Get-EntraNewestMoment -Moment @()          | Should -BeNullOrEmpty
        Get-EntraNewestMoment                      | Should -BeNullOrEmpty
    }

    It 'skips text that is no moment' {
        Get-EntraNewestMoment -Moment @('never', '2026-01-01T00:00:00Z') | Should -Be '2026-01-01T00:00:00.000Z'
        Get-EntraNewestMoment -Moment @('never')                         | Should -BeNullOrEmpty
    }

    It 'reads a DateTime the way ConvertFrom-Json delivers it, in UTC' {
        $utc = [datetime]::new(2026, 5, 1, 10, 0, 0, [System.DateTimeKind]::Utc)
        Get-EntraNewestMoment -Moment @($utc, '2026-04-01T00:00:00Z') | Should -Be '2026-05-01T10:00:00.000Z'
    }

    It 'compares across offsets by the instant, not by the text' {
        # 23:00 at +02:00 is 21:00 UTC: older than 22:00 UTC, though its text sorts later.
        Get-EntraNewestMoment -Moment @('2026-05-01T23:00:00+02:00', '2026-05-01T22:00:00Z') |
            Should -Be '2026-05-01T22:00:00.000Z'
        Get-EntraNewestMoment -Moment @([datetimeoffset]::Parse('2026-05-01T23:00:00+02:00')) |
            Should -Be '2026-05-01T21:00:00.000Z'
    }

    It 'reads text without an offset as UTC, whatever the machine''s time zone' {
        Get-EntraNewestMoment -Moment @('2026-05-01T10:00:00') | Should -Be '2026-05-01T10:00:00.000Z'
    }
}

Describe 'ConvertTo-EntraSignInActivityRecord' {

    It 'returns $null when the user has no signInActivity' {
        ConvertTo-EntraSignInActivityRecord -User ([pscustomobject]@{ id = 'u1' }) -MeasuredAt $script:Measured |
            Should -BeNullOrEmpty
    }

    It 'returns $null when signInActivity carries no timestamps: never signed in is no row' {
        $user = [pscustomobject]@{ id = 'u1'; signInActivity = [pscustomobject]@{} }
        ConvertTo-EntraSignInActivityRecord -User $user -MeasuredAt $script:Measured | Should -BeNullOrEmpty
    }

    It 'builds one latest-sign-in observation without a target' {
        $user = [pscustomobject]@{ id = 'u1'; signInActivity = [pscustomobject]@{ lastSignInDateTime = '2026-05-01T00:00:00Z' } }
        $rec = ConvertTo-EntraSignInActivityRecord -User $user -MeasuredAt $script:Measured
        $rec['principalId']     | Should -Be 'u1'
        $rec['activityType']    | Should -Be 'SignIn'
        $rec['observationKind'] | Should -Be 'LastKnown'
        $rec['lastObservedAt']  | Should -Be '2026-05-01T00:00:00.000Z'
        $rec['measuredAt']      | Should -Be $script:Measured
        $rec.ContainsKey('resourceId') | Should -BeFalse
        $rec.ContainsKey('outcome')    | Should -BeFalse   # the ingest's default: Success
        $rec.ContainsKey('eventCount') | Should -BeFalse
    }

    It 'takes the newest of the three timestamps as the moment: <Name>' -ForEach @(
        @{ Name = 'non-interactive is newest'; I = '2026-01-01T00:00:00Z'; N = '2026-03-01T00:00:00Z'; S = '2026-02-01T00:00:00Z'; Want = '2026-03-01T00:00:00.000Z' }
        @{ Name = 'interactive is newest';     I = '2026-04-01T00:00:00Z'; N = '2026-03-01T00:00:00Z'; S = '2026-02-01T00:00:00Z'; Want = '2026-04-01T00:00:00.000Z' }
        @{ Name = 'successful is newest';      I = '2026-01-01T00:00:00Z'; N = $null;                  S = '2026-02-01T00:00:00Z'; Want = '2026-02-01T00:00:00.000Z' }
    ) {
        $user = [pscustomobject]@{ id = 'u1'; signInActivity = [pscustomobject]@{
            lastSignInDateTime = $I; lastNonInteractiveSignInDateTime = $N; lastSuccessfulSignInDateTime = $S } }
        (ConvertTo-EntraSignInActivityRecord -User $user -MeasuredAt $script:Measured)['lastObservedAt'] | Should -Be $Want
    }

    It 'keeps each timestamp that is present under the name the API reads, and no others' {
        $user = [pscustomobject]@{ id = 'u1'; signInActivity = [pscustomobject]@{
            lastSignInDateTime = '2026-01-01T00:00:00Z'; lastSuccessfulSignInDateTime = '2026-01-02T00:00:00Z' } }
        $detail = (ConvertTo-EntraSignInActivityRecord -User $user -MeasuredAt $script:Measured)['activityDetail']
        $detail['source']                       | Should -Be 'signInActivity'
        $detail['lastSignInDateTime']           | Should -Be '2026-01-01T00:00:00Z'
        $detail['lastSuccessfulSignInDateTime'] | Should -Be '2026-01-02T00:00:00Z'
        $detail.Contains('lastNonInteractiveSignInDateTime') | Should -BeFalse
        $detail.Count | Should -Be 3
    }
}

Describe 'ConvertTo-EntraSpActivityRecord' {

    BeforeAll { $script:Sp = [pscustomobject]@{ id = 'sp1' } }

    It 'returns $null when there is no matched activity row' {
        ConvertTo-EntraSpActivityRecord -ServicePrincipal $script:Sp -Activity $null -MeasuredAt $script:Measured |
            Should -BeNullOrEmpty
    }

    It 'returns $null when the activity row carries no usable timestamp' {
        ConvertTo-EntraSpActivityRecord -ServicePrincipal $script:Sp -Activity ([pscustomobject]@{}) -MeasuredAt $script:Measured |
            Should -BeNullOrEmpty
    }

    It 'builds the application''s latest sign-in from the primary timestamps' {
        $act = [pscustomobject]@{
            lastSignInActivity               = [pscustomobject]@{ lastSignInDateTime = '2026-02-01T00:00:00Z' }
            lastNonInteractiveSignInActivity = [pscustomobject]@{ lastSignInDateTime = '2026-02-02T00:00:00Z' }
        }
        $rec = ConvertTo-EntraSpActivityRecord -ServicePrincipal $script:Sp -Activity $act -MeasuredAt $script:Measured
        $rec['principalId']     | Should -Be 'sp1'
        $rec['activityType']    | Should -Be 'SignIn'
        $rec['observationKind'] | Should -Be 'LastKnown'
        $rec['lastObservedAt']  | Should -Be '2026-02-02T00:00:00.000Z'
        $rec['measuredAt']      | Should -Be $script:Measured
        $rec.ContainsKey('resourceId') | Should -BeFalse
        $rec['activityDetail']['source']                           | Should -Be 'servicePrincipalSignInActivities'
        $rec['activityDetail']['lastSignInDateTime']               | Should -Be '2026-02-01T00:00:00Z'
        $rec['activityDetail']['lastNonInteractiveSignInDateTime'] | Should -Be '2026-02-02T00:00:00Z'
        $rec['activityDetail'].Count | Should -Be 3
    }

    It 'counts an application that only signs in as itself: <Name>' -ForEach @(
        @{ Name = 'application auth is newest'; A = '2026-03-05T00:00:00Z'; D = '2026-03-02T00:00:00Z'; Want = '2026-03-05T00:00:00.000Z' }
        @{ Name = 'delegated client is newest'; A = '2026-03-01T00:00:00Z'; D = '2026-03-02T00:00:00Z'; Want = '2026-03-02T00:00:00.000Z' }
    ) {
        $act = [pscustomobject]@{
            applicationAuthenticationClientSignInActivity = [pscustomobject]@{ lastSignInDateTime = $A }
            delegatedClientSignInActivity                 = [pscustomobject]@{ lastSignInDateTime = $D }
        }
        $rec = ConvertTo-EntraSpActivityRecord -ServicePrincipal $script:Sp -Activity $act -MeasuredAt $script:Measured
        $rec['lastObservedAt'] | Should -Be $Want
        $rec['activityDetail']['lastApplicationAuthSignInDateTime'] | Should -Be $A
        $rec['activityDetail']['lastDelegatedClientSignInDateTime'] | Should -Be $D
        $rec['activityDetail'].Contains('lastSignInDateTime') | Should -BeFalse
    }

    It 'emits the record for a single client-variant timestamp' {
        $act = [pscustomobject]@{ applicationAuthenticationClientSignInActivity = [pscustomobject]@{ lastSignInDateTime = '2026-04-01T00:00:00Z' } }
        $rec = ConvertTo-EntraSpActivityRecord -ServicePrincipal $script:Sp -Activity $act -MeasuredAt $script:Measured
        $rec['lastObservedAt'] | Should -Be '2026-04-01T00:00:00.000Z'
        $rec['activityDetail'].Count | Should -Be 2
    }
}

Describe 'Add-EntraSignInEventToAggregate' {

    BeforeAll { $script:Map = @{ a1 = 'sp1' } }

    It 'returns $false and leaves the aggregate untouched when userId or appId is missing' {
        $agg = @{}
        Add-EntraSignInEventToAggregate -SignInEvent ([pscustomobject]@{ appId = 'a1' })  -Aggregate $agg -AppIdToSpId $script:Map | Should -BeFalse
        Add-EntraSignInEventToAggregate -SignInEvent ([pscustomobject]@{ userId = 'u1' }) -Aggregate $agg -AppIdToSpId $script:Map | Should -BeFalse
        $agg.Count | Should -Be 0
    }

    It 'returns $false when the appId is not in the SP index' {
        $agg = @{}
        Add-EntraSignInEventToAggregate -SignInEvent (New-SignInEvent -App 'unknown' -At '2026-01-01T00:00:00Z') -Aggregate $agg -AppIdToSpId $script:Map | Should -BeFalse
        Add-EntraSignInEventToAggregate -SignInEvent (New-SignInEvent -At '2026-01-01T00:00:00Z') -Aggregate $agg | Should -BeFalse
        $agg.Count | Should -Be 0
    }

    It 'creates one entry per user, application and outcome' {
        $agg = @{}
        Add-EntraSignInEventToAggregate -SignInEvent (New-SignInEvent -At '2026-01-01T00:00:00Z') -Aggregate $agg -AppIdToSpId $script:Map | Should -BeTrue
        $agg.Keys | Should -Be @('u1|sp1|Success')
        $agg['u1|sp1|Success'].principalId    | Should -Be 'u1'
        $agg['u1|sp1|Success'].resourceId     | Should -Be 'sp1'
        $agg['u1|sp1|Success'].outcome        | Should -Be 'Success'
        $agg['u1|sp1|Success'].lastObservedAt | Should -Be '2026-01-01T00:00:00Z'
    }

    It 'keeps the newest moment whichever order the events arrive in' {
        $forward = @{}; $backward = @{}
        foreach ($at in '2026-01-01T00:00:00Z', '2026-02-01T00:00:00Z') {
            Add-EntraSignInEventToAggregate -SignInEvent (New-SignInEvent -At $at) -Aggregate $forward -AppIdToSpId $script:Map | Should -BeTrue
        }
        foreach ($at in '2026-02-01T00:00:00Z', '2026-01-01T00:00:00Z') {
            Add-EntraSignInEventToAggregate -SignInEvent (New-SignInEvent -At $at) -Aggregate $backward -AppIdToSpId $script:Map | Should -BeTrue
        }
        $forward.Count | Should -Be 1
        $forward['u1|sp1|Success'].lastObservedAt  | Should -Be '2026-02-01T00:00:00Z'
        $backward['u1|sp1|Success'].lastObservedAt | Should -Be '2026-02-01T00:00:00Z'
    }

    It 'keeps a failed sign-in apart from a successful one, each with its own moment' {
        $agg = @{}
        Add-EntraSignInEventToAggregate -SignInEvent (New-SignInEvent -At '2026-02-01T00:00:00Z')                  -Aggregate $agg -AppIdToSpId $script:Map | Out-Null
        Add-EntraSignInEventToAggregate -SignInEvent (New-SignInEvent -At '2026-05-01T00:00:00Z' -ErrorCode 50126) -Aggregate $agg -AppIdToSpId $script:Map | Out-Null
        Add-EntraSignInEventToAggregate -SignInEvent (New-SignInEvent -At '2026-04-01T00:00:00Z' -ErrorCode 50126) -Aggregate $agg -AppIdToSpId $script:Map | Out-Null
        $agg.Count | Should -Be 2
        $agg['u1|sp1|Success'].lastObservedAt | Should -Be '2026-02-01T00:00:00Z'
        $agg['u1|sp1|Failure'].lastObservedAt | Should -Be '2026-05-01T00:00:00Z'
        $agg['u1|sp1|Failure'].outcome        | Should -Be 'Failure'
    }

    It 'reads an event without a status as failed: only errorCode 0 is a sign-in' {
        $agg = @{}
        Add-EntraSignInEventToAggregate -SignInEvent (New-SignInEvent -At '2026-03-01T00:00:00Z' -NoStatus) -Aggregate $agg -AppIdToSpId $script:Map | Should -BeTrue
        $agg.Keys | Should -Be @('u1|sp1|Failure')
    }

    It 'reads errorCode 0 that arrives as text as a successful sign-in' {
        $agg = @{}
        Add-EntraSignInEventToAggregate -SignInEvent (New-SignInEvent -At '2026-03-01T00:00:00Z' -ErrorCode '0') -Aggregate $agg -AppIdToSpId $script:Map | Out-Null
        $agg.Keys | Should -Be @('u1|sp1|Success')
    }

    It 'keeps two users and two applications apart' {
        $agg = @{}; $map = @{ a1 = 'sp1'; a2 = 'sp2' }
        Add-EntraSignInEventToAggregate -SignInEvent (New-SignInEvent -User 'u1' -App 'a1' -At '2026-01-01T00:00:00Z') -Aggregate $agg -AppIdToSpId $map | Out-Null
        Add-EntraSignInEventToAggregate -SignInEvent (New-SignInEvent -User 'u2' -App 'a1' -At '2026-01-02T00:00:00Z') -Aggregate $agg -AppIdToSpId $map | Out-Null
        Add-EntraSignInEventToAggregate -SignInEvent (New-SignInEvent -User 'u1' -App 'a2' -At '2026-01-03T00:00:00Z') -Aggregate $agg -AppIdToSpId $map | Out-Null
        ($agg.Keys | Sort-Object) | Should -Be @('u1|sp1|Success', 'u1|sp2|Success', 'u2|sp1|Success')
    }
}

Describe 'ConvertTo-EntraAppSignInRecords' {

    It 'returns an empty list for an empty aggregate' {
        $out = ConvertTo-EntraAppSignInRecords -Aggregate @{} -MeasuredAt $script:Measured
        @($out).Count | Should -Be 0
    }

    It 'turns each entry into a latest-sign-in observation on the application' {
        $agg = @{}; $map = @{ a1 = 'sp1' }
        Add-EntraSignInEventToAggregate -SignInEvent (New-SignInEvent -At '2026-02-01T08:00:00Z')                  -Aggregate $agg -AppIdToSpId $map | Out-Null
        Add-EntraSignInEventToAggregate -SignInEvent (New-SignInEvent -At '2026-05-01T09:00:00Z' -ErrorCode 50126) -Aggregate $agg -AppIdToSpId $map | Out-Null
        $out = ConvertTo-EntraAppSignInRecords -Aggregate $agg -MeasuredAt $script:Measured
        $out.Count | Should -Be 2

        $ok = $out | Where-Object { $_.outcome -eq 'Success' }
        $ok.principalId     | Should -Be 'u1'
        $ok.resourceId      | Should -Be 'sp1'
        $ok.activityType    | Should -Be 'SignIn'
        $ok.observationKind | Should -Be 'LastKnown'
        $ok.lastObservedAt  | Should -Be '2026-02-01T08:00:00.000Z'
        $ok.measuredAt      | Should -Be $script:Measured
        $ok.activityDetail.source | Should -Be 'signInLogs'
        $ok.ContainsKey('eventCount') | Should -BeFalse

        ($out | Where-Object { $_.outcome -eq 'Failure' }).lastObservedAt | Should -Be '2026-05-01T09:00:00.000Z'
    }

    It 'returns a list for a single entry, so the caller can count it' {
        $agg = @{ 'u1|sp1|Success' = @{ principalId = 'u1'; resourceId = 'sp1'; outcome = 'Success'; lastObservedAt = '2026-02-01T08:00:00Z' } }
        $out = ConvertTo-EntraAppSignInRecords -Aggregate $agg -MeasuredAt $script:Measured
        $out.Count | Should -Be 1
        $out[0].principalId | Should -Be 'u1'
    }

    It 'leaves out an entry whose moment is no moment: the row could not be stored' {
        $agg = @{
            'u1|sp1|Success' = @{ principalId = 'u1'; resourceId = 'sp1'; outcome = 'Success'; lastObservedAt = $null }
            'u2|sp1|Success' = @{ principalId = 'u2'; resourceId = 'sp1'; outcome = 'Success'; lastObservedAt = '2026-02-01T08:00:00Z' }
        }
        $out = ConvertTo-EntraAppSignInRecords -Aggregate $agg -MeasuredAt $script:Measured
        $out.Count | Should -Be 1
        $out[0].principalId | Should -Be 'u2'
    }
}

Describe 'Get-EntraMeasurementMoment' {

    It 'gives the current moment in UTC, in the form the ingest stores' {
        $before = [datetime]::UtcNow.AddSeconds(-1)
        $moment = Get-EntraMeasurementMoment
        $moment | Should -Match '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$'
        $parsed = [datetimeoffset]::Parse($moment, [cultureinfo]::InvariantCulture).UtcDateTime
        $parsed | Should -BeGreaterThan $before
        $parsed | Should -BeLessThan ([datetime]::UtcNow.AddSeconds(1))
    }
}
