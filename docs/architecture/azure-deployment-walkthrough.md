# Azure deployment — portal walkthrough

Portal-only, point-and-click walkthrough for deploying Identity Atlas to a fresh Azure subscription. No Azure CLI required.

For the architecture rationale, sizing, and ops notes see [azure-deployment.md](./azure-deployment.md).

---

## What you'll get

- An App Service for Linux Containers running the Identity Atlas web image
- A Postgres Flexible Server (random admin password kept in Key Vault; firewall limited to the web app's outbound IP addresses, or reachable only through a private endpoint with `networkMode=private`)
- Optionally, a web app that cannot be reached from the internet at all, only from your own network: `networkMode=internal`, see [Internal mode](./azure-deployment.md#internal-mode-no-access-from-the-internet)
- A Container App worker that polls Microsoft Graph on a schedule
- Key Vault, Storage Account (for `/data/uploads`), Log Analytics
- Entra ID single sign-on enforced on every API endpoint — **no anonymous access**

Total time: **~15 minutes**.

## The three steps

| | What | Where | Time |
|---|---|---|---|
| **Step 1** | Deploy the app stack | Bicep template `main.json` | ~6 min |
| **Step 2** | Register the Entra App (the deployed app's own UI walks you through it) | Azure portal — Entra ID | ~5 min |
| **Step 3** | Fill in tenant + client IDs as env vars on the Web App | Azure portal — Environment variables | ~1 min |

**Auth is on from the first deploy.** The Bicep ships `AUTH_ENABLED=true` with empty `AUTH_TENANT_ID` / `AUTH_CLIENT_ID`. After Step 1, opening the app's URL shows a **"Set up Entra ID"** page with the exact steps (Steps 2 and 3 of this walkthrough) — there's no usable open-mode state where someone could accidentally use the deployment without auth.

---

## Prerequisites

**Permissions you need in the target tenant + subscription:**

| Scope | Role |
|-------|------|
| Subscription | `Owner` (or `Contributor` + `Role Based Access Control Administrator`/`User Access Administrator`: the template creates the Key Vault role assignments). To upgrade a deployment made with 6.1 or older, `Role Based Access Control Administrator` must be without a condition: see [Upgrading from 6.1 or older](azure-deployment.md#upgrading-from-61-or-older-key-vault-permission-model) |
| Entra directory | `Application Administrator` (or `Cloud Application Administrator` + `Application Developer`) |

Both roles are granted by your tenant admin under **Entra ID → Roles and administrators**.

**Resource providers** (one-time per subscription): if the subscription has never used Azure Container Instances, the bootstrap deployment-script in Step 1 hangs for 20 minutes trying to register the provider itself and then fails. Register them up-front:

1. Top search → **Subscriptions** → click your target subscription
2. Left nav → **Resource providers**
3. For each of these, type into the filter, click the row, click **Register** at the top:
   - **`Microsoft.ContainerInstance`** — most important
   - `Microsoft.App`
   - `Microsoft.DBforPostgreSQL`
   - `Microsoft.Web`
   - `Microsoft.KeyVault`
   - `Microsoft.OperationalInsights`
   - `Microsoft.ManagedIdentity`

Each one takes ~30 seconds. You can register them all in parallel.

---

## Step 1 — Deploy the app stack (~6 min)

<a href="https://portal.azure.com/#create/Microsoft.Template/uri/https%3A%2F%2Fraw.githubusercontent.com%2FFortigi%2FIdentityAtlas%2Fmain%2Fazure%2Fmain.json" target="_blank" rel="noopener noreferrer"><img src="https://aka.ms/deploytoazurebutton" alt="Deploy to Azure"></a>

Click the button (opens in a new tab). Fill in:

| Field | Value |
|---|---|
| Subscription | Target subscription |
| Resource group | Create new — name it whatever you want (e.g. `idatlas-rg`) |
| Region | **Sweden Central** has been the most reliable in EU; West/North Europe sometimes have capacity issues |
| Size profile | `s` (~€79/mo) for normal use, `xs` (~€45/mo) for cheapest demo |
| Image channel | `stable` |
| Existing log analytics workspace id | Leave blank to create a fresh workspace, or paste the FULL ARM resource ID of an existing one |

Click **Review + create** → **Create**.

**What happens:** the bootstrap deployment-script first validates the LAW workspace ID format (and fails fast in <30s if it's wrong — pasting a resource group ID instead of a workspace ID is a known trap, the error tells you so directly). Then everything provisions in parallel: storage, identities, KV, Postgres, App Service, Container Apps, worker.

When the deployment finishes, click the deployment → **Outputs**. Copy:
- `appUrl` — e.g. `https://idatlas-abc1234-web.azurewebsites.net` — this is the URL you'll use as the redirect URI in Step 2.

Open the URL — you'll see the **"Entra ID setup required"** page. That's the expected state after Step 1: the app is deployed with auth turned on, but no Entra App is wired up yet. The page contains exactly the instructions you need for Steps 2 and 3 below — you can follow them on screen or use the more detailed version here.

### If Step 1 fails

| Error message | Cause | Fix |
|---|---|---|
| `Action SequencerJob exceeded max allowed time` | `Microsoft.ContainerInstance` provider isn't registered | Do the RP registration in Prerequisites, then redeploy |
| `existingLogAnalyticsWorkspaceId is not a valid Log Analytics workspace resource ID` | You pasted the resource group's ARM ID, not the workspace's | Get the workspace's ID from its Overview → JSON View; or leave the field blank to create a fresh workspace |
| `Site name 'xxx-web' is not available` | Hostname collision (extremely rare with the auto-generated prefix) | Pick a different resource group name — the prefix is derived from the RG ID, so changing the RG changes the prefix |
| `No available instances to satisfy this request` | Regional capacity exhausted | Pick a different region and redeploy to a fresh RG |
| `VaultAlreadyExists` | Key Vault name collision with a soft-deleted vault from a previous attempt in a same-named RG | Use a different resource group name (Key Vault soft-delete reserves names for 7 days) |
| `Requested data Disk size … cannot be less than current size` | Postgres storage was previously larger; you can't shrink Postgres storage | Use a larger `sizeProfile`, OR delete the RG and redeploy from scratch |

---

## Step 2 — Register the Entra App (~5 min, portal)

You need an App Registration in your tenant so users can sign in. One-time setup per deployment.

1. Search **Entra ID** in the Azure portal → open the **Microsoft Entra ID** blade
2. Left nav → **App registrations** → **+ New registration**
3. Fill in:
   - **Name**: `Identity Atlas` (or whatever you prefer)
   - **Supported account types**: **Accounts in this organizational directory only (Single tenant)**
   - **Redirect URI** dropdown: **Single-page application (SPA)** → paste the `appUrl` from Step 1 (e.g. `https://idatlas-abc1234-web.azurewebsites.net`)
4. Click **Register**

On the app's **Overview** page, copy:
- **Application (client) ID**
- **Directory (tenant) ID**

> **Note:** an SPA application uses the PKCE flow — there is no client secret. Tenant ID and client ID are all you need.

### Expose the API scope

The MSAL client requests a scope `api://<client-id>/access`. Tell Entra about it:

5. Left nav → **Expose an API**
6. Click **Add** next to **Application ID URI** at the top → accept the default value (`api://<client-id>`) → **Save**
7. Click **+ Add a scope**:
   - **Scope name**: `access`
   - **Who can consent**: **Admins and users**
   - **Admin consent display name**: `Access Identity Atlas`
   - **Admin consent description**: `Allow the application to access Identity Atlas on behalf of the signed-in user.`
   - **User consent display name**: `Access Identity Atlas`
   - **User consent description**: `Allow the application to access Identity Atlas on your behalf.`
   - **State**: **Enabled**
   - **Add scope**

### Create the Admin role and assign it to yourself

Signing in is not enough to administer Identity Atlas: what you may do comes from the app roles in your token, and nothing creates or assigns those for you. Without a role you can sign in, but you see no data: the app shows a page titled **"You don't have access to Identity Atlas yet"** that names your account and tells you to ask for a role.

8. Left nav → **App roles** → **+ Create app role**:
   - **Display name**: `Admin`
   - **Allowed member types**: **Users/Groups**
   - **Value**: `Admin` (exactly this — it is the role name Identity Atlas maps to all permissions)
   - **Description**: `Identity Atlas administrators`
   - **Apply**
9. Search **Enterprise applications** → open the application with the same name → **Users and groups** → **+ Add user/group** → select yourself, role **Admin** → **Assign**

The other built-in role names are `RoleMiner` and `Servicedesk`; see [Setting up authentication & roles](../admin/authentication.md) (step 4) for what each may do and how to change that.

---

## Step 3 — Fill in the tenant + client IDs (~1 min, portal)

The Bicep deploy in Step 1 already created `AUTH_TENANT_ID` and `AUTH_CLIENT_ID` env vars on the Web App — they're just empty. You fill them in now.

1. Azure portal → **Resource groups** → your RG → click the **App Service** (named `idatlas-<hash>-web`)
2. Left nav → **Settings** → **Environment variables**
3. Find the existing `AUTH_TENANT_ID` row → click it → paste the **Directory (tenant) ID** from Step 2 → **Apply**
4. Same for `AUTH_CLIENT_ID` → paste the **Application (client) ID** from Step 2 → **Apply**
5. Click **Apply** at the bottom of the page to commit both changes → confirm **Apply changes**

The Web App restarts automatically (~30 seconds). Refresh the app URL — you'll be redirected to Entra to sign in.

---

## Validation

1. Open `https://<your-app-url>` (refresh if you already had it open from Step 1)
2. You'll be redirected to Entra → sign in with a tenant user
3. **Consent prompt on first sign-in** → click **Accept**
4. You land on the Identity Atlas dashboard

### Quick smoke test

- No yellow "Authentication is disabled" banner (it only shows if you explicitly set `AUTH_ENABLED=false`)
- **Admin** sub-tabs visible (signed in with the `Admin` role): Crawlers · Plugins · Account Linking · Performance · Authentication · Roles & Permissions · Data · Experimental · Updates · About (Risk Scoring and Risk Scoring LLM appear only once risk scoring is switched on under Experimental)
- **Authentication** shows the current sign-in settings but cannot change them — on Azure you change them in the Web App's environment variables (see [Changing something later](#changing-something-later))

### Common first-sign-in issues

| Symptom | Cause | Fix |
|---|---|---|
| Redirect loop between app and login.microsoftonline.com | SPA redirect URI on the App Reg doesn't exactly match the hostname | Step 2.3 — must be `https://<auto-generated-name>-web.azurewebsites.net` (no trailing slash, https not http) |
| `AADSTS500011: The resource principal named api://<guid> was not found in the tenant` | The `access` scope or Application ID URI is missing | Step 2.5-2.7 — Expose an API → set the Application ID URI, then add the `access` scope |
| After signing in you see **"You don't have access to Identity Atlas yet"** | Your account has no app role, or only a role Identity Atlas does not know | Step 2.8-2.9 — create the `Admin` app role and assign it to yourself, then sign out and in again so the new token carries it |
| You are signed in and see data, but there is no **Admin** tab | Your role includes no admin permission (the built-in `RoleMiner` and `Servicedesk` roles have none) | Step 2.9 — assign yourself the `Admin` role, then sign out and in again |
| `AADSTS65001: The user or administrator has not consented` | Tenant requires admin consent for the scope and you signed in as a non-admin | Have a tenant admin sign in first to grant consent, or use **Grant admin consent** on the **API permissions** page of the App Reg |

---

## Microsoft Defender for Cloud: "App Service apps should have authentication enabled"

If the subscription has Microsoft Defender for Cloud enabled, the `idatlas-<hash>-web` App Service is listed as **unhealthy** under **Recommendations → "App Service apps should have authentication enabled"** — even after Steps 1-3 are complete and Entra sign-in demonstrably works.

**This is expected. It is not a sign that your deployment is unauthenticated.**

### Why it appears

That recommendation audits one specific thing: the App Service **platform** auth feature (App Service Authentication, a.k.a. *Easy Auth* — the `authSettingsV2` resource config). Identity Atlas deliberately never configures it. Steps 1-3 set the `AUTH_ENABLED` / `AUTH_TENANT_ID` / `AUTH_CLIENT_ID` app settings, and sign-in is then enforced **inside the application**: the API validates every Entra access token itself and rejects anything else with a 401.

Defender reads the platform setting, not the application, so it correctly reports "no platform authentication configured" while the app is in fact fully authenticated. The recommendation is accurate about the layer it measures and blind to the layer we use.

### Why it's by design

- **The app registration is deliberately secret-less.** Identity Atlas is registered as a public SPA client (no client secret). Easy Auth's interactive login flow expects a *confidential* client with a secret, which would add a credential to store, rotate, and leak.
- **Platform enforcement would have to be perforated anyway.** Easy Auth sits in front of *every* request, so enabling it in enforcing mode would require auth exclusions for the App Service health probe (`/api/health`), the Container App worker's ingest calls (which authenticate with an `fgc_` crawler API key against the public URL), and the `fgr_` read-token GETs used by Excel / Power Query. Those exclusions would carve unauthenticated tunnels through the write-heavy ingest surface — a worse posture than the one the finding complains about.
- **In-app validation is stricter than the platform check.** The API pins the token audience to `api://<clientId>`, rejects id_tokens, verifies the issuing tenant, and applies the `AUTH_REQUIRED_ROLES` / role-to-permission mapping. Easy Auth does none of that.

### How to confirm auth really is on

Two checks, both from your own machine:

1. Open `https://<your-app-url>` in a **private browser window** — you are redirected to Entra to sign in, and you never see application data before signing in.
2. Call the API without a token — it must be rejected:
   ```bash
   curl -i https://<your-app-url>/api/auth-me
   # HTTP/1.1 401 Unauthorized
   ```
   A `200` here would mean auth is genuinely off — check that `AUTH_ENABLED=true` and that `AUTH_TENANT_ID` / `AUTH_CLIENT_ID` are filled in (Step 3).

### How to clear the marker (Defender exemption)

Once you've confirmed the above, exempt the resource so the recommendation stops flagging it:

1. Azure portal → **Microsoft Defender for Cloud** → **Recommendations**
2. Open **"App Service apps should have authentication enabled"**
3. Select the `idatlas-<hash>-web` App Service in the resource list → **Exempt**
4. Scope: the resource (or the resource group, if you prefer it to survive a redeploy)
5. Category: **Mitigated** — justification e.g. *"Authentication is enforced at the application layer (Entra ID JWT validation in the API); platform Easy Auth is intentionally not configured. See Identity Atlas docs."*

Creating an exemption requires a role that can write policy exemptions at that scope — **Owner**, **Resource Policy Contributor**, or **Security Admin**. The exemption is recorded in Azure Policy, so it stays auditable.

> Adding platform-level (Easy Auth) authentication as defence-in-depth is tracked as possible future Azure hardening, alongside the network/secret and container hardening work. It is not part of the current deployment shape.

---

## Changing something later

| Want to change | Do this |
|---|---|
| Size profile (xs ↔ s ↔ m ↔ l ↔ xl) | Re-run Step 1 with the new profile. ⚠ This resets `AUTH_TENANT_ID` and `AUTH_CLIENT_ID` to empty (Bicep's `appSettings` is a full replace) — you'll see the setup-required page again and have to redo Step 3. The IDs themselves don't change, so it's a 30-second paste. To keep them across redeploys, fill in **Entra Tenant Id** and **Entra Client Id** on the deploy form instead. |
| Image channel (stable ↔ edge) | Re-run Step 1 with the new channel. Same Step-3-rerun caveat. |
| Log Analytics workspace (BYO vs new) | Re-run Step 1 with the changed value. Same Step-3-rerun caveat. |
| Entra tenant or client ID | Web App → Environment variables → edit `AUTH_TENANT_ID` / `AUTH_CLIENT_ID` → Apply. No redeploy needed. |
| Turn auth OFF (debug or demo) | Web App → Environment variables → set `AUTH_ENABLED=false` → Apply. The app comes back up in OPEN mode with the "Authentication is disabled" banner. Set it back to `true` (and ensure the IDs are still there) to re-enable. |

---

## Tearing down

Resource Group → top menu **Delete resource group** → type the name to confirm.

**Caveat**: the Key Vault enters soft-delete with **purge protection** enabled — its name is reserved for 7 days. If you want to redeploy to a same-named RG within that window, the deploy fails at the key-vault step. Wait 7 days or use a different RG name.

---

## Restricting which users can sign in

Any user in the tenant may be able to sign in, but signing in gives nothing by itself. A user without a role sees no data: every screen is replaced by a page that tells them to ask for a role. The one exception is a context owner, and only if you turn on [context-owner access](../admin/authentication.md#relative-permissions-letting-owners-in). You decide who gets in by assigning roles:

1. **App Registration → App roles → Create app role** — besides `Admin` (Step 2), add the roles you need. Use the names Identity Atlas knows: `RoleMiner` and `Servicedesk` are built in, and you can map other names under **Admin → Roles & Permissions**. A role name that is not in that mapping grants nothing.
2. **Enterprise applications → your app → Users and groups** — assign users / groups to those roles

To let someone read without administering anything, assign them `Servicedesk`.

You do not need `AUTH_REQUIRED_ROLES` to keep users without a role out. The setting is still there as an extra gate: set it on the Web App (**Environment variables** → `AUTH_REQUIRED_ROLES` = a comma-separated list such as `Admin,RoleMiner` → **Apply**, the app restarts) and a user who holds none of the listed roles is treated as having no role, whatever their own roles are mapped to under **Admin → Roles & Permissions**. It isn't on the deploy form, and like the IDs in Step 3 a redeploy of Step 1 clears it, so set it again afterwards.
