# SharePoint Online Crawler — Developer Guide

Reads SharePoint Online permissions with an app-only **certificate** login (SPO refuses
secret-based app-only tokens) over SharePoint REST, plus Microsoft Graph for the site list and
UPN → objectId. User docs: [`docs/sync/sharepoint.md`](../../../docs/sync/sharepoint.md).

## Files

| File | Role |
|---|---|
| `Start-SharePointCrawler.ps1` | Thin entry point: config, sign in, register the system, run the phases |
| `SharePointCrawler.Functions.ps1` | Config, certificate import, RFC 7523 client assertion, token cache, `Invoke-SpoHttp` (the only I/O boundary, retries 429/503), paging, system registration |
| `SharePointCrawler.Transform.ps1` | Pure shapers: member claim → reference, node / edge / capability / grant / group records |
| `SharePointCrawler.Read.ps1` | Which sites (scope: `Get-SpoSitePlans` / `Get-SpoWebScope`); one site's webs, lists, role assignments, groups and admins; UPN → objectId in Graph `$batch`es of 20 |
| `SharePointCrawler.Model.ps1` | Pure: site reads → records; member references resolved to holders after all sites are read |
| `SharePointCrawler.Phases.ps1` | Orchestration: read all, resolve, presence, stubs, write |
| `discover.js` | Wizard live discovery: certificate sign-in, the admin site's site list (Graph `getAllSites` as fallback), `/_api/web/webs` per web (5 levels, ~25 s, 6 collections at once). Tests: `discover.test.js` (API vitest) |
| `certificate.js` | PEM / base64 PFX → key + SHA-1 thumbprint, and the RS256 client assertion (Node has no PKCS#12 reader: a small one for PBES2 and PKCS#12-3DES; RC2 refused). `testCertificates.js` builds throwaway keys, certificates and PFX files at test time |
| `SiteScopeTree.jsx` | The wizard's include / exclude tree; logic in `wizardLogic.js` |
| `Test-SharePointFixtures.ps1` | A canned tenant built from `dev/lab-plan.json` that answers the crawler's exact requests |
| `Test-SharePointCrawler.ps1` | Integration test: replays the lab into a live API twice and checks reconcile |
| `dev/` | The lab plan and the seeder that builds it in a real tenant |

Unit tests: `test/unit/SharePointCrawler{Transform,Phases,Functions}.Tests.ps1`.
JS: `wizardLogic.test.js`, `ConfigWizard.test.jsx` (UI vitest), `configValidation.test.js` (API vitest).

## Model (effective-access engine contract, like Azure RM)

- Nodes: `SharePointSite` (id = site collection Id; the root web is this node) → `SharePointWeb`
  (web Id) → `SharePointList` (list Id), linked by `Contains`. The edge to a child that has its
  own role assignments carries `propagates=false`.
- Capability resources `SharePointRoleAssignment` = `<level> @ <node>`, id =
  `Get-CapabilityId(nodeId, levelName)`, only at nodes with their own permissions. Grants are
  `Direct`, `effect=allow`, `propagationScope=selfAndDescendants`.
- `SharePointGroup` (id = SHA256-UUID of site Id + group Id) is in `GROUP_RESOURCE_TYPES`, so the
  group-grant expansion derives per-member `Indirect` rows and the engine walks it.
- The system registers with `tenantId` = the Entra tenant, so `linkDirectorySystems` makes it a
  dependent of the Entra ID system. Users and groups are referenced by objectId; only those the
  directory has not loaded are stubbed (users as a delta batch, groups as `Group` resources).

## Scope (siteUrls / excludeUrls)

Both lists hold site collection **or subsite** URLs, and a URL covers what is below it.
`Get-SpoSitePlans` turns them into one plan per site collection, `@{ url; include }`:

- configured URLs are mapped to their collection with `<url>/_api/site` (one call each, no Graph),
  so several included subsites of one collection are read in a single pass; with no list (or a
  wildcard) every site collection is a candidate. They come from the **admin site**
  (`POST <tenant>-admin.sharepoint.com/_api/SPO.Tenant/GetSitePropertiesFromSharePointByFilters`,
  paged by `NextStartIndexFromSharePoint`, redirect sites and the app catalog skipped), because
  Graph's `getAllSites` is search-backed and missed 10 of 16 sites an hour after they were made.
  Graph is the fallback when the admin site refuses the app or lists nothing (an empty list must
  never become a full sync of "no sites"), and discover.js does the same and an include is given to the longest
  collection URL it sits under (the root site's URL is a prefix of every other one);
- `include = @()` reads the whole collection; otherwise `Get-SpoWebScope` decides per web:
  `full` (included or below: node, permissions, lists, subsites), `path` (above an included
  subsite: node and own permissions only, because the subsite inherits from it; always walks on,
  whatever `includeSubsites` / `maxSubsiteDepth` say) or `skip`;
- an exclude wins over an include, at every level; the collection's groups and admins are always read.

The wizard's tree (`siteScopeState` in `wizardLogic.js`) shows the same three states; keep them in step.
`discover.test.js` fails when discover.js's plumbing filter or sign-in hints drift from the PowerShell ones.

## Things that will bite you

- **Return a collection with a comma** (`return ,$set`) or PowerShell unrolls it: a HashSet of
  one id came back as a string and `.Contains` matched substrings.
- `Invoke-SpoRest` returns a plain array; callers wrap it in `@()`.
- `Limited Access` is plumbing and is skipped unless `includeLimitedAccess`.
- Subsites need their own URL as the REST base (`<subsite url>/_api/web/...`).
