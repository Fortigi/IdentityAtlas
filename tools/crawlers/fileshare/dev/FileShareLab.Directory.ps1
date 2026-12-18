<#
.SYNOPSIS
  How the IIDemos file-share lab finds its people in Active Directory. Shared by
  New-IIDemosFileShares.ps1 (who gets which permission) and
  New-IIDemosFileShareUsageSetup.ps1 (which account a usage persona is), so both mean the
  same account by 'dept:FIN:5'.

  Dot-sourced on the domain controller (Windows PowerShell 5.1, ActiveDirectory module) by a
  script that has set $dn (the domain DN) and defines Say.
#>

function Dep($code) { Get-ADGroup -Filter "SamAccountName -eq 'DEP-$code'" -Properties managedBy -ErrorAction SilentlyContinue }

function DeptMembers($code) {
  $g = Dep $code
  if (-not $g) { return @() }
  @(Get-ADGroupMember $g | Where-Object objectClass -eq 'user' | Sort-Object SamAccountName | ForEach-Object { Get-ADUser $_ -Properties employeeID })
}

function Emp($id) {
  $u = Get-ADUser -Filter "employeeID -eq '$id'" -SearchBase "OU=IIDemos,$dn" -Properties employeeID |
    Where-Object { $_.SamAccountName -notmatch '^(adm|t0|cadm)-' } | Select-Object -First 1
  if (-not $u) { Say "  ! no AD user with employeeID $id"; return $null }
  $u
}

function Contractors { @(Get-ADUser -SearchBase "OU=Contractors,OU=IIDemos,$dn" -Filter * | Sort-Object SamAccountName) }

# The one account a person spec stands for, or $null:
#   emp:<employeeID>  head:<DEP code>  dept:<code>:<n>  contractor:<n>
function Get-LabPerson {
  [CmdletBinding()]
  param([string]$spec)
  $kind, $rest = $spec.Split(':', 2)
  switch ($kind) {
    'emp' { return Emp $rest }
    'head' { $g = Dep $rest; if ($g -and $g.managedBy) { return Get-ADUser $g.managedBy } else { return $null } }
    'dept' { $c, $n = $rest.Split(':'); $m = DeptMembers $c; if ($m.Count -gt [int]$n) { return $m[[int]$n] } else { return $null } }
    'contractor' { $l = Contractors; if ($l.Count -gt [int]$rest) { return $l[[int]$rest] } else { return $null } }
  }
  return $null
}
