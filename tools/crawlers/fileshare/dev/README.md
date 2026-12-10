# File-share lab (IIDemos)

Builds a realistic file-server estate on the lab domain controller so the file-share crawler
has something worth reading: ~30 shares, AGDLP groups, share + NTFS permissions, files, and a
set of planted mistakes (open shares, broken inheritance, direct user grants, a deny, a
leaver, an orphaned SID). The full list is in the header of `New-IIDemosFileShares.ps1`.

## Run it

From a workstation that can reach the DC on 5986:

```powershell
.\Invoke-IIDemosFileShareLab.ps1
```

Both files (`New-IIDemosFileShares.ps1` and `FileShareLab.Functions.ps1`, the unit-tested pure part) must sit side by side. Or on the DC itself, elevated: `.\New-IIDemosFileShares.ps1 -ReaderPassword (Read-Host -AsSecureString)`.
It is idempotent: re-running converges share and NTFS permissions to the declaration.

## Then crawl

1. Run the LDAP crawler against the domain first, so the new `SHR-*` / `FS-*` groups and
   `svc-fileshare-reader` exist in Identity Atlas (SIDs resolve against it).
2. Add a **File share** crawler: host `LAB-DC-01.lab.identityatlas.io`, account
   `svc-fileshare-reader`, domain `LAB`, and put the SID the script printed in
   *Exclude trustee SIDs*.
3. Open a user in the access graph: shares and folders appear with Direct and group-derived
   access, and the planted findings show up as direct grants, Everyone/Domain Users grants and
   unresolved SIDs.
