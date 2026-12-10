<#
.SYNOPSIS
    Fixture builders for the LDAP crawler's tests: directory entries as the
    crawler reads them, without a domain controller.

.DESCRIPTION
    Dot-sourced by the Pester suites (test/unit/LdapCrawler*.Tests.ps1) and by
    the live self-test Test-LdapCrawler.ps1, so the shapes they build stay the
    same everywhere.
#>

[CmdletBinding()]
param()

# SID bytes for S-1-5-<sub-authorities>: revision 1, the count, NT authority (5),
# then each sub-authority little-endian.
function New-SidBytes {
    param([uint32[]]$SubAuthorities)
    $bytes = [System.Collections.Generic.List[byte]]::new()
    $bytes.Add(1); $bytes.Add([byte]$SubAuthorities.Count)
    foreach ($b in 0, 0, 0, 0, 0, 5) { $bytes.Add([byte]$b) }
    foreach ($s in $SubAuthorities) { $bytes.AddRange([BitConverter]::GetBytes([uint32]$s)) }
    return ,$bytes.ToArray()
}

# An attribute bag as the reader returns it: lower-case names, every value a list.
function New-Bag {
    param([hashtable]$Attrs)
    $bag = @{}
    foreach ($k in $Attrs.Keys) { $bag[$k.ToLowerInvariant()] = @($Attrs[$k]) }
    return $bag
}
