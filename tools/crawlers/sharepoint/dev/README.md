# SharePoint lab

`lab-plan.json` describes a demo SharePoint estate: 15 site collections with subsites,
lists and libraries, SharePoint groups holding Entra ID groups and users, site
collection administrators, custom permission levels, broken inheritance, and a set of
planted mistakes (each one carries a `finding` that says what is wrong). The users and
groups it names are the demo tenant's own.

The same plan drives three things, so they cannot drift apart:

| Script | What it does | Needs |
|---|---|---|
| `Invoke-SharePointLabSeed.ps1` | Builds the plan in a real tenant. Idempotent: run it again after a failure and it adds only what is missing; it never removes anything. `-DryRun` prints every step offline. | A tenant **with a SharePoint licence**; an app with SharePoint `Sites.FullControl.All` and Graph `Group.Read.All` + `User.Read.All`, certificate login |
| `Invoke-SharePointLabReplay.ps1` | Loads the plan into a stack through the crawler's own phases, without SharePoint, linked to the real Entra ID users and groups. For a demo before the tenant is licensed. | The same app (Graph only), an API key |
| `../Test-SharePointCrawler.ps1` | CI integration test: replays the plan into the live API twice and checks every site, subsite, list, group and grant landed and reconciles. | An API key |

## From an unlicensed tenant to a crawl

1. Give the tenant SharePoint Online (a Microsoft 365 licence or trial with SharePoint).
   Open `https://<tenant>.sharepoint.com` once as an admin so the tenant is provisioned.
2. Seed it:
   ```powershell
   ./Invoke-SharePointLabSeed.ps1 -TenantId <tenant guid> -ClientId <app id> `
       -CertificatePath <lab.pfx> -CertificatePassword (Read-Host -AsSecureString)
   ```
   Warnings list members that could not be added (for example a user who no longer
   exists); everything else is created. Run it again if it was throttled.

   Subsites are left out by default: a tenant created since 2024 has subsite creation
   turned off, and Microsoft steers away from them. To build the plan's subsites too,
   enable subsite creation (SharePoint admin center → classic settings page → Subsite
   creation) and add `-IncludeSubsites`. The replay and the CI integration test still
   cover subsites.
3. In Identity Atlas, Admin → Crawlers → Add Crawler → SharePoint Online, with the same
   app id and certificate. Run it after an Entra ID crawl of the same tenant.
4. If a lab replay system exists, delete it.

The certificate and its password never go in this folder.

## Usage

Permissions say who can; usage says who does. `lab-usage-plan.json` lists personas of the
lab (the site owners and ten ordinary members), what each of them does on which site, and
what Identity Atlas should conclude from it (`expect`): a direct grant in daily use, an Edit
right that is only read with, a board site read by someone outside management, and three
sites and one owner that stay idle on purpose.

`Invoke-SharePointLabUsage.ps1` signs in as each persona and does it, so the tenant's audit
log, sign-in log, usage reports and "modified by" fields carry real names. One run is one
day; the same day always makes the same choices. Run it daily to build a history.
`-DryRun` prints the day without signing in.

Once, as a tenant administrator:

1. License the personas for SharePoint and give them all one password; put it in
   `~/.identityatlas-lab/usage/persona-password.txt`. They must be able to sign in with a
   password alone (no MFA), which is why this is for a lab tenant only.
2. Register a public-client app with the delegated SharePoint permission `AllSites.Write`,
   consent to it for the tenant, and put its application id in
   `~/.identityatlas-lab/usage/app-id.txt`.

Each run writes what it did to `~/.identityatlas-lab/usage/runs/<date>.json`: the ground
truth to hold next to what the crawler collects. The model this usage is meant to feed is
described in `docs/architecture/usage-evidence.md`.
