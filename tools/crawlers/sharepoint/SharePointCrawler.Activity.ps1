<#
.SYNOPSIS
    Usage evidence for the SharePoint Online crawler: who last wrote in each list.

.DESCRIPTION
    Off unless the config sets includeActivity (docs/architecture/usage-evidence.md).

    SharePoint keeps, per item, when it was last modified and by whom. Read with the
    permissions the crawler already has, that gives per list and per person the latest
    moment that person was the LAST writer of an item: an activity observation of type
    Write and kind LastKnown. It is not a count and not a history: an earlier writer
    is hidden by a later one, which the coverage row says in so many words.

    Rows land on the list (the nearest resource Identity Atlas models). No item or
    file name is kept.

    Read-SpoListLastWriters does the I/O; everything else here is pure.
#>

$script:SpoActivityType = 'Write'
$script:SpoObservationKind = 'LastKnown'
$script:SpoLastWriterNote = 'Last writer per item only: an earlier writer is hidden by a later one, and deleted items are not seen.'

# Every item of one list with its last-modified moment and the login of who did it.
# One request per 5,000 items: the reason this is opt-in.
function Read-SpoListLastWriters {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Session, [Parameter(Mandatory)][string]$WebUrl, [Parameter(Mandatory)][string]$ListId)
    $q = '$select=Modified,Editor/Name&$expand=Editor&$top=5000'
    return ,@(Invoke-SpoRest -Session $Session -Url "$WebUrl/_api/web/lists(guid'$ListId')/items?$q")
}

# A moment as SharePoint gives it (a DateTime, or ISO text) → UTC ISO text, or $null.
function ConvertTo-SpoInstant {
    [CmdletBinding()]
    [OutputType([string])]
    param($Value)
    if ($null -eq $Value -or '' -eq $Value) { return $null }
    $styles = [System.Globalization.DateTimeStyles]::AssumeUniversal -bor [System.Globalization.DateTimeStyles]::AdjustToUniversal
    $parsed = [datetimeoffset]::MinValue
    if ($Value -is [datetime]) { $parsed = [datetimeoffset]::new($Value.ToUniversalTime()) }
    elseif ($Value -is [datetimeoffset]) { $parsed = $Value }
    elseif (-not [datetimeoffset]::TryParse([string]$Value, [cultureinfo]::InvariantCulture, $styles, [ref]$parsed)) { return $null }
    return $parsed.UtcDateTime.ToString('yyyy-MM-ddTHH:mm:ssZ', [cultureinfo]::InvariantCulture)
}

# Items → one entry per login: the latest moment and how many items carry that login.
# Items without an editor or a readable moment are left out.
function Get-SpoLastWriters {
    [CmdletBinding()]
    param($Items = @())
    $byLogin = [ordered]@{}
    foreach ($item in @($Items)) {
        $login = [string]$item.Editor.Name
        $at = ConvertTo-SpoInstant $item.Modified
        if (-not $login -or -not $at) { continue }
        $key = $login.ToLowerInvariant()
        if (-not $byLogin.Contains($key)) { $byLogin[$key] = @{ login = $login; lastModified = $at; items = 0 } }
        $entry = $byLogin[$key]
        $entry.items++
        # ISO text in one zone and one format sorts as time.
        if ([string]::CompareOrdinal($at, $entry.lastModified) -gt 0) { $entry.lastModified = $at }
    }
    return ,@($byLogin.Values)
}

# One list's last writers → pending activity in the model, and the list's coverage.
# A writer that is no person (the system account, an app) is counted, not kept.
function Add-SpoListActivity {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Model, [Parameter(Mandatory)][string]$NodeId, [Parameter(Mandatory)][string]$SiteId, $ListCreated, $Items = @())
    $Model.activityCoverage.Add(@{ resourceId = $NodeId; coveredFrom = (ConvertTo-SpoInstant $ListCreated) })
    foreach ($w in (Get-SpoLastWriters -Items $Items)) {
        $ref = Resolve-SpoMember -Member @{ LoginName = $w.login; Title = ''; PrincipalType = $script:SpoPrincipalUser }
        if (-not $ref -or $ref.kind -ne 'user') { $Model.activitySkipped++; continue }
        $ref.siteId = $SiteId
        $Model.activity.Add(@{ resourceId = $NodeId; ref = $ref; lastModified = $w.lastModified; items = $w.items })
    }
}

# The distinct UPNs the activity needs an objectId for.
function Get-SpoActivityUpns {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Model)
    return ,@($Model.activity | ForEach-Object { $_.ref.upn } | Sort-Object -Unique)
}

# Pending activity → ingest records. A writer Entra ID does not know (a deleted
# account) keeps its UPN as actorRef, so the write is not lost with the person.
# RETURNS @{ observations; coverage }.
function ConvertTo-SpoActivityRecords {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$Model, [hashtable]$UserIds = @{}, [Parameter(Mandatory)][string]$MeasuredAt)
    $observations = [System.Collections.Generic.List[object]]::new()
    foreach ($a in $Model.activity) {
        $rec = @{
            resourceId = $a.resourceId; activityType = $script:SpoActivityType; observationKind = $script:SpoObservationKind
            lastObservedAt = $a.lastModified; measuredAt = $MeasuredAt; activityDetail = @{ itemsLastModifiedBy = $a.items }
        }
        $oid = $UserIds[$a.ref.upn]
        if ($oid) { $rec.principalId = $oid } else { $rec.actorRef = $a.ref.upn }
        $observations.Add($rec)
    }

    $coverage = [System.Collections.Generic.List[object]]::new()
    foreach ($c in $Model.activityCoverage) {
        # A list without a creation date is covered from the moment it was read: nothing is claimed about before.
        $from = if ($c.coveredFrom) { $c.coveredFrom } else { $MeasuredAt }
        $coverage.Add(@{
            resourceId = $c.resourceId; activityType = $script:SpoActivityType; observationKind = $script:SpoObservationKind
            coveredFrom = $from; coveredTo = $MeasuredAt; actorsKnown = $true; note = $script:SpoLastWriterNote
        })
    }
    return @{ observations = $observations; coverage = $coverage }
}

# Both batches are full syncs of this system's last-writer rows: a list that is gone,
# or a person who is no longer the last writer of anything, goes with them.
function Send-SpoActivity {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, [Parameter(Mandatory)][hashtable]$Activity)
    Update-CrawlerProgress -Step 'Writing usage' -Pct 92
    Send-SpoBatch -Endpoint 'ingest/activity-observations' -SystemId $SystemId -Scope @{ observationKind = $script:SpoObservationKind; activityType = $script:SpoActivityType } -Records @($Activity.observations)
    Send-SpoBatch -Endpoint 'ingest/activity-coverage' -SystemId $SystemId -Scope @{ observationKind = $script:SpoObservationKind } -Records @($Activity.coverage)
}
