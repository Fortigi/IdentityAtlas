<#
.SYNOPSIS
  On the file server, every hour: count the file audit events since the last run into usage
  rows per day, account, folder and activity, and write them where the crawler can read them.

.DESCRIPTION
  Installed and scheduled by New-IIDemosFileShareUsageSetup.ps1 (runs as SYSTEM). Reads the
  Security log (4663 = a file was accessed, 4656 with audit failure = access was refused) and
  keeps, in -OutDir (shared read-only as IAUsage$):

    usage-<yyyy-MM-dd>.csv   date, sid, account, share, folder, activity, outcome, count, first, last
    coverage.json            since when auditing is on, up to when events were exported,
                             which shares are audited, and any stretch the log lost

  Only counts leave the server: no file names, no single events. Each event is counted once
  (state.json remembers the last record read). Windows PowerShell 5.1.
#>
[CmdletBinding()]
param(
  [string]$OutDir = 'C:\lab\usage',
  [string]$ShareRoot = 'C:\Shares',
  [string[]]$ExcludeSids = @()
)
$ErrorActionPreference = 'Stop'
# A scheduled task passes several SIDs as one comma-separated word.
$ExcludeSids = @($ExcludeSids | ForEach-Object { $_ -split ',' } | Where-Object { $_ })
# A failed run must be findable: the task itself shows only an exit code.
trap { "$([datetime]::UtcNow.ToString('o')) $_ | $($_.ScriptStackTrace)" | Add-Content -LiteralPath (Join-Path $OutDir 'export-errors.log'); exit 1 }
. (Join-Path $PSScriptRoot 'FileShareUsage.Functions.ps1')

# File System auditing, by its fixed GUID (the name is localised). A domain controller's
# policy refresh can switch it off again, so every run switches it back on. Handle
# Manipulation, failures only: without it a refused access (4656) is not logged at all.
function Enable-FsAuditPolicy {
  $null = & auditpol.exe /set /subcategory:'{0CCE921D-69AE-11D9-BED3-505054503030}' /success:enable /failure:enable
  $null = & auditpol.exe /set /subcategory:'{0CCE9223-69AE-11D9-BED3-505054503030}' /failure:enable
}

# What the last run left behind, or a fresh start: nothing read yet, auditing since now.
function Read-FsUsageState([string]$Path, [datetime]$Now) {
  $state = if (Test-Path -LiteralPath $Path) { Get-Content -LiteralPath $Path -Raw | ConvertFrom-Json } else { $null }
  if ($state) { return $state }
  return [pscustomobject]@{ lastRecordId = 0; auditingSince = $Now.ToString('o'); exportedThrough = $Now.ToString('o'); gaps = @() }
}

# Share name -> folder, for the shares below the lab's share root.
function Get-FsSharePaths([string]$Root) {
  $paths = @{}
  foreach ($s in (Get-SmbShare | Where-Object { $_.Path -and $_.Path.StartsWith("$Root\", [System.StringComparison]::OrdinalIgnoreCase) })) { $paths[$s.Name] = $s.Path }
  return $paths
}

# The stretches the log lost, with a new one when its oldest record is newer than the one
# after the last we read.
function Get-FsUsageGaps($State) {
  $gaps = @($State.gaps | Where-Object { $_ })
  $oldest = Get-WinEvent -LogName Security -MaxEvents 1 -Oldest
  if (Test-FsUsageLogGap -LastRecordId ([long]$State.lastRecordId) -OldestRecordId $oldest.RecordId) {
    $gaps += [pscustomobject]@{ from = $State.exportedThrough; to = $oldest.TimeCreated.ToUniversalTime().ToString('o'); reason = 'the Security log overwrote events before they were exported' }
  }
  return $gaps
}

# The file audit events after one record id. No match is an empty list, not an error.
function Read-FsAuditEvents([long]$After) {
  $xpath = "*[System[(EventID=4663 or EventID=4656) and EventRecordID > $After]]"
  try { return @(Get-WinEvent -LogName Security -FilterXPath $xpath -Oldest -ErrorAction Stop) }
  catch { if ($_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound*') { throw } }
  return @()
}

# One log record -> what the usage rows are made of, or nothing when it is not about a file.
# $Folders remembers which object names are folders, so each is looked up once.
function ConvertFrom-FsLogRecord($Record, [hashtable]$Folders) {
  $data = @{}
  foreach ($d in ([xml]$Record.ToXml()).Event.EventData.Data) { $data[$d.Name] = $d.'#text' }
  $name = [string]$data['ObjectName']
  if ($name -and -not $Folders.ContainsKey($name)) { $Folders[$name] = [System.IO.Directory]::Exists($name) }
  $failure = [bool]($Record.Keywords -band 0x10000000000000)   # the audit-failure keyword
  return ConvertTo-FsAuditEvent -EventId $Record.Id -Failure $failure -Time $Record.TimeCreated.ToUniversalTime() -Data $data -IsFolder ([bool]($name -and $Folders[$name]))
}

# Add each day's new rows to that day's file.
function Save-FsUsageDays([string]$Dir, [hashtable]$RowsByDay) {
  foreach ($day in $RowsByDay.Keys) {
    $file = Join-Path $Dir "usage-$day.csv"
    $existing = if (Test-Path -LiteralPath $file) { @(Import-Csv -LiteralPath $file) } else { @() }
    Merge-FsUsageRows -Existing $existing -New $RowsByDay[$day].ToArray() | Export-Csv -LiteralPath $file -NoTypeInformation -Encoding UTF8
  }
}

Enable-FsAuditPolicy
$null = New-Item -ItemType Directory -Force -Path $OutDir
$statePath = Join-Path $OutDir 'state.json'
$now = [datetime]::UtcNow
$state = Read-FsUsageState -Path $statePath -Now $now
$sharePaths = Get-FsSharePaths -Root $ShareRoot
$gaps = Get-FsUsageGaps -State $state
$events = Read-FsAuditEvents -After ([long]$state.lastRecordId)

$rowsByDay = @{}
$folders = @{}
$last = [long]$state.lastRecordId
foreach ($e in $events) {
  if ($e.RecordId -gt $last) { $last = $e.RecordId }
  $audit = ConvertFrom-FsLogRecord -Record $e -Folders $folders
  if (-not $audit) { continue }
  foreach ($row in (ConvertTo-FsUsageRows -AuditEvent $audit -SharePaths $sharePaths -ExcludeSids $ExcludeSids)) {
    if (-not $rowsByDay.ContainsKey($row.date)) { $rowsByDay[$row.date] = New-Object System.Collections.Generic.List[object] }
    $rowsByDay[$row.date].Add($row)
  }
}
Save-FsUsageDays -Dir $OutDir -RowsByDay $rowsByDay

$state = [pscustomobject]@{ lastRecordId = $last; auditingSince = $state.auditingSince; exportedThrough = $now.ToString('o'); gaps = $gaps }
$state | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $statePath -Encoding UTF8
[pscustomobject]@{
  server = $env:COMPUTERNAME; auditingSince = $state.auditingSince; exportedThrough = $state.exportedThrough
  shares = @($sharePaths.Keys | Sort-Object); activities = $script:FsUsageActivities; excludedSids = $ExcludeSids; gaps = $gaps
  note = 'Counts of file reads, writes, deletes and permission changes per account and folder, from Windows file auditing. Adding a file counts as a write in its folder. Folder listings and local system activity are not counted; a read of an empty file leaves no trace.'
} | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $OutDir 'coverage.json') -Encoding UTF8
"$($events.Count) events read, $(@($rowsByDay.Keys).Count) day file(s) updated."
