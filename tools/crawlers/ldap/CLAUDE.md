# LDAP (Active Directory) Crawler — Developer Guide

Reads an on-premises Active Directory over LDAPS (or StartTLS) with a read-only
bind, through `System.DirectoryServices.Protocols`. Users, computers, (group)
managed service accounts and groups; memberships, nesting, group owners
(`managedBy`) and managers.

User-facing docs: [`docs/sync/ldap.md`](../../../docs/sync/ldap.md).

## Files

| File | Role |
|---|---|
| `crawler.json` | Manifest: type `ldap`, `entryPoint`, `emits`, `configSchema` |
| `Start-LdapCrawler.ps1` | Thin entry point: resolve config, connect, register the system, run the phases, dispose |
| `LdapCrawler.Functions.ps1` | Config resolution, TLS trust, credential, connection, the paged search (`Invoke-LdapSearchStream`, the only I/O boundary), system registration, batch writer |
| `LdapCrawler.Transform.ps1` | Pure shapers over attribute bags (lower-case name → array of values; binary values are `byte[]`). No I/O |
| `LdapCrawler.Phases.ps1` | Read everything, build the model, then write per bucket |
| `ConfigWizard.jsx` / `wizardLogic.js` | Four-step wizard; pure logic in `wizardLogic.js` |
| `Test-LdapCrawler.ps1` | Integration test: replays a canned directory through the real phases into a live API, twice, and checks reconcile |

Unit tests: `test/unit/LdapCrawlerTransform.Tests.ps1`, `test/unit/LdapCrawlerPhases.Tests.ps1`.
JS/UI tests: `configValidation.test.js` (API vitest), `wizardLogic.test.js`,
`ConfigWizard.test.jsx` (UI vitest).

## Model

| AD object | Identity Atlas |
|---|---|
| user (`objectCategory=person`) | Principal `User` |
| computer | Principal `MachineAccount` |
| `msDS-GroupManagedServiceAccount` / `msDS-ManagedServiceAccount` | Principal `ManagedIdentity` |
| group | Resource `Group` |
| `memberOf` + `primaryGroupID` | `Direct` assignment |
| group in a group | `Contains` relationship + per-account `Indirect` assignments |
| `managedBy` on a group | `GroupOwnership` resource + `HasOwnership` + `Direct` assignment |
| `manager` | `managerId` |

Ids are the `objectGUID` (a native uuid), so no `idPrefix`/deterministic ids.
`sourceAnchor` (base64 of `mS-DS-ConsistencyGuid`, else `objectGUID`) and
`objectSid` are kept in `extendedAttributes`: they are the exact keys Entra holds
as `onPremisesImmutableId` and `onPremisesSecurityIdentifier` for a synced account.

## Things that will bite you

**Memberships come from `memberOf`, not `member`.** `member` on a large group is
range-limited (1,500 values) and needs `member;range=` paging. `memberOf` on each
object is not. The primary group (usually Domain Users) is *not* in `memberOf`;
it is resolved from `primaryGroupID` against the group's RID.

**`Get-LdapValue` returns `,$values[0]`.** Without the comma a `byte[]`
(`objectGUID`) is unrolled into the pipeline and every id comes back as a byte.

**Read first, write second.** `Invoke-LdapSyncPhases` reads every object type
before it writes anything. Batches are full syncs scoped per principal type /
resource type, so a half-read directory must not reach the ingest.

**Members and owners need both sides.** They are only written when groups *and*
at least one account type were read; otherwise the full-sync scope would delete
live rows.

**TLS trust differs per OS.** On Windows the crawler uses a
`VerifyServerCertificate` callback with a custom-root `X509Chain`. On Linux
(the worker) that callback is ignored by OpenLDAP, so `Set-LdapOpenLdapTrust`
writes the CA to a temp file and sets `LDAPTLS_CACERT` / `LDAPTLS_REQCERT`
before the first connection. That works because each job runs in a fresh pwsh
process. The worker image needs `libldap2` for this.

**No delta.** A delta request runs a full sync and says so. `uSNChanged` could
drive a delta later, but deletions need the Deleted Objects container.

**Use absolute paths with `[IO.File]`.** .NET's current directory is not the
PowerShell location.
