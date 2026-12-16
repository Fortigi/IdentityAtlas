# File Share (SMB) Crawler — Developer Guide

Reads one Windows (or Samba) file server over SMB with the Samba client tools — no
agent on the server. Shares, folders, share permissions, NTFS permissions. Trustees
(SIDs) resolve to the Active Directory crawler's accounts and groups.

User-facing docs: [`docs/sync/fileshare.md`](../../../docs/sync/fileshare.md).

## Files

| File | Role |
|---|---|
| `crawler.json` | Manifest: type `fileshare`, `emits`, `configSchema` |
| `Start-FileShareCrawler.ps1` | Thin entry point: settings, auth file, register system, phases, clean up |
| `FileShareCrawler.Parse.ps1` | Pure parsers for `smbclient -L -g`, `rpcclient netsharegetinfo 502`, `smbcacls --numeric`, `smbclient ls` |
| `FileShareCrawler.Transform.ps1` | Pure: access mask → level, ACE flags → propagationScope, node / capability / grant records, trustee stubs |
| `FileShareCrawler.Functions.ps1` | Settings, the SMB boundary (`Invoke-FsSmbTool`, the only I/O), system registration, SID lookup, batch writer |
| `FileShareCrawler.Phases.ps1` | Walk (read everything) → resolve SIDs → build → write |
| `FileShareCrawler.Activity.ps1` | Usage (setting `usageShare`): the server's exported, counted file audit events → activity observations (`Events`, one full sync per day) and coverage |
| `Test-FileShareFixtures.ps1` | A canned file server: tool output in the real formats |
| `Test-FileShareCrawler.ps1` | Integration test: fixture server into the live API, twice (reconcile) |
| `ConfigWizard.jsx` / `wizardLogic.js` / `Summary.jsx` | UI |
| `dev/` | The IIDemos lab: script that builds the demo shares on the lab DC |

Unit tests: `test/unit/FileShareCrawlerTransform.Tests.ps1`, `test/unit/FileShareCrawlerPhases.Tests.ps1`.

## Model (effective-access engine contract, §6)

```
FileServer ─Contains→ FileShare ─Contains→ Folder ─Contains→ Folder …
                         │                    │
              "Share Change @ \h\S"   "Modify @ \h\S\F"     (capability resources)
                         │                    │
                    Direct grants: effect allow|deny, propagationScope self|descendants|selfAndDescendants
```

- Node ids: `Get-CapabilityId(<lower-case UNC path>, 'fileshare-node')`. Capability ids:
  `Get-CapabilityId(<node id>, 'ntfs-Modify' | 'ntfs-deny-Modify' | 'share-Read' …)`.
- Only **explicit** ACEs are stored. Inherited ones are what the engine derives over `Contains`.
  Exception: the share root keeps its inherited ACEs (they come from the volume, which is not
  crawled), flagged `inheritedFromAbove`.
- `SE_DACL_PROTECTED` (control 0x1000) on a folder → `propagates=false` on the edge into it.
- Group grants reach members through the generic group-grant expansion (`groupGrantExpansion.js`) —
  the crawler writes no per-member rows.
- Deny ACEs are stored as `effect='deny'` on a separate "Deny …" capability. The engine's
  `AdditiveAllow` policy ignores deny today (spec §8, P3); the data is ready for `NtfsCanonical`.

## Trustees

The system registers with `tenantId` = the AD base DN (configured, or derived from the host's
domain), which `linkDirectorySystems` uses to link it to the `ActiveDirectory` system the LDAP
crawler registered. `POST /ingest/directory-sids` then maps SIDs to that directory's rows.
Unresolved: well-known SIDs become `Group` stubs of this system ("Everyone"); domain SIDs nobody
holds become `User` stubs flagged `orphanedSid`. SYSTEM, CREATOR OWNER/GROUP and TrustedInstaller
are skipped. An unlinked directory stops the run before anything is written.

## Things that will bite you

- **Share permissions need admin.** `NetShareGetInfo` level 502 is refused to non-admins; on a DC,
  Server Operators. The run warns per share and still reads NTFS.
- **The credential goes in an auth file** (`-A`, mode 0600, deleted in `finally`), never on argv.
- **Never put a folder or share name into a `-c` command string.** smbclient and rpcclient split `-c` on `;` whatever the quoting, so a folder named `x;lcd ..;put …` on a crawled share runs commands as the crawler. The folder goes in as `-D <path>` (its own argv entry); a share name with `;`, `"` or a line break is not given to rpcclient at all (`Test-FsSafeCommandArgument`).
- **`smbclient ls` names hold spaces** — the line is parsed from the right (date, size, attributes).
- **A partial walk must not be written**: `maxFolders` hit → throw before any batch.
- **`maxDepth = 0` is a real value** (share roots only) — don't test it for truthiness.
- **Generic rights** (`GENERIC_ALL` …) appear on inherit-only ACEs; `Expand-FsGenericMask` maps them.
