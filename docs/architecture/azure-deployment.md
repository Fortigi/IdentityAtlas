# Azure deployment — Simple shape

> Companion to the Bicep in [`/azure`](https://github.com/Fortigi/IdentityAtlas/tree/main/azure).
> One-click install: see the [README's Deploy to Azure button](https://github.com/Fortigi/IdentityAtlas/blob/main/README.md#deploy-to-azure).
> **Target:** customers whose networking is owned by a central CCoE. The default public network mode needs no VNet, private endpoints or public IP that you provision; an opt-in private mode adds them for new deployments, and an internal mode also takes the web app off the internet (see [Network modes](#network-modes)).

## What you get

```
                                    Internet
                                       │
                                       ▼  https://<app>.azurewebsites.net
                                       │  (Microsoft-managed TLS cert)
                    ┌──────────────────────────────────────┐
                    │  App Service Plan (Linux)            │
                    │  ┌──────────────────────────────┐    │
                    │  │  App Service                 │    │
                    │  │  Pulls ghcr.io/fortigi/      │    │
                    │  │   identity-atlas:latest      │    │
                    │  │  Mounts /data/uploads        │    │
                    │  │  KV refs for master key +    │    │
                    │  │   DB password                │    │
                    │  └──────────────────────────────┘    │
                    └──────────────────────────────────────┘
                                       │
            ┌──────────────────────────┼─────────────────────────────┐
            ▼                          ▼                             ▼
   ┌──────────────────┐     ┌────────────────────┐        ┌──────────────────┐
   │ Postgres Flex    │     │ Azure Files share  │        │ Key Vault         │
   │ Public endpoint, │     │ (Storage Account)  │        │ Public endpoint,  │
   │ firewall: web    │     │ /data/uploads      │        │ Azure RBAC.       │
   │ app outbound IPs │     │ shared with worker │        │ master key +      │
   │ only             │     └────────────────────┘        │ DB password.      │
   └──────────────────┘                                   └──────────────────┘

                ─── Container Apps Environment (Consumption, no VNet) ───
                                       │
                                       ▼
                    ┌──────────────────────────────────────┐
                    │  Container App: worker (always-on)   │
                    │  Pulls ghcr.io/fortigi/              │
                    │   identity-atlas-worker:latest       │
                    │  Mounts the same /data/uploads share │
                    │  Polls App Service /api for queued   │
                    │   crawler jobs every 60s             │
                    └──────────────────────────────────────┘
```

**Inventory: 8 resource families** (App Service Plan + App Service, Postgres, Storage, Key Vault, Log Analytics, ACA Environment, ACA App, managed identities). No VNet, no private endpoints, no NSG.

## Sizing — pick at deploy time

The Deploy-to-Azure form shows a `sizeProfile` dropdown. Pick what matches your tenant.

| Profile | App Service | Postgres | Worker | ~€/mo | Use case |
|---|---|---|---|---|---|
| **xs** | B1 (1 vCPU / 1.75 GB) | B1ms Burstable (1 vCPU / 2 GB) | 0.25 vCPU / 0.5 GB | **45** | Demo / proof-of-concept / non-production |
| **s** ✅ default | B2 (2 vCPU / 3.5 GB) | B2s Burstable (2 vCPU / 4 GB) | 0.25 vCPU / 0.5 GB | **79** | Small production — single team of analysts, < 10k principals |
| **m** | S1 (+ staging slot) | B2s Burstable | 0.25 vCPU / 0.5 GB | **113** | Mid-sized, 10-25k principals, blue/green deploys |
| **l** | P1v3 (2 vCPU / 8 GB) | D2ds_v5 GeneralPurpose (2 vCPU / 8 GB) | 0.5 vCPU / 1 GB | **244** | Large tenant, 25-50k principals, sustained throughput |
| **xl** | P2v3 (4 vCPU / 16 GB) | D4ds_v5 GeneralPurpose (4 vCPU / 16 GB) | 0.5 vCPU / 1 GB | **469** | Enterprise — 50k+ principals, multiple concurrent analyst teams |

(All West Europe, ex VAT, single replica, no HA, Linux. Costs assume BYO Log Analytics; add ~€3-5/mo if a new workspace is created.)

**Scaling later** = re-click the button (or rerun `deploy.ps1`) with a different `sizeProfile`. Azure resizes the App Service Plan + Postgres in place — no data loss, ~2-3 min of Postgres downtime while the SKU swap happens.

**One-way ratchet:** `l` and `xl` use Postgres `GeneralPurpose`. You can't scale a Postgres Flex server from `GeneralPurpose` back to `Burstable` — only within the same tier. Pick `l`/`xl` only when you actually need the GP compute.

## "Fast and snappy" design choices

- **Always On** on the App Service Plan (B1+) — no cold start on first request.
- **Worker as ACA App, always-on** — `Sync now` picks up jobs within 60s (matches the docker-compose worker behaviour).
- **App Service health probe** on `/api/health` — drops sick replicas before users hit them.
- **Postgres autogrow on, HA off** — no failover blip during a sync.
- **Materialised matrix view refreshed at end of every crawl** — matrix renders from indexed pre-computed rows.

xs has caveats under concurrent load (3+ analysts on the matrix); it's labelled "non-production." Default `s` is where snappy starts being free of caveats.

## BYO Log Analytics

If your CCoE owns a central Log Analytics workspace and you want logs forwarded there instead of creating a new one, fill in **one** of these two parameter pairs:

**Option 1 — workspace ID (preferred, 1 field):**
```
existingLogAnalyticsWorkspaceId: /subscriptions/<sub>/resourceGroups/<rg>/providers/Microsoft.OperationalInsights/workspaces/<name>
```
The template uses an `existing` resource lookup to derive the workspace customer ID + shared key. **The deployer needs `Log Analytics Reader` on the workspace.**

**Option 2 — customer ID + key (fallback when you can't read the workspace, 2 fields):**
```
existingLogAnalyticsCustomerId: <GUID>     (shown in the LA "Overview" blade as "Workspace ID")
existingLogAnalyticsSharedKey:  <primary or secondary key>
```
Use this when the deployer can't be granted Reader. The template plumbs the values through directly; no read access needed.

**Leave all three empty** → template creates a fresh workspace in your resource group (~€3-5/mo).

The deployment's outputs include `logAnalyticsCreated: true|false` so you can tell which path was taken.

## How it deploys (timing)

1. **Storage, Log Analytics (or lookup), Managed Identities, Key Vault** — all parallel, < 1 min.
2. **Bootstrap deployment script** — runs as the deployScript managed identity. Generates the master key + a random Postgres admin password into KV when they do not exist yet (existing values are kept). ~30 s.
3. **Postgres Flexible Server** — slowest single step, ~3-4 min.
4. **App Service Plan + App Service** — App Service starts the container image (first pull from ghcr.io, ~1-2 min).
5. **Container Apps Environment + Worker App** — ~2 min.

**Total: ~5-7 minutes** wall clock. Output: the public URL of your Identity Atlas.

## First-run post-deploy steps

1. **Open the App URL.** First paint takes ~20-30s while the App Service container warms up (subsequent loads are sub-second because Always On is enabled). Sign-in is required from the first deploy (`AUTH_ENABLED=true`), so until an Entra app is linked you see an **"Entra ID setup required"** page, not the app.
2. **Set up Entra ID sign-in**: register the Entra app (SPA redirect URI = the App URL), create the `Admin` app role and assign it to yourself, and fill in `AUTH_TENANT_ID` / `AUTH_CLIENT_ID` on the Web App. Follow Steps 2 and 3 of the [portal walkthrough](./azure-deployment-walkthrough.md).
3. **Sign in, then Admin → Crawlers** → "Load demo data" to explore, or "Add Crawler" to connect Microsoft Graph.

## Operational notes

### Startup & migrations

The web container **binds its port before running DB migrations** — migrations
run in the background right after the server starts listening. This matters on
App Service: the platform kills a container that doesn't answer on its port
within the cold-start probe window (`WEBSITES_CONTAINER_START_TIME_LIMIT`, 230s
by default), so a migration slower than that used to leave the port closed and
crash-loop the container into an "Application Error" page.

- The app comes up immediately and `/api/health` returns `200` (with a
  `schemaReady` field) while a migration is still running.
- Crawler job-claim and ingest endpoints return `503 Retry-After: 30` until the
  schema is ready, so no crawler runs against a half-migrated database. The
  worker just retries.
- If a migration fails, the container no longer crash-loops — it stays up, logs
  the error, and retries with backoff, self-healing once the cause clears.
- The template also sets `WEBSITES_CONTAINER_START_TIME_LIMIT=1800` (the 30-min
  platform max) as an extra backstop for very large one-time schema upgrades.

**Track `:latest`, not `:edge`, in production.** `:latest` is the stable
customer release; `:edge` is the latest merged commit on `main` and may carry
unvetted migrations that reach your production the moment they merge. Pin the
channel by redeploying with `imageChannel=stable` (the default) — pass
`imageChannel=edge` instead to opt into the latest `main` build.

### Updating the container images

```powershell
# Restart the App Service — re-pulls the :latest tag from ghcr.io
az webapp restart --name <namePrefix>-web --resource-group <rg>

# Restart the worker — same
az containerapp revision restart --name <namePrefix>-worker --resource-group <rg> --revision <latestRevisionName>
```

A restart only re-pulls the floating tag. To make the version part of the
deployment itself, pin it.

### Pinning an exact release

Set `imageTag` to the release you want (`./deploy.ps1 -ImageTag 6.0.2.0`, or the
`imageTag` parameter in your parameters file). Every release is published under
its own version for all three images: `X.Y.Z.0` for a release, `X.Y.Z-beta.N`
(or `-rc.N` / `-alpha.N`) for a pre-release. When `imageTag` is set it overrides
`imageChannel`. When it is empty, the deployment follows the channel as before.

**Every release also ships its template, already pinned.** The GitHub release
has `IdentityAtlas-azure-<version>.zip` attached: the `azure/` folder as it is
at that release, with `imageTag` defaulting to that release's images. A
template taken from that package deploys exactly the images it was released
with, without anyone filling in a version, so template and images cannot drift
apart. It is the copy to keep in your own repository when you manage the
deployment as code: an upgrade then brings the template changes and the new
images in together. (The Deploy to Azure button keeps reading `main`'s
template, which is not pinned and follows `imageChannel`.) For the full setup,
an update workflow that proposes each new release as a pull request plus a
deploy pipeline, see [Managing the Azure deployment as code](azure-gitops.md).

With the version pinned:

- **Every deployment is reproducible.** The same template and parameters run the
  same release, whenever you deploy them.
- **An upgrade is a change to one value.** A new version changes the image
  reference, so redeploying creates a new revision on its own. You don't need to
  restart anything by hand.
- **A rollback is redeploying the previous version.** Images only, though:
  database migrations run forward. If a newer release has already migrated the
  schema, an older release then runs on a newer schema. Take a Postgres restore
  point (Flexible Server point-in-time restore) before an upgrade, and restore it
  if you need to go back across a migration.

#### Upgrading from 6.1 or older: Key Vault permission model

Up to 6.1 the template gave access to Key Vault through vault access policies.
From 6.2 it uses Azure role-based access control (RBAC), because Microsoft is
retiring access policies. The first redeploy with a 6.2 template switches the
existing vault over in place. The stored secrets are kept.

Azure only lets you make that switch when you may write role assignments
**without restrictions**. The account or pipeline identity that runs the
deployment needs one of these on the resource group or the subscription:

- `Owner`
- `User Access Administrator`
- `Role Based Access Control Administrator` **without a condition**

`Contributor` together with a `Role Based Access Control Administrator`
assignment that has a condition (for example "may only assign these roles") is
enough for a new 6.2 deployment and for every later redeploy, but **not** for
this one upgrade. The deployment then fails within a minute on its `key-vault`
step with:

```text
InsufficientPermissions: Caller is not allowed to change permission model.
```

Nothing has changed at that point: the vault still uses access policies and the
running app keeps working. Give the deploying identity one of the roles above
(you can take it away again afterwards) and redeploy.

### Pulling the images from your own registry

To keep your own copy of the images, for example when the deployment may not
reach ghcr.io, or to keep exactly what you ran, mirror them into an Azure
Container Registry with a cache rule, and point the template at that registry:

```bash
# One cache rule per image. The ghcr.io/fortigi images are public, so the rules
# need no credentials.
for img in identity-atlas identity-atlas-worker identity-atlas-report-generator; do
  az acr cache create --registry <acr> --name "$img" \
    --source-repo "ghcr.io/fortigi/$img" --target-repo "fortigi/$img"
done
```

Then deploy with `containerRegistryResourceId` set to the registry's full
resource ID (`./deploy.ps1 -ContainerRegistryResourceId /subscriptions/.../registries/<acr>`).
The template then:

- creates a pull-only managed identity (`<namePrefix>-mi-acrpull`) and grants it
  **AcrPull** on that registry,
- pulls the web, worker and report-generator images from
  `<acr>.azurecr.io/fortigi/...` with that identity.

The images must sit at the same paths (`fortigi/identity-atlas`,
`fortigi/identity-atlas-worker`, `fortigi/identity-atlas-report-generator`),
which the cache rules above give you. Whoever runs the deployment needs the
right to create role assignments on the registry (Owner, User Access
Administrator or Role Based Access Control Administrator). Combine it with
`imageTag` to pin the version you pull through.

### Crawler identity (Entra ID without a client secret)

The deployment creates a third managed identity, `<namePrefix>-mi-crawler`, and
attaches it to the worker and the web app. An Entra ID crawler can sign in to
Microsoft Graph as that identity instead of with an app registration's client
secret — nothing to store, leak or renew.

- It is created with **no permissions**, and it never gets access to Key Vault.
  Until someone grants it Microsoft Graph permissions it can read nothing.
- Granting them needs a directory administrator and is a separate, deliberate
  step: `./Grant-CrawlerIdentityGraphPermissions.ps1 -ResourceGroup <rg>`
  (read-only permissions only). The deployment outputs
  `crawlerIdentityName` and `crawlerIdentityPrincipalId` name the identity.
- The containers are told which identity crawlers use through
  `IDENTITY_ATLAS_CRAWLER_IDENTITY_CLIENT_ID`; a crawler configuration cannot
  choose a different one (the web app's Key Vault identity, for example).
- Anyone who can run code in the worker or web container, or who can attach the
  identity to another resource (Contributor on the resource group), can obtain
  a token for it. Access to the resource group is therefore what protects it.

See [Syncing from Entra ID](../sync/entra-id.md#signing-in-without-a-secret-managed-identity)
for the steps.

### Logs

```bash
# App Service stdout, live
az webapp log tail --name <namePrefix>-web --resource-group <rg>

# Worker container logs, live
az containerapp logs show --name <namePrefix>-worker --resource-group <rg> --follow
```

Or query Log Analytics (whether created here or BYO):
```kql
AppServiceConsoleLogs | where _ResourceId endswith "<namePrefix>-web"
ContainerAppConsoleLogs | where ContainerAppName == "<namePrefix>-worker"
```

Key Vault and PostgreSQL send their logs to the same workspace through
diagnostic settings: Key Vault's audit events (every secret read or write,
including refused attempts) and the PostgreSQL server log (connections, failed
sign-ins, errors), plus the metrics of both.
```kql
AzureDiagnostics | where ResourceProvider == "MICROSOFT.KEYVAULT" and Category == "AuditEvent"
AzureDiagnostics | where ResourceProvider == "MICROSOFT.DBFORPOSTGRESQL" and Category == "PostgreSQLLogs"
```

### Network modes

The `networkMode` parameter picks the network shape.

| | **public** (default) | **private** (new deployments only) | **internal** (new deployments only) |
|---|---|---|---|
| Postgres | Public endpoint. Firewall allows only the web app's possible outbound IP addresses (one rule each). | Public network access disabled; private endpoint. | As private. |
| Key Vault | Public endpoint, default action Allow. Access still requires a Key Vault data-plane role (Azure RBAC) on the vault. | Private endpoint. Default action Deny after the deployment finishes (trusted Azure services bypass). | As private. |
| Storage (Azure Files) | Public endpoint, default action Allow (App Service and a VNet-less Container Apps environment can only mount it that way). | Private endpoint. Default action Deny after the deployment finishes. | As private. |
| Web app | Public. | Public, with regional VNet integration and all outbound traffic routed through the VNet. | **No public endpoint.** Public network access disabled; reached through a private endpoint. Outbound as private. |
| Worker | Container Apps environment without a VNet. | Container Apps environment in a /23 subnet. | As private, and the environment has no public inbound address. |
| Who can open the app | Anyone on the internet (sign-in required), or the IP ranges you allow. | As public. | Only networks connected to the deployment's VNet: your office network and VPN, once you have connected them. |
| Extra cost | — | Private endpoints and DNS zones, roughly €25/mo. | One more private endpoint and DNS zone, roughly €32/mo. |

**Why private and internal are for new deployments only:** the VNet of an existing Container Apps environment cannot be changed, so switching an existing deployment fails at the worker environment step. The Key Vault and Storage lock-down steps run last and only after everything else succeeded, so such a failed attempt does not close access that is still in use, but the deployment does not complete. Create a new resource group for a private or internal deployment. Going from private to internal later is not possible either, for the same reason: the worker environment would have to change.

During a private-mode or internal-mode redeploy, Key Vault and Storage are opened (default action Allow) while the bootstrap script runs and closed again at the end.

### Internal mode: no access from the internet

Choose `networkMode=internal` when Identity Atlas may only be used from your own network: in the office or over VPN. It is the private mode with one difference that matters: the web app has no public endpoint at all. Nothing on the internet can connect to it, signed in or not.

```powershell
az deployment group create -g <new-rg> --template-file azure/main.bicep `
  --parameters networkMode=internal vnetAddressPrefix=10.42.0.0/16
```

In the portal, set **Network Mode** to `internal` on the Deploy to Azure form.

**What the template does in this mode**, on top of the private mode:

- switches off public network access on the web app, which also closes its deployment (SCM / Kudu) site;
- creates a private endpoint for the web app in the `snet-pe` subnet;
- creates the private DNS zone `privatelink.azurewebsites.net` and links it to the VNet, so the worker finds the web app on its private address;
- creates the worker's Container Apps environment without a public inbound address.

**What you do afterwards.** The template creates its own VNet. Until that VNet is connected to your network, nobody can open the app, you included. Two steps, both for your network team:

1. **Connect the VNet to your network.** Peer the VNet (deployment output `vnetName`) with your hub, or connect it another way your landing zone prescribes. Pick `vnetAddressPrefix` so it does not overlap your own ranges; it must be a /16.
2. **Make the app's name resolve to its private address.** On your network, `<prefix>-web.azurewebsites.net` (output `appHostname`) must resolve to the address in output `webPrivateIpAddress`. Either link the `privatelink.azurewebsites.net` zone from the resource group to the network your DNS resolvers use, or add the same record to the zone you already manage centrally.

Then set up sign-in as usual, with the app URL as the redirect URI. Sign-in itself still goes through Microsoft's public sign-in page, from the user's browser; that is Entra ID, not Identity Atlas.

**Check that it is closed.** From a machine outside your network:

```bash
curl -i https://<prefix>-web.azurewebsites.net/api/health
# HTTP/1.1 403 Forbidden  (answered by Azure's front end, not by Identity Atlas)
```

From inside your network the same call returns `200`.

**What this mode does not do:**

- **Outbound traffic is not restricted.** The web app and the worker still reach the internet from the VNet: for the container images (`ghcr.io`, unless you [pull from your own registry](#pulling-the-images-from-your-own-registry)), for Entra ID's signing keys (`login.microsoftonline.com`), and for the sources your crawlers read. To force that traffic through your firewall, add a route table to the `snet-web` and `snet-aca` subnets; allow at least those destinations.
- **It does not use a VNet you already have.** Bringing your own subnets is not supported yet.
- **Key Vault and Storage are opened while a deployment runs**, as in the private mode, because the bootstrap script runs in a Microsoft-hosted container. A subscription policy that denies public network access on those services makes the deployment fail.
- **The report generator is not available.** `deployReportGenerator=true` together with `networkMode=internal` is refused before anything is deployed.
- **You operate it from inside the network.** Log streaming and anything else that uses the web app's SCM site only works from a connected network. Azure portal and CLI operations on the resources themselves are unaffected.
- **The automated release test does not deploy this mode.** See [what the release test does not cover](../contributing/release-process.md).

**Postgres firewall (public mode).** Earlier templates allowed "all Azure services" (`0.0.0.0`), which admits resources from every Azure tenant. Redeploying with the current template narrows the existing rule, keeping its name `AllowAllAzureServicesAndResourcesWithinAzureIps`, to one of the web app's outbound addresses and adds `web-app-outbound-N` rules for the rest. The outbound list changes only when the App Service Plan moves to another pricing tier; a redeploy refreshes the rules. If you need the old behaviour, set `postgresAllowAllAzureServices=true` (not recommended).

**Web app access restrictions.** `webAccessDefaultAction` (default `Allow`) and `webAllowedIpCidrs` control who can reach the web app. With `Deny`, only the listed CIDRs can — plus, in private mode, the worker subnet. In public mode the worker calls the web app's public URL from the Container Apps environment's outbound address, so add that address to `webAllowedIpCidrs` before you choose `Deny`. These rules still leave a public endpoint that refuses most callers; the internal mode removes the endpoint, and the two settings have no effect there.

**TLS to Postgres.** The web app sets `PGSSLMODE=require`. With node-postgres this already verifies the server certificate chain and hostname (it is treated as `ssl: true`, unlike libpq's `require`), so no separate `verify-full` setting is needed.

### Postgres admin password

The admin password is random, generated once by the bootstrap script and stored in Key Vault as `postgres-admin-password`; the template passes it to the server with `getSecret()` and the web app references the exact secret version. Nothing about it is derived from resource names.

The `getSecret()` call sits in a wrapper module (`postgres-kv-password.bicep`) that gets the vault name from the key-vault module's output. Do not move it back to a vault named statically in `main.bicep`: ARM then resolves the reference during preflight validation, before the vault exists, and every fresh install fails with `KeyVaultParameterReferenceNotFound` (this happened in v6.0.0). `test/unit/AzureKeyVaultReferences.Tests.ps1` guards it.

**Deployments created before this change** used a password derived from the subscription ID and resource group name, which anyone who learns both can compute. Redeploying keeps that password (nothing rotates silently). Rotate it once, deliberately:

```powershell
az deployment group create -g <rg> --template-file azure/main.bicep --parameters rotatePostgresPassword=true
```

The bootstrap script writes a new random password to Key Vault, the Postgres server is updated, and the web app restarts onto the new secret version in the same deployment (expect a short interruption). Redeploy later without the parameter (it defaults to `false`); passing it again rotates again. In the portal, set **Rotate Postgres Password** to `true` on the Deploy to Azure form.

**Entra ID authentication for Postgres** (a managed-identity token instead of a password) is not enabled yet. It needs an Entra administrator on the server, a database role for the web app's managed identity, and token acquisition in the API; the schema is currently owned by the password-based admin role. Tracked as a follow-up.

### Postgres access

In public mode Postgres accepts only the web app's outbound addresses. To run psql from a workstation:
1. Add a temporary firewall rule for your IP: `az postgres flexible-server firewall-rule create --resource-group <rg> --name <pgname> --rule-name temp-yourip --start-ip-address <ip> --end-ip-address <ip>`.
2. Fetch the admin password from Key Vault: `az keyvault secret show --vault-name <kv> --name postgres-admin-password --query value -o tsv`.
3. `psql "postgres://identityatlas:<pw>@<pgFqdn>:5432/identity_atlas?sslmode=require"`.
4. Delete the firewall rule when done.

### Backups

The template turns on Azure's automatic backups with point-in-time restore, and keeps them for 7 days (the minimum; Azure allows up to 35). Geo-redundant backup is off, so the backups stay in the region; that can only be switched on when a server is created. High availability is off, and there are no resource locks: deleting the server or the resource group deletes its backups too. Key Vault, which holds the master key, has soft delete for 7 days with purge protection on.

If that is not enough for you, raise the retention, add a `CanNotDelete` lock, use Azure Backup's vaulted backup for long-term copies, or take your own periodic `pg_dump`. How to do each, how to restore, and how to move to a new deployment are in [Back up, restore and upgrade → Azure](../admin/backup-restore-upgrade.md#azure).

### Tearing down

```bash
az group delete --name <rg> --yes
```

Key Vault has soft delete + purge protection (7-day retention). To redeploy with the same KV name within those 7 days, either wait or deploy into a different resource group — the name prefix is derived from the resource group ID, so it can no longer be chosen directly.

## Decisions taken (and why)

| Decision | Choice | Why |
|---|---|---|
| **Architecture** | App Service + Postgres Flex + ACA worker | Matches the customer's CCoE pattern — no networking provisioning. |
| **Postgres endpoint** | Public + firewall limited to the web app's outbound IPs (default), or private endpoint (`networkMode=private`) | "Allow Azure services" admitted every Azure tenant. The App Service publishes every outbound address it can use, so the rules are exact without a VNet. |
| **Key Vault endpoint** | Public, Azure RBAC (default); private endpoint + Deny (`networkMode=private`) | The bootstrap script and App Service Key Vault references need network access; without a VNet that means the public endpoint. Access is gated by Azure RBAC roles on the vault either way (the web app identity has Key Vault Secrets User, the bootstrap identity Key Vault Secrets Officer). Vault access policies are not used: Microsoft is retiring them. |
| **App Service image source** | Direct pull from public `ghcr.io` (default); the customer's own ACR with `containerRegistryResourceId` | No ACR needed by default (~€5/mo saved + simpler deploy). A tenant that wants its own copy of the images points the template at its ACR (typically a pull-through cache of ghcr.io), pulled with a dedicated AcrPull-only identity. |
| **Report generator API key** | Random, generated once by the deployment script, kept in KV | It used to be a `newGuid()` template default, so every redeploy issued a new key and restarted both containers even when nothing else changed. |
| **Worker model** | ACA App (always-on), not ACA Job | "Sync now" should respond in <2 s. Job would have a 60-300 s schedule lag. |
| **Master key + DB password** | Random, generated by deployment script, stored in KV, exposed to the app via KV references | Zero secrets in the template, the deployment history, or ARM, and nothing derivable from resource names. App reads them via managed identity at startup. |
| **Auth** | `AUTH_ENABLED=true` from the first deploy, with empty tenant and client IDs | The deployment is internet-exposed, so it must not be usable without sign-in. Until the IDs are filled in (Web App environment variables, or the `entraTenantId` / `entraClientId` parameters) the app shows a setup page instead of data. |
| **HA** | Off | Single-replica everywhere. Keeps cost predictable. |
| **Application Insights** | Skipped | Log Analytics covers stdout + system metrics. AI is for distributed tracing, not needed at this scale. |
| **VNet integration** | Opt-in `networkMode=private` or `internal` for new deployments | Keeps the default shape free of networking prerequisites while offering private endpoints when required. The template creates its own VNet; bringing a CCoE-provided subnet is not supported yet. |
| **Web app without a public endpoint** | Its own mode (`internal`), not a switch on private | It changes who can reach the app and needs work on the customer's network before anyone can sign in, so it must be a deliberate choice. A private deployment keeps working exactly as before. |

## Limitations

- **No HA / zone-redundancy.** Single AZ, single replica. Adding zone redundancy is two Bicep params away — future iteration.
- **No custom domain on App Service.** Free `*.azurewebsites.net` cert covers v1. Custom domain + customer TLS cert is a 2-step manual setup post-deploy.
- **No Entra App Registration auto-creation.** The registration, its `Admin` app role and the role assignment are done by hand before the first sign-in — see the [portal walkthrough](./azure-deployment-walkthrough.md).
- **No platform-level App Service authentication (Easy Auth).** Entra sign-in is enforced inside the application, not by the App Service `authSettingsV2` config. Microsoft Defender for Cloud therefore flags the web app with *"App Service apps should have authentication enabled"* on every deployment — expected, and cleared with a Defender exemption. See [azure-deployment-walkthrough.md](./azure-deployment-walkthrough.md#microsoft-defender-for-cloud-app-service-apps-should-have-authentication-enabled).
- **Public Key Vault / Storage endpoints in the default mode.** Use `networkMode=private` on a new deployment for private endpoints. An existing public deployment cannot be switched in place.
- **A public web app in the default and private modes.** Use `networkMode=internal` on a new deployment for a web app that is only reachable from your own network. See [Internal mode](#internal-mode-no-access-from-the-internet) for what it leaves open.
- **Postgres uses password authentication.** Entra ID authentication with the web app's managed identity is a follow-up.

## File index

| File | Purpose |
|---|---|
| [`azure/main.bicep`](https://github.com/Fortigi/IdentityAtlas/blob/main/azure/main.bicep) | Top-level orchestrator |
| [`azure/main.json`](https://github.com/Fortigi/IdentityAtlas/blob/main/azure/main.json) | Compiled ARM (used by the Deploy to Azure button) |
| [`azure/main.parameters.example.json`](https://github.com/Fortigi/IdentityAtlas/blob/main/azure/main.parameters.example.json) | Example parameter file |
| [`azure/deploy.ps1`](https://github.com/Fortigi/IdentityAtlas/blob/main/azure/deploy.ps1) | CLI deploy + post-deploy summary |
| `azure/modules/log-analytics.bicep` | New workspace OR BYO lookup OR pass-through |
| `azure/modules/storage.bicep` | Storage Account + Azure Files share |
| `azure/modules/identities.bicep` | 3 user-assigned managed identities (web, deployment script, crawler) |
| `azure/Grant-CrawlerIdentityGraphPermissions.ps1` | Grants the crawler identity its read-only Microsoft Graph permissions |
| `azure/modules/key-vault.bicep` | Key Vault (Azure RBAC) + its role assignments + network ACL |
| `azure/modules/resource-diagnostics.bicep` | Diagnostic settings: Key Vault audit events and PostgreSQL server logs (plus metrics) to Log Analytics |
| `azure/modules/network.bicep` | Private and internal modes: VNet, subnets, private DNS zones |
| `azure/modules/private-endpoints.bicep` | Private and internal modes: private endpoints for Key Vault, Storage, Postgres |
| `azure/modules/web-private-endpoint.bicep` | Internal mode: private endpoint for the web app |
| `azure/modules/postgres-firewall.bicep` | Public mode: Postgres firewall rules for the web app's outbound IPs |
| `azure/modules/bootstrap.bicep` | One-shot deployment script for secrets |
| `azure/modules/postgres.bicep` | Postgres Flex |
| `azure/modules/postgres-kv-password.bicep` | Wrapper that reads the Postgres password from Key Vault (`getSecret()`) at deploy time, not at preflight |
| `azure/modules/app-service.bicep` | App Service Plan + App Service for Containers |
| `azure/modules/aca-env.bicep` | Container Apps Environment (Consumption) |
| `azure/modules/aca-app-worker.bicep` | Worker Container App (always-on) |
