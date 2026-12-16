<#
.SYNOPSIS
    Usage for the file-share crawler: the counted file audit events a file server
    exports to a share become activity observations, with what the export covers.

.DESCRIPTION
    A file server keeps who read and changed what in its Security log, which cannot
    be read over SMB. A scheduled task on the server counts those events per day,
    account, folder and activity into small files on a share only the crawler's
    account can read (see dev/Export-FileShareUsage.ps1 for the lab's version):

        usage-<yyyy-MM-dd>.csv   date, sid, account, share, folder, activity, outcome, count, first, last
        coverage.json            auditingSince, exportedThrough, shares, activities, gaps, note

    The crawler reads the last days of it. A day is sent as one full sync of that
    day, so a day that is read again replaces itself and older days stay as they are.

    Off unless the crawler setting usageShare names the share.

    Pure functions first (unit-tested), then the SMB reads and the write.
#>

$script:FsUsageKind = 'Events'
$script:FsUsageDayFile = '^usage-(\d{4}-\d{2}-\d{2})\.csv$'
$script:FsUsageCoverageFile = 'coverage.json'
$script:FsUsageMaxFolders = 25

#region Shape

# The day files to read: the ones of the last $Days days (today included), oldest first.
function Select-FsUsageDays {
    [CmdletBinding()]
    param([string[]]$Names = @(), [Parameter(Mandatory)][datetime]$Now, [int]$Days = 35)
    $from = $Now.ToUniversalTime().Date.AddDays(1 - $Days).ToString('yyyy-MM-dd')
    $found = foreach ($n in $Names) {
        $m = [regex]::Match([string]$n, $script:FsUsageDayFile, 'IgnoreCase')
        # Dates in this form sort as text.
        if ($m.Success -and [string]::CompareOrdinal($m.Groups[1].Value, $from) -ge 0) { $m.Groups[1].Value }
    }
    return , @($found | Sort-Object -Unique)
}

# UNC path (lower case) → node id, for every share and folder this run read.
function Get-FsUsageNodeMap {
    [CmdletBinding()]
    param($Nodes = @())
    $map = @{}
    foreach ($n in @($Nodes)) { $map[([string]$n.externalId).ToLowerInvariant()] = [string]$n.id }
    return $map
}

# The node a folder's usage belongs to: the folder itself, or the deepest folder above
# it that was read (the crawler stops at maxDepth). $null when its share was not read.
function Resolve-FsUsageNode {
    [CmdletBinding()]
    param([Parameter(Mandatory)][hashtable]$NodeMap, [Parameter(Mandatory)][string]$HostName, [Parameter(Mandatory)][string]$Share, [string]$Folder)
    $parts = @(([string]$Folder -split '[\\/]') | Where-Object { $_ })
    for ($i = $parts.Count; $i -ge 0; $i--) {
        $rel = if ($i -gt 0) { $parts[0..($i - 1)] -join '\' } else { '' }
        $id = $NodeMap[(Get-FsUncPath -HostName $HostName -Share $Share -RelativePath $rel).ToLowerInvariant()]
        if ($id) { return $id }
    }
    return $null
}

# Who a row is about: the directory's account when the SID is one, otherwise the
# name the server logged (a local account, a deleted one, a computer).
function Get-FsUsageActor {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Row, [hashtable]$DirectoryMatches = @{})
    $m = $DirectoryMatches[([string]$Row.sid).ToUpperInvariant()]
    if ($m -and $m.kind -eq 'principal') { return @{ principalId = [string]$m.id } }
    $name = if ($Row.account) { [string]$Row.account } else { [string]$Row.sid }
    return @{ actorRef = $name }
}

# One day's rows → activity observations. Rows that land on the same node (folders
# below the depth that was read) are added up. Returns the records and how many
# rows had no node because their share is not read by this crawler.
function ConvertTo-FsUsageObservations {
    [CmdletBinding()]
    param(
        $Rows = @(), [Parameter(Mandatory)][string]$Day, [Parameter(Mandatory)][hashtable]$NodeMap,
        [hashtable]$DirectoryMatches = @{}, [Parameter(Mandatory)][string]$HostName, [Parameter(Mandatory)][string]$MeasuredAt
    )
    $start = [datetime]::ParseExact($Day, 'yyyy-MM-dd', [cultureinfo]::InvariantCulture, [System.Globalization.DateTimeStyles]'AssumeUniversal, AdjustToUniversal')
    $byKey = [ordered]@{}
    $skipped = 0
    foreach ($row in @($Rows)) {
        $nodeId = Resolve-FsUsageNode -NodeMap $NodeMap -HostName $HostName -Share ([string]$row.share) -Folder ([string]$row.folder)
        if (-not $nodeId) { $skipped++; continue }
        $actor = Get-FsUsageActor -Row $row -DirectoryMatches $DirectoryMatches
        $key = "$($actor.principalId)|$($actor.actorRef)|$nodeId|$($row.activity)|$($row.outcome)"
        if (-not $byKey.Contains($key)) {
            $byKey[$key] = $actor + @{
                resourceId = $nodeId; activityType = [string]$row.activity; outcome = [string]$row.outcome
                observationKind = $script:FsUsageKind; measuredAt = $MeasuredAt; eventCount = 0
                periodStart = $start.ToString('o'); periodEnd = $start.AddDays(1).ToString('o')
                firstObservedAt = [string]$row.first; lastObservedAt = [string]$row.last
                folders = [System.Collections.Generic.SortedSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
            }
        }
        $rec = $byKey[$key]
        $rec.eventCount += [int]$row.count
        # The times are ISO 8601 in UTC, which sort as text.
        if ([string]::CompareOrdinal([string]$row.first, $rec.firstObservedAt) -lt 0) { $rec.firstObservedAt = [string]$row.first }
        if ([string]::CompareOrdinal([string]$row.last, $rec.lastObservedAt) -gt 0) { $rec.lastObservedAt = [string]$row.last }
        [void]$rec.folders.Add([string]$row.folder)
    }
    $records = foreach ($rec in $byKey.Values) {
        $rec.activityDetail = @{ folders = @($rec.folders | Select-Object -First $script:FsUsageMaxFolders); folderCount = $rec.folders.Count }
        $rec.Remove('folders')
        $rec
    }
    return @{ records = @($records); skipped = $skipped }
}

# What the export says it covers → one coverage row per share that was read and per
# activity it counts. Gaps (the log overflowed between two exports) go into the note.
function ConvertTo-FsUsageCoverage {
    [CmdletBinding()]
    param($Coverage, [Parameter(Mandatory)][hashtable]$NodeMap, [Parameter(Mandatory)][string]$HostName)
    if (-not $Coverage -or -not $Coverage.auditingSince -or -not $Coverage.exportedThrough) { return , @() }
    $gaps = @(if ($Coverage.gaps) { $Coverage.gaps.PSObject.Properties })
    $note = [string]$Coverage.note
    if ($gaps.Count -gt 0) { $note = "$($gaps.Count) gap(s) where the audit log overflowed before it was read. $note".Trim() }
    if ($note.Length -gt 1000) { $note = $note.Substring(0, 1000) }
    $rows = foreach ($share in @($Coverage.shares)) {
        $id = $NodeMap[(Get-FsUncPath -HostName $HostName -Share ([string]$share)).ToLowerInvariant()]
        if (-not $id) { continue }
        foreach ($activity in @($Coverage.activities | Where-Object { $_ })) {
            @{
                resourceId = $id; activityType = [string]$activity; observationKind = $script:FsUsageKind
                coveredFrom = ([datetime]$Coverage.auditingSince).ToUniversalTime().ToString('o')
                coveredTo = ([datetime]$Coverage.exportedThrough).ToUniversalTime().ToString('o')
                actorsKnown = $true; note = $note
            }
        }
    }
    return , @($rows)
}

#endregion Shape

#region Read

# The names of the files on the usage share, or $null when it cannot be listed.
function Get-FsUsageFileNames {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$HostName, [Parameter(Mandatory)][string]$AuthFile, [Parameter(Mandatory)][string]$Share)
    $r = Invoke-FsSmbTool -Tool 'smbclient' -Arguments @("//$HostName/$Share", '-A', $AuthFile, '-c', 'ls')
    if ($r.exitCode -ne 0) { return $null }
    return , @((ConvertFrom-SmbClientListing -Lines $r.lines).files)
}

# The text of one file on the usage share, or $null. Only the two names this crawler
# knows are fetched, so nothing a file is called on the server reaches the command line.
function Get-FsUsageFile {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$HostName, [Parameter(Mandatory)][string]$AuthFile, [Parameter(Mandatory)][string]$Share, [Parameter(Mandatory)][string]$Name)
    if ($Name -ne $script:FsUsageCoverageFile -and $Name -notmatch $script:FsUsageDayFile) { throw "Not a usage file: $Name" }
    $tmp = [System.IO.Path]::GetTempFileName()
    try {
        if (-not (Test-FsSafeCommandArgument $tmp)) { throw "Temporary path cannot be passed to smbclient: $tmp" }
        $r = Invoke-FsSmbTool -Tool 'smbclient' -Arguments @("//$HostName/$Share", '-A', $AuthFile, '-c', "get `"$Name`" `"$tmp`"")
        if ($r.exitCode -ne 0) { return $null }
        return (Get-Content -LiteralPath $tmp -Raw -Encoding utf8)
    }
    finally { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
}

# Everything the usage share holds for the last days: @{ days = [ordered]@{ day = rows }; coverage }.
function Read-FsUsage {
    [CmdletBinding()]
    param([Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$AuthFile, [datetime]$Now = [datetime]::UtcNow)
    $names = Get-FsUsageFileNames -HostName $Settings.host -AuthFile $AuthFile -Share $Settings.usageShare
    if ($null -eq $names) { throw "The usage share \\$($Settings.host)\$($Settings.usageShare) cannot be read. Check that it exists and that the crawler's account may read it, or clear the usageShare setting." }
    $days = [ordered]@{}
    foreach ($day in (Select-FsUsageDays -Names $names -Now $Now -Days $Settings.usageDays)) {
        $text = Get-FsUsageFile -HostName $Settings.host -AuthFile $AuthFile -Share $Settings.usageShare -Name "usage-$day.csv"
        # A day that cannot be fetched is left alone: sending it empty would erase it.
        if ($null -eq $text) { Write-Warning "usage-$day.csv could not be fetched; that day is left as it is."; continue }
        $days[$day] = @($text | ConvertFrom-Csv)
    }
    $coverage = $null
    if ($names -contains $script:FsUsageCoverageFile) {
        $text = Get-FsUsageFile -HostName $Settings.host -AuthFile $AuthFile -Share $Settings.usageShare -Name $script:FsUsageCoverageFile
        if ($text) { $coverage = $text | ConvertFrom-Json }
    }
    return @{ days = $days; coverage = $coverage }
}

#endregion Read

#region Write

# Read the usage share, match it to the folders and accounts of this run, send it.
function Sync-FsUsage {
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$SystemId, [Parameter(Mandatory)]$Settings, [Parameter(Mandatory)][string]$AuthFile, $Nodes = @())
    Write-Host "`nUsage from \\$($Settings.host)\$($Settings.usageShare):" -ForegroundColor Cyan
    Update-CrawlerProgress -Step 'Reading usage' -Pct 90
    $usage = Read-FsUsage -Settings $Settings -AuthFile $AuthFile
    $nodeMap = Get-FsUsageNodeMap -Nodes $Nodes
    [string[]]$sids = @($usage.days.Values | ForEach-Object { $_ } | ForEach-Object { ([string]$_.sid).ToUpperInvariant() } | Where-Object { $_ } | Select-Object -Unique)
    $matched = if ($sids.Count -gt 0) { (Get-FsDirectoryMatches -SystemId $SystemId -Sids $sids).matches } else { @{} }
    $measuredAt = [datetime]::UtcNow.ToString('o')
    $sent = 0; $skipped = 0
    Update-CrawlerProgress -Step 'Writing usage' -Pct 93
    foreach ($day in $usage.days.Keys) {
        $o = ConvertTo-FsUsageObservations -Rows $usage.days[$day] -Day $day -NodeMap $nodeMap -DirectoryMatches $matched -HostName $Settings.host -MeasuredAt $measuredAt
        $start = $o.records | Select-Object -First 1 | ForEach-Object { $_.periodStart }
        if (-not $start) { $start = [datetime]::ParseExact($day, 'yyyy-MM-dd', [cultureinfo]::InvariantCulture, [System.Globalization.DateTimeStyles]'AssumeUniversal, AdjustToUniversal').ToString('o') }
        Send-FsBatch -Endpoint 'ingest/activity-observations' -SystemId $SystemId -Scope @{ observationKind = $script:FsUsageKind; periodStart = $start } -Records $o.records
        $sent += $o.records.Count; $skipped += $o.skipped
    }
    $coverage = ConvertTo-FsUsageCoverage -Coverage $usage.coverage -NodeMap $nodeMap -HostName $Settings.host
    if ($coverage.Count -eq 0) { Write-Warning 'The usage share says nothing about what it covers (coverage.json): the usage is stored, but "not used" cannot be concluded from it.' }
    Send-FsBatch -Endpoint 'ingest/activity-coverage' -SystemId $SystemId -Scope @{ observationKind = $script:FsUsageKind } -Records $coverage
    Write-Host "  $($usage.days.Count) day(s), $sent usage row(s), coverage for $(@($coverage | ForEach-Object { $_.resourceId } | Select-Object -Unique).Count) share(s)" -ForegroundColor Green
    if ($skipped) { Write-Host "  $skipped row(s) left out: their share is not read by this crawler" -ForegroundColor Yellow }
    return @{ days = $usage.days.Count; rows = $sent; skipped = $skipped; coverage = $coverage.Count }
}

#endregion Write
