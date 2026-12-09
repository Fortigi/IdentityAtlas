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
  @{ Name = $Name; Desc = "$Name department"; Code = $Codes[$Name]; Root = $ExtraRoot; Folders = $Folders }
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
# Access-based enumeration is always on.
function Get-LabShareParameters {
  [CmdletBinding()]
  param([hashtable]$Share, [string]$Path)
  $p = @{ Name = $Share.Name; Path = $Path; Description = $Share.Desc; FullAccess = @('BUILTIN\Administrators'); FolderEnumerationMode = 'AccessBased' }
  $perm = $Share.Share
  if (-not $perm) { $perm = @{ Change = @('NT AUTHORITY\Authenticated Users') } }
  if ($perm.Full) { $p.FullAccess = @($p.FullAccess) + @($perm.Full) }
  if ($perm.Change) { $p.ChangeAccess = @($perm.Change) }
  if ($perm.Read) { $p.ReadAccess = @($perm.Read) }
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
