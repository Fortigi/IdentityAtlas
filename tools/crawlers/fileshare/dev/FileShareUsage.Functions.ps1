<#
.SYNOPSIS
  The pure part of the file-share usage lab: what a usage plan may contain, and how file
  audit events turn into counted usage rows (Export-FileShareUsage.ps1). No AD, no disk, no
  event log, so it is unit-tested (test/unit/FileShareUsage.Tests.ps1).
  Windows PowerShell 5.1 compatible: it also runs on the file server.
#>

$script:FsUsageVerbs = @('read', 'edit', 'create')

# What is wrong with a persona as such: no trustee spec, listed twice, or idle and yet acting.
function Test-FsUsagePersona {
  [CmdletBinding()]
  param([Parameter(Mandatory)][string]$Who, [int]$ActionCount, [Parameter(Mandatory)][hashtable]$Seen, [string[]]$Idle = @())
  if ($Who -notmatch '^(head|dept|contractor|emp):.+') { "${Who}: not a trustee spec (head: dept: contractor: emp:)" }
  if ($Seen.ContainsKey($Who)) { "$Who is listed twice" }
  $Seen[$Who] = $true
  if ($Idle -contains $Who -and $ActionCount -gt 0) { "$Who is idle but has actions" }
}

# What is wrong with one action: its verb, its share, an idle place, its chance.
function Test-FsUsageAction {
  [CmdletBinding()]
  param([Parameter(Mandatory)][string]$Who, [Parameter(Mandatory)]$Action, [string[]]$Idle = @())
  $place = (@($Action.share, $Action.folder) | Where-Object { $_ }) -join '\'
  $at = "$Who $($Action.do) $place"
  if ($script:FsUsageVerbs -notcontains $Action.do) { return "${at}: unknown action '$($Action.do)'" }
  if (-not $Action.share) { return "${at}: no share" }
  foreach ($quiet in $Idle) {
    if ($place -eq $quiet -or $place.StartsWith("$quiet\", [System.StringComparison]::OrdinalIgnoreCase)) { "${at}: '$quiet' is listed as idle" }
  }
  $chanceGiven = $null -ne $Action.chance
  if ($chanceGiven -and ([double]$Action.chance -le 0 -or [double]$Action.chance -gt 1)) { "${at}: chance must be above 0 and at most 1" }
}

# What is wrong with one actor of the plan (a persona, or 'everyone'): itself and its actions.
function Test-FsUsageActor {
  [CmdletBinding()]
  param([Parameter(Mandatory)][string]$Who, $Actions, [Parameter(Mandatory)][hashtable]$Seen, [string[]]$Idle = @())
  $own = @($Actions | Where-Object { $_ })
  if ($Who -ne 'everyone') { Test-FsUsagePersona -Who $Who -ActionCount $own.Count -Seen $Seen -Idle $Idle }
  foreach ($action in $own) { Test-FsUsageAction -Who $Who -Action $action -Idle $Idle }
}

# What is wrong with a usage plan. Empty = fine. An idle entry is a promise ("nobody uses
# this"), so an action by or inside one is an error.
function Test-FsUsagePlan {
  [CmdletBinding()]
  param([Parameter(Mandatory)]$Plan)
  [string[]]$idle = @(@($Plan.idle) | Where-Object { $_ } | ForEach-Object { $_.what })
  $seen = @{}
  $sets = @(@($Plan.personas) | Where-Object { $_ } | ForEach-Object { , @($_.who, $_.actions) })
  if ($Plan.everyone) { $sets += , @('everyone', $Plan.everyone.actions) }
  [string[]]$errors = @(foreach ($set in $sets) { Test-FsUsageActor -Who $set[0] -Actions $set[1] -Seen $seen -Idle $idle })
  return $errors
}

# Whether the Security log lost events between two runs: its oldest record is newer than the
# one right after the last record read. A first run (nothing read yet) has lost nothing.
function Test-FsUsageLogGap {
  [CmdletBinding()]
  param([long]$LastRecordId, [long]$OldestRecordId)
  return ($LastRecordId -gt 0 -and $OldestRecordId -gt ($LastRecordId + 1))
}

# One audit record, as plain values, -> the event ConvertTo-FsUsageRows takes, or nothing:
# a 4656 that is not a refusal (a handle was merely opened) and anything that is not a file
# say nothing about use.
function ConvertTo-FsAuditEvent {
  [CmdletBinding()]
  param([int]$EventId, [bool]$Failure, [datetime]$Time, [Parameter(Mandatory)][hashtable]$Data, [bool]$IsFolder)
  if ($EventId -eq 4656 -and -not $Failure) { return $null }
  if ($Data['ObjectType'] -ne 'File') { return $null }
  return [pscustomobject]@{
    Time = $Time; Sid = $Data['SubjectUserSid']; Account = $Data['SubjectUserName']
    ObjectName = $Data['ObjectName']; AccessMask = [Convert]::ToInt64([string]$Data['AccessMask'], 16); Failure = $Failure
    IsFolder = $IsFolder
  }
}

# Every activity type ConvertTo-FsUsageActivity can give: what the export says it counts.
$script:FsUsageActivities = @('Read', 'Write', 'Execute', 'Delete', 'Administer')

# The activity types of the usage model that a file access mask stands for. A mask can carry
# several rights; rights that say nothing about use (read attributes, synchronize) give none.
function ConvertTo-FsUsageActivity {
  [CmdletBinding()]
  param([Parameter(Mandatory)][long]$AccessMask)
  $out = @()
  if ($AccessMask -band 0x1) { $out += 'Read' }                    # ReadData
  if ($AccessMask -band 0x6) { $out += 'Write' }                   # WriteData, AppendData
  if ($AccessMask -band 0x20) { $out += 'Execute' }                # Execute
  if ($AccessMask -band 0x10040) { $out += 'Delete' }              # DELETE, DeleteChild
  if ($AccessMask -band 0xC0000) { $out += 'Administer' }          # WRITE_DAC, WRITE_OWNER
  return $out
}

# Where a file sits: the share whose folder holds it (the deepest one when shares nest) and
# its folder below that share. $null when it is in no share. The file name is dropped: usage
# is kept per folder, never per file. With -IsFolder the object is itself a folder (a file was
# added to it or removed from it), so the whole path is the folder.
function Split-FsUsagePath {
  [CmdletBinding()]
  param([Parameter(Mandatory)][string]$ObjectName, [Parameter(Mandatory)][hashtable]$SharePaths, [switch]$IsFolder)
  $best = $null
  foreach ($share in $SharePaths.Keys) {
    $root = ([string]$SharePaths[$share]).TrimEnd('\')
    $inside = $ObjectName.StartsWith("$root\", [System.StringComparison]::OrdinalIgnoreCase)
    $isRoot = $IsFolder -and $ObjectName.TrimEnd([char]92) -ieq $root
    if (-not $inside -and -not $isRoot) { continue }
    if ($null -eq $best -or $root.Length -gt $best.Root.Length) { $best = @{ Share = $share; Root = $root } }
  }
  if ($null -eq $best) { return $null }
  if ($ObjectName.TrimEnd([char]92).Length -le $best.Root.Length) { return @{ Share = $best.Share; Folder = '' } }
  $rest = $ObjectName.Substring($best.Root.Length + 1).TrimEnd([char]92)
  if ($IsFolder) { return @{ Share = $best.Share; Folder = $rest } }
  $cut = $rest.LastIndexOf('\')
  $folder = if ($cut -lt 0) { '' } else { $rest.Substring(0, $cut) }
  return @{ Share = $best.Share; Folder = $folder }
}

# Whether an account's file access is left out: the machine itself, computer accounts, and
# the accounts named (the crawler's reader, which only reads permissions).
function Test-FsUsageExcludedActor {
  [CmdletBinding()]
  param([string]$Sid, [string]$Account, [string[]]$ExcludeSids = @())
  if (-not $Sid -or $Sid -eq 'S-1-5-18' -or $Sid -eq 'S-1-5-19' -or $Sid -eq 'S-1-5-20') { return $true }
  if ($Account -and $Account.EndsWith('$')) { return $true }
  return ($ExcludeSids -contains $Sid)
}

# One audit event as usage rows: one per activity type it stands for, none when it is not
# about a file in a share or its actor is left out. $AuditEvent: Time (UTC datetime), Sid, Account,
# ObjectName, AccessMask, Failure (bool), IsFolder (bool: the object is a folder). On a folder
# only adding and removing counts: listing it is not use of its content.
function ConvertTo-FsUsageRows {
  [CmdletBinding()]
  param([Parameter(Mandatory)]$AuditEvent, [Parameter(Mandatory)][hashtable]$SharePaths, [string[]]$ExcludeSids = @())
  if (Test-FsUsageExcludedActor -Sid $AuditEvent.Sid -Account $AuditEvent.Account -ExcludeSids $ExcludeSids) { return @() }
  if (-not $AuditEvent.ObjectName) { return @() }
  $isFolder = [bool]$AuditEvent.IsFolder
  $place = Split-FsUsagePath -ObjectName $AuditEvent.ObjectName -SharePaths $SharePaths -IsFolder:$isFolder
  if ($null -eq $place) { return @() }
  $stamp = $AuditEvent.Time.ToString('yyyy-MM-ddTHH:mm:ssZ')
  $rows = @()
  foreach ($activity in (ConvertTo-FsUsageActivity -AccessMask $AuditEvent.AccessMask)) {
    if ($isFolder -and @('Read', 'Execute') -contains $activity) { continue }
    $rows += [pscustomobject]@{
      date = $AuditEvent.Time.ToString('yyyy-MM-dd'); sid = $AuditEvent.Sid; account = $AuditEvent.Account
      share = $place.Share; folder = $place.Folder; activity = $activity
      outcome = $(if ($AuditEvent.Failure) { 'Failure' } else { 'Success' })
      count = 1; first = $stamp; last = $stamp
    }
  }
  return $rows
}

# Add new rows to the rows a day already has: one row per account, folder, activity and
# outcome, with the counts added and the first and last moment kept.
function Merge-FsUsageRows {
  [CmdletBinding()]
  param([object[]]$Existing = @(), [object[]]$New = @())
  $byKey = [ordered]@{}
  foreach ($row in @($Existing) + @($New)) {
    if ($null -eq $row) { continue }
    $key = "$($row.date)|$($row.sid)|$($row.share)|$($row.folder)|$($row.activity)|$($row.outcome)".ToLowerInvariant()
    if (-not $byKey.Contains($key)) {
      $byKey[$key] = [pscustomobject]@{
        date = $row.date; sid = $row.sid; account = $row.account; share = $row.share; folder = $row.folder
        activity = $row.activity; outcome = $row.outcome; count = [long]$row.count; first = [string]$row.first; last = [string]$row.last
      }
      continue
    }
    $have = $byKey[$key]
    $have.count = [long]$have.count + [long]$row.count
    if ([string]::CompareOrdinal([string]$row.first, $have.first) -lt 0) { $have.first = [string]$row.first }
    if ([string]::CompareOrdinal([string]$row.last, $have.last) -gt 0) { $have.last = [string]$row.last }
  }
  return @($byKey.Values)
}
