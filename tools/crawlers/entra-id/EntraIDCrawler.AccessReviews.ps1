<#
.SYNOPSIS
    Access-review decision sync for the Entra ID crawler — incremental.

.DESCRIPTION
    Sync-EntraGovernanceReviews (EntraIDCrawler.Phases.ps1) lists the review
    definitions and hands the access-package-scoped ones to the functions here.

    The access-review API is throttled hard: on a large tenant every call is
    answered 429 with a ~12 s Retry-After, so one call costs ~17 s. Re-reading
    every round of every review on every run (instances + decisions + contacted
    reviewers per round) took many hours and never finished. So the phase is
    incremental:

      - The API reports which rounds it already stores, and with what status
        (GET /crawlers/certification-state).
      - A round that is finished (Completed / Applied) and still has the status
        it was stored with is not read again — its decisions can no longer change.
      - A review whose definition is Completed and whose stored rounds are all
        final is skipped without even listing its rounds.
      - Each re-read round is uploaded on its own, as a full sync scoped to that
        round (certificationCampaignId), so rounds that were not re-read keep their rows.
      - Stored rounds that no longer exist in Entra are removed at the end.
      - The phase has a time budget. When it runs out, what was not reached is
        kept as stored, and a cursor makes the next run start where this one
        stopped, so every run finishes and the backlog shrinks run by run.

    Record shaping is pure and lives in EntraIDCrawler.ReviewRecords.ps1.
#>

$script:EntraReviewGraphBase       = 'https://graph.microsoft.com/beta/identityGovernance/accessReviews/definitions'
$script:EntraReviewFinalStatuses   = @('Completed', 'Applied')
$script:EntraReviewCursorEndpoint  = 'accessReviews/definitions/cursor'
$script:EntraReviewBudgetMinutes   = 30

#region Stored state

# The stored rounds, indexed by round and by review. Pure.
# Returns @{ ByInstance = @{ id = @{ definitionId; status } }; ByDefinition = @{ defId = List[@{ id; status }] } }.
function ConvertTo-EntraCertificationState {
    [CmdletBinding()]
    param([object[]]$Campaigns = @())
    $byInstance   = @{}
    $byDefinition = @{}
    foreach ($i in @($Campaigns)) {
        if (-not $i -or -not $i.id) { continue }
        $id     = [string]$i.id
        $defId  = [string]$i.seriesId
        $status = [string]$i.campaignStatus
        $byInstance[$id] = @{ definitionId = $defId; status = $status }
        if (-not $byDefinition.ContainsKey($defId)) { $byDefinition[$defId] = [System.Collections.Generic.List[object]]::new() }
        $byDefinition[$defId].Add(@{ id = $id; status = $status })
    }
    return @{ ByInstance = $byInstance; ByDefinition = $byDefinition }
}

# The rounds the API already stores for this system (its campaigns: a round is
# stored as a campaign once its decisions are in), or $null when it cannot say.
# $null means "know nothing": every round is read again and nothing is removed.
function Get-EntraCertificationState {
    [CmdletBinding()]
    param([Parameter(Mandatory)] [int]$SystemId)
    try {
        $r = Invoke-RestMethod -Uri "$ApiBaseUrl/crawlers/certification-state?systemId=$SystemId" -Method Get `
            -Headers @{ 'Authorization' = "Bearer $ApiKey" } -TimeoutSec 60
        return ConvertTo-EntraCertificationState -Campaigns @($r.campaigns)
    } catch {
        Write-Host "  (stored review state unavailable — every review round is read again this run)" -ForegroundColor DarkGray
        return $null
    }
}

# The stored rounds of one review, as @{ id; status } entries. Pure.
function Get-EntraKnownReviewInstances {
    [CmdletBinding()]
    param($State, [string]$DefinitionId)
    if (-not $State -or -not $State.ByDefinition.ContainsKey($DefinitionId)) { return @() }
    return @($State.ByDefinition[$DefinitionId])
}

#endregion

#region Decisions on what to read

# True when a round is finished and still has the status it was stored with:
# its decisions cannot change any more. A round moving Completed -> Applied
# (auto-apply) is read once more, because the apply result is part of the record. Pure.
function Test-EntraReviewInstanceSettled {
    [CmdletBinding()]
    [OutputType([bool])]
    param($Instance, $Stored)
    if (-not $Stored -or -not $Stored.status) { return $false }
    $status = [string]$Instance.status
    return ($status -in $script:EntraReviewFinalStatuses) -and ($status -eq [string]$Stored.status)
}

# True when a whole review can be skipped without listing its rounds: the review
# is Completed and every stored round is final. A Completed round only counts as
# final when the review does not auto-apply (otherwise it still moves to Applied). Pure.
function Test-EntraReviewDefinitionSettled {
    [CmdletBinding()]
    [OutputType([bool])]
    param($Definition, [object[]]$Known = @())
    if ([string]$Definition.status -ne 'Completed' -or @($Known).Count -eq 0) { return $false }
    $autoApply = [bool]$Definition.settings.autoApplyDecisionsEnabled
    foreach ($k in @($Known)) {
        if ($k.status -eq 'Applied') { continue }
        if ($k.status -eq 'Completed' -and -not $autoApply) { continue }
        return $false
    }
    return $true
}

# The definitions in a stable (ordinal id) order, rotated so the first one is the
# first after $Cursor — where the previous run ran out of time. Pure.
function Get-EntraReviewDefinitionOrder {
    [CmdletBinding()]
    param([object[]]$Definitions = @(), [string]$Cursor)
    $list = [System.Collections.Generic.List[object]]::new()
    foreach ($d in @($Definitions)) { if ($d) { $list.Add($d) } }
    if ($list.Count -eq 0) { return @() }
    $list.Sort([Comparison[object]] { param($a, $b) [string]::CompareOrdinal([string]$a.id, [string]$b.id) })
    $defs = $list.ToArray()
    if (-not $Cursor) { return $defs }
    for ($i = 0; $i -lt $defs.Count; $i++) {
        if ([string]::CompareOrdinal([string]$defs[$i].id, $Cursor) -gt 0) {
            if ($i -eq 0) { return $defs }
            return @($defs[$i..($defs.Count - 1)]) + @($defs[0..($i - 1)])
        }
    }
    return $defs
}

#endregion

#region Run

# The mutable state of one phase run.
function New-EntraReviewRun {
    [CmdletBinding()]
    param([int]$SystemId, $State, [int]$BudgetMinutes = $script:EntraReviewBudgetMinutes)
    return @{
        SystemId      = $SystemId
        State         = $State
        Keep          = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
        Deadline      = (Get-Date).AddMinutes($BudgetMinutes)
        Deferred      = $false
        LastDoneDefId = $null
        Stats         = @{ fetched = 0; decisions = 0; unchanged = 0; finishedReviews = 0; failed = 0; removed = 0 }
    }
}

# True (and marks the run deferred) once the time budget is spent.
function Test-EntraReviewRunOutOfTime {
    [CmdletBinding()]
    [OutputType([bool])]
    param($Run)
    if ($Run.Deferred) { return $true }
    if ((Get-Date) -gt $Run.Deadline) { $Run.Deferred = $true }
    return $Run.Deferred
}

# Mark stored rounds as still present, so the end-of-run cleanup leaves them alone.
function Add-EntraReviewKeep {
    [CmdletBinding()]
    param($Run, [object[]]$Known = @())
    foreach ($k in @($Known)) { if ($k) { [void]$Run.Keep.Add([string]$k.id) } }
}

# Walk the (ordered) definitions: resolve the access package, sync the review,
# and remember the last review finished before the budget ran out.
function Invoke-EntraReviewDefinitions {
    [CmdletBinding()]
    param($Run, [object[]]$Definitions = @(), [hashtable]$SkipState)
    $defs  = @(@($Definitions) | Where-Object { $_ })
    $total = $defs.Count
    $index = 0
    foreach ($def in $defs) {
        $index++
        if (($index % 25) -eq 1) {
            $msg = "Access reviews: $index of $total definitions..."
            Update-CrawlerProgress -Detail $msg
            Write-Host "  $msg" -ForegroundColor DarkGray
        }
        $apId = Get-EntraReviewDefApId -Def $def -State $SkipState
        if ($apId) { Sync-EntraReviewDefinition -Run $Run -Definition $def -ApId $apId }
        if (-not $Run.Deferred) { $Run.LastDoneDefId = [string]$def.id }
    }
}

# One access-package review: skip it when finished, otherwise list its rounds and
# sync each. When the rounds cannot be listed (budget spent, Graph failure) the
# stored rounds are kept as they are.
function Sync-EntraReviewDefinition {
    [CmdletBinding()]
    param($Run, $Definition, [string]$ApId)
    $known = Get-EntraKnownReviewInstances -State $Run.State -DefinitionId ([string]$Definition.id)
    if (Test-EntraReviewDefinitionSettled -Definition $Definition -Known $known) {
        Add-EntraReviewKeep -Run $Run -Known $known
        $Run.Stats.finishedReviews++
        return
    }
    if (Test-EntraReviewRunOutOfTime -Run $Run) { Add-EntraReviewKeep -Run $Run -Known $known; return }
    try {
        $instances = @(Invoke-FGGetRequest -URI "$($script:EntraReviewGraphBase)/$($Definition.id)/instances?`$top=100")
    } catch {
        Write-Host "  Skipping review definition $($Definition.id): $($_.Exception.Message)" -ForegroundColor Yellow
        Add-EntraReviewKeep -Run $Run -Known $known
        $Run.Stats.failed++
        return
    }
    foreach ($inst in $instances) {
        if ($inst) { Sync-EntraReviewInstance -Run $Run -Definition $Definition -Instance $inst -ApId $ApId }
    }
}

# One round: skip it when settled, otherwise read it and upload it: the campaign
# record, its decisions as a full sync of that round alone, and who was asked.
function Sync-EntraReviewInstance {
    [CmdletBinding()]
    param($Run, $Definition, $Instance, [string]$ApId)
    $id = [string]$Instance.id
    [void]$Run.Keep.Add($id)
    $stored = if ($Run.State) { $Run.State.ByInstance[$id] } else { $null }
    if (Test-EntraReviewInstanceSettled -Instance $Instance -Stored $stored) { $Run.Stats.unchanged++; return }
    if (Test-EntraReviewRunOutOfTime -Run $Run) { return }
    $round = Get-EntraReviewRound -Definition $Definition -Instance $Instance -ApId $ApId
    if ($null -eq $round -or -not (Send-EntraReviewRound -SystemId $Run.SystemId -Definition $Definition -Instance $Instance -Round $round)) {
        $Run.Stats.failed++
        return
    }
    $Run.Stats.fetched++
    $Run.Stats.decisions += $round.Decisions.Count
}

# One round as read from Graph: its CertificationDecisions records and the
# reviewers Entra contacted. $null when the decisions could not be read (so the
# caller leaves the stored round alone). Graph caps the decisions collection at
# 100/page (larger $top 400s — rely on @odata.nextLink). The contacted reviewers
# are only asked for when there are decisions; Reviewers is $null when that call
# failed, which is not the same as "nobody was asked".
function Get-EntraReviewRound {
    [CmdletBinding()]
    param($Definition, $Instance, [string]$ApId)
    try {
        $decisions = @(Invoke-FGGetRequest -URI "$($script:EntraReviewGraphBase)/$($Definition.id)/instances/$($Instance.id)/decisions")
    } catch {
        Write-Host "    Skipping instance $($Instance.id): $(Get-FGGraphErrorDetail $_)" -ForegroundColor Yellow
        return $null
    }
    $round = @{ Decisions = [System.Collections.Generic.List[object]]::new(); Reviewers = @() }
    $decisions = @($decisions | Where-Object { $_ })
    if ($decisions.Count -eq 0) { return $round }
    $contacted = Get-EntraReviewContactedReviewers -Definition $Definition -Instance $Instance
    # Assigned in two statements: an `if` expression would turn an empty list into $null.
    $round.Reviewers = $null
    if ($contacted.Known) { $round.Reviewers = @(ConvertTo-EntraCertificationReviewerRecords -Instance $Instance -Reviewers $contacted.Reviewers) }
    foreach ($d in $decisions) {
        $round.Decisions.Add((ConvertTo-EntraCertificationDecisionRecord -Decision $d -Instance $Instance -ApId $ApId))
    }
    return $round
}

# The reviewers Entra contacted for one instance — who was asked to decide,
# whether or not they did. Best effort: an older tenant or a missing permission
# must not cost the decisions themselves, so a failure is logged and reported as
# Known = $false (with no reviewers) instead of thrown.
function Get-EntraReviewContactedReviewers {
    [CmdletBinding()]
    param($Definition, $Instance)
    try {
        $found = @(Invoke-FGGetRequest -URI "$($script:EntraReviewGraphBase)/$($Definition.id)/instances/$($Instance.id)/contactedReviewers")
        return @{ Known = $true; Reviewers = @($found | Where-Object { $_ }) }
    } catch {
        Write-Host "    No contacted reviewers for instance $($Instance.id): $(Get-FGGraphErrorDetail $_)" -ForegroundColor Yellow
        return @{ Known = $false; Reviewers = @() }
    }
}

# Upload one round that was read. A round becomes a campaign once it has items
# to review: without decisions it is removed. With decisions they go first and
# the campaign record after them, because the stored campaign is how the next
# run knows the round is in (and, when it is final, need not be read again): a
# campaign must never be there before its decisions are. The reviewers come
# last; they point at the campaign. Returns $false (logged) when an upload fails.
function Send-EntraReviewRound {
    [CmdletBinding()]
    [OutputType([bool])]
    param([int]$SystemId, $Definition, $Instance, [hashtable]$Round)
    $id = [string]$Instance.id
    if ($Round.Decisions.Count -eq 0) { return (Remove-EntraReviewRound -SystemId $SystemId -InstanceId $id) }
    if (-not (Send-EntraReviewRoundDecisions -SystemId $SystemId -InstanceId $id -Records @($Round.Decisions))) { return $false }
    try {
        Invoke-CrawlerIngestBatch -Endpoint 'ingest/governance/certification-campaigns' -SystemId $SystemId -SyncMode 'delta' `
            -Records @(ConvertTo-EntraCertificationCampaignRecord -Definition $Definition -Instance $Instance) | Out-Null
    } catch {
        Write-Host "    Upload of review round $id failed: $($_.Exception.Message)" -ForegroundColor Yellow
        return $false
    }
    Send-EntraReviewRoundReviewers -SystemId $SystemId -InstanceId $id -Reviewers $Round.Reviewers
    return $true
}

# Upload one round's decisions as a full sync scoped to its campaign: its stored
# rows are replaced by these, and no other round is touched. An empty list
# removes them. Returns $false (logged) when the upload fails.
function Send-EntraReviewRoundDecisions {
    [CmdletBinding()]
    [OutputType([bool])]
    param([int]$SystemId, [string]$InstanceId, [object[]]$Records = @())
    try {
        Invoke-CrawlerIngestBatch -Endpoint 'ingest/governance/certifications' -SystemId $SystemId -SyncMode 'full' `
            -Scope @{ certificationCampaignId = $InstanceId } -Records @($Records) | Out-Null
        return $true
    } catch {
        Write-Host "    Upload of review round $InstanceId failed: $($_.Exception.Message)" -ForegroundColor Yellow
        return $false
    }
}

# Replace who was asked in one round (a full sync scoped to its campaign).
# Skipped when the reviewers are unknown ($null), so one failed Graph call does
# not wipe the stored list. A failure is logged and does not fail the round: the
# decisions are in, and an unfinished round is read again on the next run.
function Send-EntraReviewRoundReviewers {
    [CmdletBinding()]
    param([int]$SystemId, [string]$InstanceId, [object[]]$Reviewers)
    if ($null -eq $Reviewers) { return }
    try {
        Invoke-CrawlerIngestBatch -Endpoint 'ingest/governance/certification-reviewers' -SystemId $SystemId -SyncMode 'full' `
            -Scope @{ certificationCampaignId = $InstanceId } -Records @($Reviewers) | Out-Null
    } catch {
        Write-Host "    Upload of the reviewers of round $InstanceId failed: $($_.Exception.Message)" -ForegroundColor Yellow
    }
}

# Remove one stored round: its decisions first, then the campaign (its reviewers
# go with it). In that order because the stored campaign is how the next run
# knows the round is still there: when the decisions cannot be removed it stays,
# and the run after this one tries again. Returns $false (logged) on failure.
function Remove-EntraReviewRound {
    [CmdletBinding()]
    [OutputType([bool])]
    param([int]$SystemId, [string]$InstanceId)
    if (-not (Send-EntraReviewRoundDecisions -SystemId $SystemId -InstanceId $InstanceId -Records @())) { return $false }
    try {
        Invoke-CrawlerIngestBatch -Endpoint 'ingest/governance/certification-campaigns' -SystemId $SystemId -SyncMode 'delta' `
            -DeletedIds @($InstanceId) | Out-Null
        return $true
    } catch {
        Write-Host "    Removal of review round $InstanceId failed: $($_.Exception.Message)" -ForegroundColor Yellow
        return $false
    }
}

# Remove the stored rounds this run neither re-read nor confirmed: their review
# was deleted in Entra or is no longer scoped to an access package. Only possible
# when the stored state was known.
function Remove-EntraVanishedReviewRounds {
    [CmdletBinding()]
    param($Run)
    if (-not $Run.State) { return }
    foreach ($id in @($Run.State.ByInstance.Keys)) {
        if ($Run.Keep.Contains([string]$id)) { continue }
        if (Remove-EntraReviewRound -SystemId $Run.SystemId -InstanceId $id) { $Run.Stats.removed++ }
    }
}

# Remember where a run that ran out of time stopped; clear the cursor once a run
# got through every review.
function Save-EntraReviewCursor {
    [CmdletBinding()]
    param($Run, [string]$PreviousCursor)
    if ($Run.Deferred) {
        if ($Run.LastDoneDefId) { Set-FGDeltaToken -SystemId $Run.SystemId -Endpoint $script:EntraReviewCursorEndpoint -Token $Run.LastDoneDefId }
        return
    }
    if ($PreviousCursor) { Remove-FGDeltaToken -SystemId $Run.SystemId -Endpoint $script:EntraReviewCursorEndpoint }
}

function Write-EntraReviewRunSummary {
    [CmdletBinding()]
    param($Run)
    $s = $Run.Stats
    Write-Host "  Review rounds: $($s.fetched) read ($($s.decisions) decisions), $($s.unchanged) finished and unchanged, $($s.finishedReviews) finished review(s) skipped, $($s.failed) failed, $($s.removed) removed" -ForegroundColor Gray
    if ($Run.Deferred) {
        Write-Host "  Time budget for access reviews reached — the remaining reviews continue on the next run" -ForegroundColor Yellow
    }
}

#endregion
