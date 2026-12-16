#Requires -Modules @{ ModuleName='Pester'; ModuleVersion='5.0.0' }
<#
.SYNOPSIS
    Pester unit tests for the Entra ID assignment-history phase
    (EntraIDCrawler.AssignmentHistory.ps1).

.DESCRIPTION
    The phase turns directory audit log entries into ingest/assignment-events
    records. What can go wrong is quiet: a removal read as an add, a failed
    attempt stored as a change, the group id taken from the wrong side of the
    change, or two members of one bulk entry collapsing into one row. Each of
    those has a test with a value that tells the two readings apart.

    Invoke-FGGetRequestStream, Send-IngestBatch and the progress / phase helpers
    are stubbed: no network and no SDK load.
#>

BeforeAll {
    $script:repoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    . (Join-Path $script:repoRoot 'tools' 'crawlers' 'entra-id' 'EntraIDCrawler.AssignmentHistory.ps1')

    function ConvertTo-FGDeterministicUuid { param([string]$Seed) return "uuid-of[$Seed]" }
    function Invoke-FGGetRequestStream { param($URI) throw 'stub not configured' }
    function Send-IngestBatch { param($Endpoint, $SystemId, $SyncMode, $Records) }
    function Update-CrawlerProgress { param($Step, $Pct, $Detail) }
    function Write-Phase { param($Name, $Duration, $ErrorMsg) }

    $script:User  = '6F5F7346-6c7c-484c-8e24-22d5d0ccadb0'
    $script:Group = 'D24ABF88-22ab-48ab-ae91-012103b0d80d'
    $script:Other = '23b4671d-bf56-437b-8a46-162548b70c98'

    # An audit entry shaped like the ones Entra ID returns: the member is the
    # target that carries the group in modifiedProperties; the group itself is a
    # second target without properties.
    function New-AuditEvent {
        param(
            [string]$Activity = 'Add member to group', [string]$Result = 'success', [string]$Id = 'Directory_1',
            $When = '2026-11-20T10:15:00Z', [string]$MemberId = $script:User, [string]$MemberType = 'User',
            [string]$NewGroup = "`"$($script:Group)`"", [string]$OldGroup = '', [string]$NewName = '"SYNC-VPN-Users"', [string]$OldName = '',
            $InitiatedBy = @{ app = @{ servicePrincipalId = 'sp-1'; displayName = 'Microsoft.Azure.SyncFabric' } }
        )
        return [pscustomobject]@{
            id = $Id; activityDisplayName = $Activity; result = $Result; activityDateTime = $When; initiatedBy = $InitiatedBy
            targetResources = @(
                [pscustomobject]@{ id = $MemberId; type = $MemberType; modifiedProperties = @(
                    [pscustomobject]@{ displayName = 'Group.ObjectID'; oldValue = $OldGroup; newValue = $NewGroup },
                    [pscustomobject]@{ displayName = 'Group.DisplayName'; oldValue = $OldName; newValue = $NewName }) },
                [pscustomobject]@{ id = $script:Group; type = 'Group'; modifiedProperties = @() })
        }
    }
}

Describe 'Get-EntraAssignmentHistoryDays' {
    It 'reads all 30 days Entra keeps when nothing is configured' {
        Get-EntraAssignmentHistoryDays -RawConfig @{} | Should -Be 30
        Get-EntraAssignmentHistoryDays | Should -Be 30
    }
    It 'takes a configured number of days from 1 to 30' -ForEach @(
        @{ Value = 1; Expected = 1 }, @{ Value = 7; Expected = 7 }, @{ Value = 30; Expected = 30 }, @{ Value = '14'; Expected = 14 }
    ) {
        Get-EntraAssignmentHistoryDays -RawConfig @{ assignmentHistoryDays = $Value } | Should -Be $Expected
    }
    It 'falls back to 30 for <Value>' -ForEach @(
        @{ Value = 0 }, @{ Value = 31 }, @{ Value = -3 }, @{ Value = 'many' }, @{ Value = 2.5 }, @{ Value = $null }
    ) {
        Get-EntraAssignmentHistoryDays -RawConfig @{ assignmentHistoryDays = $Value } | Should -Be 30
    }
}

Describe 'ConvertFrom-EntraAuditValue' {
    It 'takes the text out of the JSON quotes the audit log writes' {
        ConvertFrom-EntraAuditValue -Value '"SYNC-VPN-Users"' | Should -BeExactly 'SYNC-VPN-Users'
        ConvertFrom-EntraAuditValue -Value '  "abc"  ' | Should -BeExactly 'abc'
        ConvertFrom-EntraAuditValue -Value 'plain' | Should -BeExactly 'plain'
    }
    It 'gives nothing for a value that is empty, blank, missing or only quotes' {
        ConvertFrom-EntraAuditValue -Value '' | Should -BeNullOrEmpty
        ConvertFrom-EntraAuditValue -Value '   ' | Should -BeNullOrEmpty
        ConvertFrom-EntraAuditValue -Value $null | Should -BeNullOrEmpty
        ConvertFrom-EntraAuditValue -Value '""' | Should -BeNullOrEmpty
    }
}

Describe 'Get-EntraAuditProperty' {
    BeforeAll {
        $script:target = [pscustomobject]@{ modifiedProperties = @(
            [pscustomobject]@{ displayName = 'Group.DisplayName'; oldValue = '"Before"'; newValue = '"After"' },
            [pscustomobject]@{ displayName = 'Group.ObjectID'; oldValue = '"old-id"'; newValue = '"new-id"' }) }
    }
    It 'reads the new value by default and the old value when asked' {
        Get-EntraAuditProperty -Target $script:target -Name 'Group.ObjectID' | Should -BeExactly 'new-id'
        Get-EntraAuditProperty -Target $script:target -Name 'Group.ObjectID' -Old | Should -BeExactly 'old-id'
        Get-EntraAuditProperty -Target $script:target -Name 'Group.DisplayName' -Old | Should -BeExactly 'Before'
    }
    It 'gives nothing for a property that is not there, or a target without properties' {
        Get-EntraAuditProperty -Target $script:target -Name 'Role.ObjectID' | Should -BeNullOrEmpty
        Get-EntraAuditProperty -Target ([pscustomobject]@{ modifiedProperties = @() }) -Name 'Group.ObjectID' | Should -BeNullOrEmpty
        Get-EntraAuditProperty -Target ([pscustomobject]@{ id = 'x' }) -Name 'Group.ObjectID' | Should -BeNullOrEmpty
    }
}

Describe 'Get-EntraAuditActor' {
    It 'names the person who made the change' {
        $a = Get-EntraAuditActor -AuditEvent ([pscustomobject]@{ initiatedBy = @{ user = @{ id = 'u-1'; userPrincipalName = 'ann@example.com' }; app = $null } })
        $a.actorId | Should -BeExactly 'u-1'
        $a.actorName | Should -BeExactly 'ann@example.com'
        $a.actorType | Should -BeExactly 'User'
    }
    It 'names the application when no person acted' {
        $a = Get-EntraAuditActor -AuditEvent ([pscustomobject]@{ initiatedBy = @{ user = $null; app = @{ servicePrincipalId = 'sp-9'; displayName = 'MS-PIM' } } })
        $a.actorId | Should -BeExactly 'sp-9'
        $a.actorName | Should -BeExactly 'MS-PIM'
        $a.actorType | Should -BeExactly 'Application'
    }
    It 'names an application that has a name but no service principal id' {
        $a = Get-EntraAuditActor -AuditEvent ([pscustomobject]@{ initiatedBy = @{ app = @{ servicePrincipalId = $null; displayName = 'Microsoft Approval Management' } } })
        $a.actorId | Should -BeExactly ''
        $a.actorName | Should -BeExactly 'Microsoft Approval Management'
        $a.actorType | Should -BeExactly 'Application'
    }
    It 'prefers the person when the log names both' {
        $a = Get-EntraAuditActor -AuditEvent ([pscustomobject]@{ initiatedBy = @{ user = @{ id = 'u-1'; userPrincipalName = 'ann@example.com' }; app = @{ servicePrincipalId = 'sp-9'; displayName = 'Portal' } } })
        $a.actorType | Should -BeExactly 'User'
    }
    It 'names nobody when the log names nobody, or a user without an id' {
        foreach ($by in @($null, @{ user = @{ id = $null; userPrincipalName = 'x' }; app = @{ servicePrincipalId = $null; displayName = $null } })) {
            $a = Get-EntraAuditActor -AuditEvent ([pscustomobject]@{ initiatedBy = $by })
            $a.actorId | Should -BeExactly ''
            $a.actorName | Should -BeExactly ''
            $a.actorType | Should -BeExactly ''
        }
    }
}

Describe 'ConvertTo-EntraAssignmentEvent' {
    It 'turns an added member into an Added, Direct event with the group, the account, the moment and the actor' {
        $r = ConvertTo-EntraAssignmentEvent -AuditEvent (New-AuditEvent)
        $r.eventType | Should -BeExactly 'Added'
        $r.assignmentType | Should -BeExactly 'Direct'
        $r.resourceId | Should -BeExactly $script:Group.ToLower()
        $r.principalId | Should -BeExactly $script:User.ToLower()
        $r.resourceName | Should -BeExactly 'SYNC-VPN-Users'
        $r.occurredAt | Should -BeExactly '2026-11-20T10:15:00Z'
        $r.externalId | Should -BeExactly "Directory_1:$($script:User)"
        $r.id | Should -BeExactly "uuid-of[assignment-event:Directory_1:$($script:User)]"
        $r.actorId | Should -BeExactly 'sp-1'
        $r.actorName | Should -BeExactly 'Microsoft.Azure.SyncFabric'
        $r.actorType | Should -BeExactly 'Application'
        $r.memberType | Should -BeExactly 'User'
    }

    It 'reads a removal from the OLD side of the change' {
        $e = New-AuditEvent -Activity 'Remove member from group' -NewGroup '' -OldGroup "`"$($script:Other)`"" -NewName '' -OldName '"VTC_Ah_PRD"'
        $r = ConvertTo-EntraAssignmentEvent -AuditEvent $e
        $r.eventType | Should -BeExactly 'Removed'
        $r.assignmentType | Should -BeExactly 'Direct'
        $r.resourceId | Should -BeExactly $script:Other
        $r.resourceName | Should -BeExactly 'VTC_Ah_PRD'
    }

    It 'does not take a removal''s group from the new side, nor an add''s from the old' {
        ConvertTo-EntraAssignmentEvent -AuditEvent (New-AuditEvent -Activity 'Remove member from group' -NewGroup "`"$($script:Group)`"" -OldGroup '') | Should -BeNullOrEmpty
        ConvertTo-EntraAssignmentEvent -AuditEvent (New-AuditEvent -NewGroup '' -OldGroup "`"$($script:Group)`"") | Should -BeNullOrEmpty
    }

    It 'reads the PIM-for-Groups activities as Eligible' -ForEach @(
        @{ Activity = 'Add eligible member to group'; Event = 'Added'; New = $true },
        @{ Activity = 'Remove eligible member from group'; Event = 'Removed'; New = $false }
    ) {
        $g = "`"$($script:Other)`""
        $e = if ($New) { New-AuditEvent -Activity $Activity -NewGroup $g } else { New-AuditEvent -Activity $Activity -NewGroup '' -OldGroup $g }
        $r = ConvertTo-EntraAssignmentEvent -AuditEvent $e
        $r.eventType | Should -BeExactly $Event
        $r.assignmentType | Should -BeExactly 'Eligible'
        $r.resourceId | Should -BeExactly $script:Other
    }

    It 'leaves out a failed attempt: nothing changed' {
        ConvertTo-EntraAssignmentEvent -AuditEvent (New-AuditEvent -Result 'failure') | Should -BeNullOrEmpty
    }

    It 'leaves out <Activity>' -ForEach @(
        @{ Activity = 'Update group' }, @{ Activity = 'Add owner to group' }, @{ Activity = 'Add member to role' }, @{ Activity = '' }
    ) {
        ConvertTo-EntraAssignmentEvent -AuditEvent (New-AuditEvent -Activity $Activity) | Should -BeNullOrEmpty
    }

    It 'leaves out an entry without an id, without a moment, or none at all' {
        ConvertTo-EntraAssignmentEvent -AuditEvent (New-AuditEvent -Id '') | Should -BeNullOrEmpty
        ConvertTo-EntraAssignmentEvent -AuditEvent (New-AuditEvent -When $null) | Should -BeNullOrEmpty
        ConvertTo-EntraAssignmentEvent -AuditEvent $null | Should -BeNullOrEmpty
    }

    It 'leaves out an entry whose group or member is not an object id' {
        ConvertTo-EntraAssignmentEvent -AuditEvent (New-AuditEvent -NewGroup '"SYNC-VPN-Users"') | Should -BeNullOrEmpty
        ConvertTo-EntraAssignmentEvent -AuditEvent (New-AuditEvent -MemberId 'ann@example.com') | Should -BeNullOrEmpty
        ConvertTo-EntraAssignmentEvent -AuditEvent (New-AuditEvent -MemberId '') | Should -BeNullOrEmpty
    }

    It 'leaves out an entry in which no target carries a group' {
        $e = [pscustomobject]@{ id = 'Directory_2'; activityDisplayName = 'Add member to group'; result = 'success'; activityDateTime = '2026-11-20T10:15:00Z'
            initiatedBy = $null; targetResources = @([pscustomobject]@{ id = $script:User; type = 'User'; modifiedProperties = @() }) }
        ConvertTo-EntraAssignmentEvent -AuditEvent $e | Should -BeNullOrEmpty
        $e.targetResources = @()
        ConvertTo-EntraAssignmentEvent -AuditEvent $e | Should -BeNullOrEmpty
    }

    It 'keeps a nested group or a service principal as the member, by its own id' {
        $r = ConvertTo-EntraAssignmentEvent -AuditEvent (New-AuditEvent -MemberId $script:Other -MemberType 'ServicePrincipal')
        $r.principalId | Should -BeExactly $script:Other
        $r.memberType | Should -BeExactly 'ServicePrincipal'
    }

    It 'gives two members of the same audit entry different keys' {
        $a = ConvertTo-EntraAssignmentEvent -AuditEvent (New-AuditEvent -Id 'Directory_7' -MemberId $script:User)
        $b = ConvertTo-EntraAssignmentEvent -AuditEvent (New-AuditEvent -Id 'Directory_7' -MemberId $script:Other)
        $a.externalId | Should -Not -Be $b.externalId
        $a.id | Should -Not -Be $b.id
    }

    It 'writes a moment that arrives as a date object in UTC, to the fraction' {
        $when = [datetime]::new(2026, 11, 20, 10, 15, 0, 250, [DateTimeKind]::Utc)
        (ConvertTo-EntraAssignmentEvent -AuditEvent (New-AuditEvent -When $when)).occurredAt | Should -BeExactly '2026-11-20T10:15:00.2500000Z'
    }

    It 'names the person who acted' {
        $r = ConvertTo-EntraAssignmentEvent -AuditEvent (New-AuditEvent -InitiatedBy @{ user = @{ id = 'u-1'; userPrincipalName = 'ann@example.com' } })
        $r.actorId | Should -BeExactly 'u-1'
        $r.actorType | Should -BeExactly 'User'
    }
}

Describe 'Get-EntraAssignmentHistoryUri' {
    It 'asks for group management entries from the start up to, not including, the end' {
        $from = [datetime]::new(2026, 11, 19, 8, 0, 0, [DateTimeKind]::Utc)
        $to = [datetime]::new(2026, 11, 20, 8, 0, 0, [DateTimeKind]::Utc)
        $uri = Get-EntraAssignmentHistoryUri -From $from -To $to
        $uri | Should -Match '^https://graph\.microsoft\.com/v1\.0/auditLogs/directoryAudits\?\$filter='
        $uri | Should -Match '&\$top=999$'
        [uri]::UnescapeDataString($uri) | Should -BeLike "*category eq 'GroupManagement' and activityDateTime ge 2026-11-19T08:00:00Z and activityDateTime lt 2026-11-20T08:00:00Z&*"
    }
    It 'states a local time in UTC' {
        $local = [datetime]::new(2026, 11, 20, 12, 0, 0, [DateTimeKind]::Local)
        $expected = $local.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
        [uri]::UnescapeDataString((Get-EntraAssignmentHistoryUri -From $local.AddDays(-1) -To $local)) | Should -BeLike "*activityDateTime lt $expected&*"
    }
}

Describe 'Read-EntraAssignmentHistorySlice' {
    It 'counts every entry and keeps only the ones it can place' {
        Mock Invoke-FGGetRequestStream { @((New-AuditEvent -Id 'a'), (New-AuditEvent -Id 'b' -Result 'failure'), (New-AuditEvent -Id 'c' -Activity 'Update group')) }
        $out = Read-EntraAssignmentHistorySlice -SliceUri 'https://example/slice'
        $out.count | Should -Be 3
        $out.records.Count | Should -Be 1
        $out.records[0].externalId | Should -BeExactly "a:$($script:User)"
        Should -Invoke Invoke-FGGetRequestStream -Times 1 -Exactly -ParameterFilter { $URI -eq 'https://example/slice' }
    }
    It 'gives an empty result for an empty slice' {
        Mock Invoke-FGGetRequestStream { }
        $out = Read-EntraAssignmentHistorySlice -SliceUri 'https://example/slice'
        $out.count | Should -Be 0
        $out.records.Count | Should -Be 0
    }
}

Describe 'Sync-EntraAssignmentHistory' {
    BeforeEach {
        $script:phaseErrors = [System.Collections.Generic.List[string]]::new()
        Mock Send-IngestBatch { }
        Mock Write-Phase { }
        Mock Write-Host { }
    }

    It 'reads one slice per day and sends each day''s events as a delta' {
        Mock Invoke-FGGetRequestStream { @((New-AuditEvent -Id 'a'), (New-AuditEvent -Id 'b' -MemberId $script:Other)) }
        $timings = @{}
        Sync-EntraAssignmentHistory -SystemId 4 -Days 3 -Timings $timings | Should -Be 6
        Should -Invoke Invoke-FGGetRequestStream -Times 3 -Exactly
        Should -Invoke Send-IngestBatch -Times 3 -Exactly -ParameterFilter {
            $Endpoint -eq 'ingest/assignment-events' -and $SystemId -eq 4 -and $SyncMode -eq 'delta' -and $Records.Count -eq 2
        }
        $script:phaseErrors.Count | Should -Be 0
        $timings.ContainsKey('AssignmentHistory') | Should -BeTrue
        Should -Invoke Write-Phase -Times 1 -Exactly -ParameterFilter { $Name -eq 'AssignmentHistory' -and -not $ErrorMsg }
    }

    It 'reads consecutive days that do not overlap' {
        $script:uris = [System.Collections.Generic.List[string]]::new()
        Mock Invoke-FGGetRequestStream { $script:uris.Add([uri]::UnescapeDataString($URI)) }
        Sync-EntraAssignmentHistory -SystemId 4 -Days 2 | Should -Be 0
        $script:uris.Count | Should -Be 2
        $firstFrom = [regex]::Match($script:uris[0], 'ge (\S+Z)').Groups[1].Value
        $secondTo = [regex]::Match($script:uris[1], 'lt (\S+Z)').Groups[1].Value
        $secondTo | Should -BeExactly $firstFrom
    }

    It 'sends nothing for a day without membership changes' {
        Mock Invoke-FGGetRequestStream { @((New-AuditEvent -Activity 'Update group')) }
        Sync-EntraAssignmentHistory -SystemId 4 -Days 2 | Should -Be 0
        Should -Invoke Send-IngestBatch -Times 0 -Exactly
        $script:phaseErrors.Count | Should -Be 0
    }

    It 'keeps the other days when one day fails, and says which' {
        $script:call = 0
        Mock Invoke-FGGetRequestStream { $script:call++; if ($script:call -eq 2) { throw 'skiptoken expired' }; @((New-AuditEvent)) }
        Sync-EntraAssignmentHistory -SystemId 4 -Days 3 | Should -Be 2
        Should -Invoke Send-IngestBatch -Times 2 -Exactly
        $script:phaseErrors.Count | Should -Be 1
        $script:phaseErrors[0] | Should -BeExactly 'AssignmentHistory: 1 of 3 day(s) failed: day 2: skiptoken expired'
        Should -Invoke Write-Phase -Times 1 -Exactly -ParameterFilter { $ErrorMsg -eq '1 of 3 day(s) failed: day 2: skiptoken expired' }
    }

    It 'counts a day whose upload fails as failed, not as sent' {
        Mock Invoke-FGGetRequestStream { @((New-AuditEvent)) }
        Mock Send-IngestBatch { throw 'HTTP 500' }
        Sync-EntraAssignmentHistory -SystemId 4 -Days 1 | Should -Be 0
        $script:phaseErrors[0] | Should -BeExactly 'AssignmentHistory: All 1 audit log days failed: day 1: HTTP 500'
    }

    It 'fails the phase when every day fails, without stopping the crawl' {
        Mock Invoke-FGGetRequestStream { throw 'Forbidden' }
        { Sync-EntraAssignmentHistory -SystemId 4 -Days 2 } | Should -Not -Throw
        $script:phaseErrors.Count | Should -Be 1
        $script:phaseErrors[0] | Should -BeExactly 'AssignmentHistory: All 2 audit log days failed: day 1: Forbidden; day 2: Forbidden'
        Should -Invoke Write-Phase -Times 1 -Exactly -ParameterFilter { $ErrorMsg -like 'All 2 audit log days failed*' }
    }

    It 'reads 30 days unless told otherwise' {
        Mock Invoke-FGGetRequestStream { }
        Sync-EntraAssignmentHistory -SystemId 4 | Should -Be 0
        Should -Invoke Invoke-FGGetRequestStream -Times 30 -Exactly
    }
}
