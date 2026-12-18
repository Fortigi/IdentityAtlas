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

The three files (`New-IIDemosFileShares.ps1`, `FileShareLab.Functions.ps1`, the unit-tested pure part, and `FileShareLab.Directory.ps1`, the AD lookups) must sit side by side. Or on the DC itself, elevated: `.\New-IIDemosFileShares.ps1 -ReaderPassword (Read-Host -AsSecureString)`.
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

## Usage

Permissions say who can; usage says who does. `fileshare-usage-plan.json` lists personas of
the lab by the same specs the share build uses (`head:FIN`, `dept:FIN:5`, `contractor:2`),
what each does on which share, and what Identity Atlas should conclude from it (`expect`):
a direct grant that is only read with, a Domain Users grant someone really writes through,
a contractor who keeps trying a folder he is denied on, and shares and people that stay
idle on purpose.

**Once, to prepare the server** (asks for the domain admin):

```powershell
.\Invoke-IIDemosFileShareUsageSetup.ps1
```

It copies the scripts to `C:\lab` on the DC and runs `New-IIDemosFileShareUsageSetup.ps1`,
which:

1. finds each persona's account and sets the lab password on it
   (`~/.identityatlas-lab/usage/persona-password.txt`, shared with the SharePoint simulator;
   `-KeepPasswords` skips this);
2. switches on Windows file auditing (File System success and failure, and Handle
   Manipulation failure, without which a refused attempt leaves no event) and puts two audit
   rules for everyone, success and failure, on every share root **and every folder below
   it**: the lab's folders do not inherit, so a rule on the root alone reaches nothing. One
   rule is for files (reading, writing, deleting, changing permissions); one is on the
   folder itself (creating and deleting in it), because a write through the handle that
   created a file is not audited. Folder listings are not audited. The Security log goes to
   512 MB;
3. gives every empty file one line of text: reading an empty file leaves no event;
4. schedules `Export-FileShareUsage.ps1` hourly as SYSTEM. It counts the audit events
   (4663, and 4656 for refusals) per day, account, folder, activity and outcome into
   `usage-<date>.csv`, with `coverage.json` beside it, in `C:\lab\usage`, shared read-only
   for `svc-fileshare-reader` as `IAUsage$`. Only counts leave the Security log: no file
   names, no single events. The crawler's read account and the built-in Administrator are
   left out, so crawling and setting up do not count as usage. A failed run writes
   `export-errors.log` there.

`Test-IIDemosFileShareUsageAudit.ps1` checks on the server that one read and one write of a
test file reach the Security log; run it when the export stays empty.

Which account each persona turned out to be is saved to
`~/.identityatlas-lab/usage/fileshare-personas.json`. `-Remove` takes the audit rules, the
task and the share away again.

**Then, every day** (from a Windows workstation that reaches the server on 445):

```powershell
.\Invoke-FileShareLabUsage.ps1 -DryRun   # what today would do
.\Invoke-FileShareLabUsage.ps1
```

It connects to the shares as each persona in turn and reads, changes and adds files. The
same day always makes the same choices. What it did goes to
`~/.identityatlas-lab/usage/runs/fileshare-<date>.json`: the ground truth to hold next to
`\\LAB-DC-01\IAUsage$` and, later, to what the crawler collects.

The file-share crawler will list `IAUsage$` as one more share on its next run.
