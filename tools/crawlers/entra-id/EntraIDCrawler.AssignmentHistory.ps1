<#
.SYNOPSIS
    Entra ID crawler — reads who was added to and removed from groups, with the
    date and the actor, from the directory audit log.

.DESCRIPTION
    Group memberships as the crawler loads them say who is a member now. The
    directory audit log (/auditLogs/directoryAudits) also says when each
    membership started or ended and who made the change. Each such entry
    becomes one ingest/assignment-events record: sourced evidence about the
    past, beside what Identity Atlas itself observes between two syncs.

    Four activities are read, successful ones only:

        Add member to group                Added    Direct
        Remove member from group           Removed  Direct
        Add eligible member to group       Added    Eligible   (PIM for Groups)
        Remove eligible member from group  Removed  Eligible

    Entra ID keeps the audit log for 30 days (7 without a premium licence), so
    that is how far back a first run reaches. Events are only ever added on our
    side: each run reads the window again and the event's own id keeps it one
    row, so the history grows past the 30 days from the first run onward.

    Runs on full syncs only (it is not in the delta allow-list of
    EntraIDCrawler.DeltaScope.ps1). Needs AuditLog.Read.All, which the base
    permission set already holds for the sign-in activity.

    Dot-sourced by Start-EntraIDCrawler.ps1.
#>

#region Functions

# Activity name in the audit log → what it means for an assignment. The one
# place the four names are listed; the Graph filter is built from its keys.
$script:EntraAssignmentActivities = [ordered]@{
    'Add member to group'               = @{ eventType = 'Added';   assignmentType = 'Direct' }
    'Remove member from group'          = @{ eventType = 'Removed'; assignmentType = 'Direct' }
    'Add eligible member to group'      = @{ eventType = 'Added';   assignmentType = 'Eligible' }
    'Remove eligible member from group' = @{ eventType = 'Removed'; assignmentType = 'Eligible' }
}

$script:EntraGuidPattern = '^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$'

# How many days of audit log a run reads: the configured assignmentHistoryDays
# when it is a whole number from 1 to 30, else 30 (all that Entra ID keeps).
function Get-EntraAssignmentHistoryDays {
    [CmdletBinding()]
    [OutputType([int])]
    param([hashtable]$RawConfig = @{})
    $days = 0
    if ([int]::TryParse([string]$RawConfig['assignmentHistoryDays'], [ref]$days) -and $days -ge 1 -and $days -le 30) { return $days }
    return 30
}

# The audit log writes a changed value as a JSON string ('"d24a…"'); this gives
# the text inside. An empty or missing value gives $null.
function ConvertFrom-EntraAuditValue {
    [CmdletBinding()]
    param($Value)
    if ([string]::IsNullOrWhiteSpace([string]$Value)) { return $null }
    $text = ([string]$Value).Trim().Trim('"')
    if ($text -eq '') { return $null }
    return $text
}

# One named property of a target's modifiedProperties: the new value for an
# add, the old one for a removal ($Old). $null when the property is absent.
function Get-EntraAuditProperty {
    [CmdletBinding()]
    param($Target, [Parameter(Mandatory)] [string]$Name, [switch]$Old)
    $prop = @($Target.modifiedProperties) | Where-Object { $_ -and $_.displayName -eq $Name } | Select-Object -First 1
    if (-not $prop) { return $null }
    $raw = if ($Old) { $prop.oldValue } else { $prop.newValue }
    return ConvertFrom-EntraAuditValue -Value $raw
}

# Who made the change: a person (id + sign-in name) or the application that
# acted. Empty values when the log names nobody.
function Get-EntraAuditActor {
    [CmdletBinding()]
    [OutputType([hashtable])]
    param($AuditEvent)
    $user = $AuditEvent.initiatedBy.user
    if ($user -and $user.id) {
        return @{ actorId = [string]$user.id; actorName = [string]$user.userPrincipalName; actorType = 'User' }
    }
    $app = $AuditEvent.initiatedBy.app
    if ($app -and ($app.servicePrincipalId -or $app.displayName)) {
        return @{ actorId = [string]$app.servicePrincipalId; actorName = [string]$app.displayName; actorType = 'Application' }
    }
    return @{ actorId = ''; actorName = ''; actorType = '' }
}

# One audit log entry → one ingest/assignment-events record, or $null when the
# entry is not a successful membership change we can place: another activity, a
# failed attempt, or no member / no group id in it. Pure.
function ConvertTo-EntraAssignmentEvent {
    [CmdletBinding()]
    param($AuditEvent)
    if (-not $AuditEvent -or $AuditEvent.result -ne 'success') { return $null }
    $kind = $script:EntraAssignmentActivities[[string]$AuditEvent.activityDisplayName]
    if (-not $kind -or -not $AuditEvent.id -or -not $AuditEvent.activityDateTime) { return $null }
    $removed = $kind.eventType -eq 'Removed'

    # The member is the target that carries the group in its changed properties.
    foreach ($target in @($AuditEvent.targetResources)) {
        $groupId = Get-EntraAuditProperty -Target $target -Name 'Group.ObjectID' -Old:$removed
        if (-not $groupId) { continue }
        if ($groupId -notmatch $script:EntraGuidPattern -or [string]$target.id -notmatch $script:EntraGuidPattern) { return $null }
        $actor = Get-EntraAuditActor -AuditEvent $AuditEvent
        $externalId = "$($AuditEvent.id):$($target.id)"
        $when = $AuditEvent.activityDateTime
        if ($when -is [datetime]) { $when = $when.ToUniversalTime().ToString('o') }
        return @{
            id             = ConvertTo-FGDeterministicUuid -Seed "assignment-event:$externalId"
            externalId     = $externalId
            resourceId     = $groupId.ToLower()
            resourceName   = [string](Get-EntraAuditProperty -Target $target -Name 'Group.DisplayName' -Old:$removed)
            principalId    = ([string]$target.id).ToLower()
            eventType      = $kind.eventType
            assignmentType = $kind.assignmentType
            occurredAt     = [string]$when
            actorId        = $actor.actorId
            actorName      = $actor.actorName
            actorType      = $actor.actorType
            memberType     = [string]$target.type
        }
    }
    return $null
}

# The Graph request for one slice of the audit log: group management entries
# from $From up to, not including, $To.
function Get-EntraAssignmentHistoryUri {
    [CmdletBinding()]
    [OutputType([string])]
    param([Parameter(Mandatory)] [datetime]$From, [Parameter(Mandatory)] [datetime]$To)
    $fmt = 'yyyy-MM-ddTHH:mm:ssZ'
    $filter = "category eq 'GroupManagement' and activityDateTime ge $($From.ToUniversalTime().ToString($fmt)) and activityDateTime lt $($To.ToUniversalTime().ToString($fmt))"
    return "https://graph.microsoft.com/v1.0/auditLogs/directoryAudits?`$filter=$([uri]::EscapeDataString($filter))&`$top=999"
}

# Reads one slice and returns @{ records; count }: the events it could place and
# how many entries it read. Streams, so memory is one page plus the records.
function Read-EntraAssignmentHistorySlice {
    [CmdletBinding()]
    [OutputType([hashtable])]
    param([Parameter(Mandatory)] [string]$SliceUri)
    $out = @{ records = [System.Collections.Generic.List[object]]::new(); count = 0 }
    Invoke-FGGetRequestStream -URI $SliceUri | ForEach-Object {
        $out.count++
        $record = ConvertTo-EntraAssignmentEvent -AuditEvent $_
        if ($record) { $out.records.Add($record) }
    }
    return $out
}

# The phase: reads the last $Days days in one-day slices and sends each slice's
# events as they come. One failed slice costs that day; all failing fails the phase.
function Sync-EntraAssignmentHistory {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)] [int]$SystemId,
        [int]$Days = 30,
        $Timings
    )
    $sw = [Diagnostics.Stopwatch]::StartNew()
    Write-Host "`n[$(Get-Date -Format 'HH:mm:ss')] Syncing assignment history (audit log, last $Days days)..." -ForegroundColor Cyan
    Update-CrawlerProgress -Step 'Syncing assignment history' -Pct 24 -Detail 'Reading the audit log...'
    $errorMsg = $null
    $sent = 0
    try {
        $failures = [System.Collections.Generic.List[string]]::new()
        $read = 0
        $now = (Get-Date).ToUniversalTime()
        for ($d = 0; $d -lt $Days; $d++) {
            $uri = Get-EntraAssignmentHistoryUri -From $now.AddDays(-($d + 1)) -To $now.AddDays(-$d)
            Update-CrawlerProgress -Detail "Audit log day $($d + 1)/$Days"
            try {
                $slice = Read-EntraAssignmentHistorySlice -SliceUri $uri
                $read += $slice.count
                if ($slice.records.Count -gt 0) {
                    Send-IngestBatch -Endpoint 'ingest/assignment-events' -SystemId $SystemId -SyncMode 'delta' -Records @($slice.records)
                    $sent += $slice.records.Count
                }
            } catch {
                $failures.Add("day $($d + 1): $($_.Exception.Message)")
            }
        }
        Write-Host "  Read $read audit entries, sent $sent membership changes ($($failures.Count) failed day(s))" -ForegroundColor Gray
        if ($failures.Count -eq $Days) { throw "All $Days audit log days failed: $($failures -join '; ')" }
        if ($failures.Count -gt 0) { $errorMsg = "$($failures.Count) of $Days day(s) failed: $($failures -join '; ')" }
    } catch {
        # 403 without AuditLog.Read.All, 429 when the log is rate-limited. The
        # current memberships still landed; only their history is missing.
        $errorMsg = $_.Exception.Message
        Write-Host "  ERROR: Assignment history sync failed: $errorMsg" -ForegroundColor Red
    }
    if ($errorMsg) { $script:phaseErrors.Add("AssignmentHistory: $errorMsg") }
    $sw.Stop()
    if ($Timings) { $Timings['AssignmentHistory'] = $sw.Elapsed }
    Write-Phase -Name 'AssignmentHistory' -Duration $sw.Elapsed -ErrorMsg $errorMsg
    return $sent
}

#endregion
