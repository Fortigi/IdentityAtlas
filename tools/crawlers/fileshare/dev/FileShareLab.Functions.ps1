<#
.SYNOPSIS
  The pure part of the IIDemos file-share lab (New-IIDemosFileShares.ps1): how a declared
  share turns into root ACEs, folder rules and New-SmbShare parameters. No AD, no disk, so
  it is unit-tested (test/unit/FileShareLab.Tests.ps1). Windows PowerShell 5.1 compatible.
#>

# NTFS rights by the short names the declaration uses.
$script:LabRights = @{
  FullControl = 'FullControl'; Modify = 'Modify'; RX = 'ReadAndExecute'; Read = 'Read'; Write = 'Write'
  List = 'ReadPermissions, ListDirectory, Traverse, ReadAttributes, Synchronize'
}
$script:LabInheritAll = 'ContainerInherit, ObjectInherit'

# One declared ACE: who (a trustee spec, see Resolve-LabTrustee), which right, allow or deny,
# and whether it stays on this folder only.
function New-LabAce {
  [CmdletBinding()]
  param([string]$Who, [string]$Right, [string]$Type = 'Allow', [switch]$ThisFolderOnly)
  @{ Who = $Who; Right = $Right; Type = $Type; ThisFolderOnly = [bool]$ThisFolderOnly }
}

# A department share: the SHR-<code>-* groups go on its root (Get-LabRootAces).
function New-LabDeptShare {
  [CmdletBinding()]
  param([hashtable]$Codes, [string]$Name, [object[]]$Folders, [object[]]$ExtraRoot = @())
  $code = $Codes[$Name]
  @{ Name = $Name; Desc = "$Name department"; Code = $code; Root = $ExtraRoot; Folders = @(@($Folders) + (Get-LabBulkFolders -Code $code)) }
}

# The root of a share: its Owner / Modify / Read groups (department shares), then its own extras.
function Get-LabRootAces {
  [CmdletBinding()]
  param([hashtable]$Share)
  $aces = @()
  if ($Share.Code) {
    $c = $Share.Code
    $aces += (New-LabAce "grp:SHR-$c-Owner" FullControl), (New-LabAce "grp:SHR-$c-Modify" Modify), (New-LabAce "grp:SHR-$c-Read" RX)
  }
  return @($aces + @($Share.Root | Where-Object { $_ }))
}

# The rules a folder ends up with, as specs (Who/Right/Type/Inherit/Propagation). A protected
# folder (inheritance off) gets Administrators + SYSTEM + CREATOR OWNER unless NoAdmins (a planted
# finding), and the crawler's reader List on folders so the crawl can still walk in.
function Get-LabRuleSpecs {
  [CmdletBinding()]
  param([object[]]$Aces = @(), [bool]$Protected = $false, [bool]$NoAdmins = $false, [string]$ReaderSid)
  $specs = @()
  if ($Protected -and -not $NoAdmins) {
    $specs += @{ Who = 'well:BUILTIN\Administrators'; Right = 'FullControl'; Type = 'Allow'; Inherit = $script:LabInheritAll; Propagation = 'None' }
    $specs += @{ Who = 'well:NT AUTHORITY\SYSTEM'; Right = 'FullControl'; Type = 'Allow'; Inherit = $script:LabInheritAll; Propagation = 'None' }
    $specs += @{ Who = 'well:CREATOR OWNER'; Right = 'FullControl'; Type = 'Allow'; Inherit = $script:LabInheritAll; Propagation = 'InheritOnly' }
  }
  if ($Protected -and $ReaderSid) {
    $specs += @{ Who = "sid:$ReaderSid"; Right = 'List'; Type = 'Allow'; Inherit = 'ContainerInherit'; Propagation = 'None' }
  }
  foreach ($a in @($Aces | Where-Object { $_ })) {
    $type = if ($a.Type) { $a.Type } else { 'Allow' }
    $inherit = if ($a.ThisFolderOnly) { 'None' } else { $script:LabInheritAll }
    $specs += @{ Who = $a.Who; Right = $a.Right; Type = $type; Inherit = $inherit; Propagation = 'None' }
  }
  return $specs
}

# New-SmbShare parameters. Default share permission: Authenticated Users Change (NTFS does the
# real work) + Administrators Full; a share may override with Full / Change / Read lists.
# Access-based enumeration is always on. The crawler's read account (Reader) gets Read on
# every share, so a share whose own list leaves out Authenticated Users (Board) is still read.
function Get-LabShareParameters {
  [CmdletBinding()]
  param([hashtable]$Share, [string]$Path, [string]$Reader)
  $p = @{ Name = $Share.Name; Path = $Path; Description = $Share.Desc; FullAccess = @('BUILTIN\Administrators'); FolderEnumerationMode = 'AccessBased' }
  $perm = $Share.Share
  if (-not $perm) { $perm = @{ Change = @('NT AUTHORITY\Authenticated Users') } }
  if ($perm.Full) { $p.FullAccess = @($p.FullAccess) + @($perm.Full) }
  if ($perm.Change) { $p.ChangeAccess = @($perm.Change) }
  $read = @(@($perm.Read) + @($Reader) | Where-Object { $_ })
  if ($read.Count) { $p.ReadAccess = $read }
  return $p
}

# The kind and value of a trustee spec ("grp:SHR-FIN-Modify" -> grp, SHR-FIN-Modify).
#   grp:<sam>  sam:<sam>  well:<NT name>  sid:<SID>  emp:<employeeID>  head:<DEP code>
#   dept:<code>:<n>  leaver:<n>  contractor:<n>
function Split-LabTrusteeSpec {
  [CmdletBinding()]
  param([string]$Spec)
  $kind, $rest = $Spec.Split(':', 2)
  if ($kind -notin 'grp', 'sam', 'well', 'sid', 'emp', 'head', 'dept', 'leaver', 'contractor' -or -not $rest) {
    throw "Unknown trustee spec $Spec"
  }
  return @{ Kind = $kind; Value = $rest }
}

# --- Bulk tree (scale) ---
# Each department share also gets a realistic bulk tree below its hand-written folders, so a
# crawl sees ~1,800 folders and ~6,000 files instead of a handful: Archive\<year>\Q<n>,
# Teams\<team>\{Meetings,Documents,Working\Drafts}, and for client-facing departments
# Clients\<client>\<year>\{Contracts,Correspondence}. Generated from a seed made of the
# department code, so a re-run declares exactly the same tree. A few folders carry the
# everyday drift a real estate has: a client folder locked to one account manager, a team
# member given Modify directly on "Working".

$script:LabTeams = @('Operations', 'Planning', 'Reporting', 'Projects', 'Improvement', 'Onboarding')
$script:LabClients = @(
  'Achterberg Logistics', 'Brinkman Bouw', 'Contoso NL', 'De Vries Retail', 'Eemland Zorg', 'Fabrikam Europe',
  'Gemeente Westwoud', 'Hollandia Foods', 'IJsselstad Energie', 'Jansen Techniek', 'Kroon Verzekeringen',
  'Lindeboom Pharma', 'Maasvlakte Terminals', 'Noordzee Offshore', 'Oranjeboom Media', 'Polder Water',
  'Rijnmond Ziekenhuis', 'Stedin Partners', 'Tulip Hotels', 'Veluwe Recreatie')
$script:LabClientDepartments = @('SLS', 'CS', 'LGL', 'FIN', 'PTN')
# The smallest department (Management) has 6 people: dept:<code>:<n> stays below that.
$script:LabSmallestDepartment = 6
$script:LabDocs = @('Overview.docx', 'Notes.txt', 'Tracker.xlsx', 'Minutes.docx', 'Report.pdf', 'Data.csv', 'Draft.docx', 'Slides.pptx')

# A deterministic random source per department code (String.GetHashCode is randomized per process).
function New-LabRandom {
  [CmdletBinding()]
  param([string]$Code)
  $seed = 0
  foreach ($ch in $Code.ToCharArray()) { $seed = $seed * 31 + [int]$ch }
  return [System.Random]::new($seed)
}

# 2..5 document names for a leaf folder.
function Get-LabLeafFiles {
  [CmdletBinding()]
  param([System.Random]$Random, [string]$Prefix = '')
  $n = $Random.Next(2, 6)
  $files = @()
  for ($i = 0; $i -lt $n; $i++) { $files += "$Prefix$($script:LabDocs[$Random.Next(0, $script:LabDocs.Count)])" }
  return @($files | Select-Object -Unique)
}

function Get-LabArchiveFolders {
  [CmdletBinding()]
  param([System.Random]$Random, [int[]]$Years = @(2019, 2020, 2021, 2022, 2023, 2024))
  $out = @(@{ Path = 'Archive' })
  foreach ($y in $Years) {
    $out += @{ Path = "Archive\$y" }
    foreach ($q in 1..4) { $out += @{ Path = "Archive\$y\Q$q"; Files = (Get-LabLeafFiles -Random $Random -Prefix "$y-Q$q ") } }
  }
  return $out
}

# Teams: every 3rd team's Working folder also has one department member directly on it.
function Get-LabTeamFolders {
  [CmdletBinding()]
  param([System.Random]$Random, [string]$Code)
  $out = @(@{ Path = 'Teams' })
  $count = $Random.Next(3, $script:LabTeams.Count + 1)
  for ($t = 0; $t -lt $count; $t++) {
    $team = "Teams\$($script:LabTeams[$t])"
    $out += @{ Path = $team }, @{ Path = "$team\Meetings"; Files = (Get-LabLeafFiles -Random $Random) }, @{ Path = "$team\Documents"; Files = (Get-LabLeafFiles -Random $Random) }
    $working = @{ Path = "$team\Working" }
    if ($t % 3 -eq 2) { $working.Aces = @((New-LabAce "dept:${Code}:$($Random.Next(0, $script:LabSmallestDepartment))" Modify)) }
    $out += $working, @{ Path = "$team\Working\Drafts"; Files = (Get-LabLeafFiles -Random $Random -Prefix 'DRAFT ') }
  }
  return $out
}

# Clients (client-facing departments only): every 7th client folder is locked (inheritance off)
# to the department's Owner group and one account manager.
function Get-LabClientFolders {
  [CmdletBinding()]
  param([System.Random]$Random, [string]$Code)
  if ($Code -notin $script:LabClientDepartments) { return @() }
  $out = @(@{ Path = 'Clients' })
  for ($c = 0; $c -lt $script:LabClients.Count; $c++) {
    $client = "Clients\$($script:LabClients[$c])"
    $folder = @{ Path = $client }
    if ($c % 7 -eq 3) {
      $folder.Protected = $true
      $folder.Aces = @((New-LabAce "grp:SHR-$Code-Owner" FullControl), (New-LabAce "dept:${Code}:$($Random.Next(0, $script:LabSmallestDepartment))" Modify))
    }
    $out += $folder
    foreach ($y in 2025, 2026) {
      $out += @{ Path = "$client\$y" }
      foreach ($leaf in 'Contracts', 'Correspondence') { $out += @{ Path = "$client\$y\$leaf"; Files = (Get-LabLeafFiles -Random $Random) } }
    }
  }
  return $out
}

# The whole bulk tree for one department share.
function Get-LabBulkFolders {
  [CmdletBinding()]
  param([string]$Code)
  $r = New-LabRandom -Code $Code
  return @((Get-LabArchiveFolders -Random $r) + (Get-LabTeamFolders -Random $r -Code $Code) + (Get-LabClientFolders -Random $r -Code $Code))
}

# The members (employee ids) of the AD groups that give the project folders their Modify
# right: most of each project's team from the IIDemos project list (the same people as
# the project's Entra group), plus the few people the lab put there first.
function Get-LabProjectShareMembership {
  [CmdletBinding()]
  [OutputType([System.Collections.Specialized.OrderedDictionary])]
  param()
  return [ordered]@{
    'FS-PRJ-25026-RW'      = @('E0111', 'E0312', 'E0328', 'E0397', 'E0405', 'E0417', 'E0445', 'E0578', 'E0606', 'E0643', 'E0952', 'E1052', 'E1335')
    'FS-PRJ25028-Team'     = @('E0061', 'E0096', 'E0131', 'E0420', 'E0469', 'E0558', 'E0574', 'E0745', 'E1294', 'E1320')
    'FS-Kafka-Platform-RW' = @('E0095', 'E0138', 'E0403', 'E0416', 'E0595', 'E0857', 'E0938', 'E0990', 'E1002', 'E1072', 'E1091', 'E1335')
  }
}
