# File Shares (SMB)

!!! warning "Experimental"
    This crawler is [experimental](../reference/experimental-features.md): built and tested, but
    it has had little real-world use so far. It appears in **Admin → Crawlers → Add Crawler** only
    while **Admin → Experimental → Experimental crawlers** is switched on.

Reads the shares of a Windows (or Samba) file server: every share, the folders below it, the
**share permissions** and the **NTFS permissions**. Each permission points at the account or group
the [Active Directory (LDAP)](ldap.md) crawler already loaded, so the matrix, the access graph and an
account's page show file-share access next to everything else — directly, and through every group
on the way.

Nothing is installed on the server. The worker connects over SMB (port 445) with the Samba client
tools.

## Before you start

1. **Crawl the Active Directory first.** Windows permissions name accounts by SID. The file-share
   crawler asks Identity Atlas which account or group carries each SID, and only the Active
   Directory crawler can answer that. A run without it stops with a message saying so.
2. **An account that may read the permissions:**
    - *Share permissions* can only be read by a local administrator of the file server. On a domain
      controller, a member of **Server Operators** is enough.
    - *NTFS permissions* need **Read permissions** and **List folder contents** on every folder. A
      folder the account cannot open is reported in the run log and left without permissions.

    Give the account those rights on purpose and add its SID under *Ignore these accounts*, so its
    own read access does not show up on every folder.

## Settings

| Setting | Meaning |
|---|---|
| File server | Host name, e.g. `fs01.corp.local` |
| Active Directory | Base DN of your Active Directory crawler (`DC=corp,DC=local`). Blank = taken from the host name. Required when you connect by IP address. |
| Only these shares / Skip these shares | One per line. By default every disk share except `NETLOGON`, `SYSVOL` and `print$` |
| Include hidden shares | Also shares ending in `$` (`C$`, `ADMIN$`, …) |
| Folder depth | Levels below each share (default 4; 0 = share roots only) |
| Folder limit | Safety cap (default 5,000). A server with more folders fails the run instead of loading half of it |
| Ignore these accounts | SIDs left out, typically the read account |
| Usage share (`usageShare`) | Share that holds the file server's exported usage, e.g. `IAUsage$`. Blank = no usage is read. See [Usage](#usage) |
| Usage days (`usageDays`) | How many days of exported usage to read each run (default 35) |

## What you see

| On the file server | In Identity Atlas |
|---|---|
| The server | Resource `FileServer` |
| A share | Resource `FileShare`, inside the server |
| A folder | Resource `Folder`, inside its share or parent folder |
| A share permission | `Share Read` / `Share Change` / `Share Full` (or `Deny …`) **@ the share** |
| An NTFS permission set on a folder | `Read And Execute` / `Modify` / `Full Control` / … (or `Deny …`) **@ that folder** |
| Inheritance disabled on a folder | The link into that folder does not pass permissions down |
| Everyone, Authenticated Users, BUILTIN groups | A group of that name |
| A SID nobody has any more (deleted account) | *Unresolved account (S-1-5-21-…)* — worth cleaning up |

Only permissions set **explicitly** on a folder are stored. What a folder inherits is worked out from
its parents, so a permission given on `\fs01\Finance` shows on every folder below it as inherited
access, until a folder that disables inheritance.

A group's permission reaches its members: someone in `FS-Finance-RW` has `Modify` on Finance through
that group, and through every group nested in it.

!!! note "Share and NTFS permissions are shown side by side"
    Windows grants the *narrower* of the two. Identity Atlas shows both, as separate permissions, so
    you can see where a share is wide open (`Everyone: Full`) and the NTFS permissions do the real
    work, or the other way round.

Files are counted but not loaded: access is managed on folders.

Every run is a full read. There is no delta.

## Usage

Who has access is on the folders. Who uses that access is in the file server's Security
log, and that log cannot be read over SMB. So the server does the counting itself: a
scheduled task turns its file audit events into small files on a share, and the crawler
reads that share.

What the server has to provide, on a share only the crawler's account can read:

| File | Holds |
|---|---|
| `usage-<yyyy-MM-dd>.csv` | One row per day, account, folder, activity and outcome: `date, sid, account, share, folder, activity, outcome, count, first, last`. Activity is `Read`, `Write`, `Delete`, `Execute` or `Administer`; outcome is `Success` or `Failure` (a refused attempt) |
| `coverage.json` | Since when auditing is on (`auditingSince`), up to when the log was exported (`exportedThrough`), which `shares` and `activities` are counted, any `gaps`, and a `note` |

The lab's version of that task is `tools/crawlers/fileshare/dev/Export-FileShareUsage.ps1`;
use it as the example for your own server. File names are never exported, only folders.

In Identity Atlas each row becomes an activity observation on the folder (or on the nearest
folder above it that was read, when it lies deeper than the folder depth), for the account
with that SID in Active Directory. An account the directory does not know is kept by the
name the server logged. Each run reads the last days again, so a day that was still
growing is brought up to date; older days stay stored.

Without `coverage.json` the usage is stored, but Identity Atlas cannot tell "not used" from
"not measured", and the run says so.

## Troubleshooting

| Message | Cause |
|---|---|
| `NT_STATUS_LOGON_FAILURE` | Wrong user name or password. Write the name as `CORP\name` or `name@corp.local`. |
| `share permissions not readable` | The account is not a local administrator (Server Operators on a DC). NTFS permissions are still read. |
| `not linked to an Active Directory system` | Run the Active Directory crawler first, or set *Active Directory* to the base DN that crawler uses. |
| `More than maxFolders` | Raise the folder limit or narrow the shares or the depth. |
| `The usage share … cannot be read` | The share named in Usage share does not exist or the read account may not read it. Fix that, or clear the setting. |
