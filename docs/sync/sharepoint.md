# SharePoint Online

!!! warning "Experimental"
    This crawler is [experimental](../reference/experimental-features.md): built and tested, but
    it has had little real-world use so far. It appears in **Admin → Crawlers → Add Crawler** only
    while **Admin → Experimental → Experimental crawlers** is switched on.

The SharePoint Online crawler reads who has access to what in SharePoint: every site collection
(Teams sites included), its subsites, the lists and document libraries that have their own
permissions, SharePoint groups and site collection administrators.

Users and groups are not copied: they are Entra ID's. The crawler links each permission to the
Entra ID user or group it names, so run the [Entra ID crawler](entra-id.md) for the same tenant
too. A grant to an Entra group or a SharePoint group reaches each of its members as **Indirect**
access, and a permission on a site reaches its subsites and lists until one of them breaks
inheritance.

## What you need

An app registration in the tenant, with:

| Permission | API | Why |
|---|---|---|
| `Sites.FullControl.All` (application) | SharePoint | Reading role assignments needs it. The crawler only reads. |
| `Sites.Read.All` (application) | Microsoft Graph | Listing the site collections when the SharePoint admin site does not (see below) |
| `User.Read.All` (application) | Microsoft Graph | Turning a user's sign-in name into their Entra ID object |

Grant admin consent for all three. The app needs a **certificate**: SharePoint Online refuses
app-only tokens obtained with a client secret. Upload the certificate's public key to the app
registration and keep the certificate with its private key for the crawler.

## Configure the crawler

**Admin → Crawlers → Add Crawler → SharePoint Online.**

1. **App registration**: tenant ID, the SharePoint tenant name (`contoso`, `contoso.sharepoint.com`
   or its URL), the client ID, and the certificate with its private key. Paste PEM text holding
   both the `CERTIFICATE` and the `PRIVATE KEY` block, or a base64-encoded PFX with its password.
   The certificate and password are stored in the vault, never in the configuration.
2. **Sites & Options**: the wizard signs in with the certificate and lists the site collections
   with their subsites. Mark sites **Include** or **Exclude** (see *Choosing sites* below); with
   nothing included, every site collection is read. When the list cannot be loaded (no network to
   SharePoint, a missing permission) the reason is shown and you can type the URLs instead, one per
   line. OneDrive sites are never read. Subsites, lists and the *Limited Access* level can be
   switched off.
3. **Schedule**: a daily run is plenty; every run is a full sync.

## Choosing sites

Include and exclude work on site collections and on subsites alike, and a site always covers the
subsites below it.

| You mark | The crawler reads |
|---|---|
| Nothing | Every site collection, with all its subsites |
| *Include* a site collection | That collection with all its subsites |
| *Exclude* a subsite | Everything else; that subsite and the subsites below it are left out |
| *Include* only a subsite | That subsite with the subsites below it. Of its site collection it reads only the sites on the way to it: their own permissions (which the subsite inherits), the SharePoint groups and the site collection administrators. Not their lists, not the other subsites |

An exclude wins over an include. The marks are saved as the configuration's `siteUrls`
(include) and `excludeUrls` (exclude); the same URLs can be typed by hand.

The site collections are listed by the SharePoint admin site, which sees a new site at once. If
it refuses the app, the crawler and the wizard ask Microsoft Graph instead and say so; Graph's list
can miss sites created in the last hours.

Listing subsites in the wizard stops after five levels and after about 25 seconds; a subsite it
did not show can still be typed by hand.

The wizard lists sites with the same app and certificate as the crawler. A PFX must be protected
with AES or 3DES (what Windows, .NET and OpenSSL write today); for an old RC2-protected PFX, paste
the certificate as PEM instead.

## What you see

| In SharePoint | In Identity Atlas |
|---|---|
| Site collection | Resource `SharePointSite` |
| Subsite | Resource `SharePointWeb`, inside its parent site |
| List or library | Resource `SharePointList`, inside its site |
| A permission level at a site, subsite or list (*Full Control @ Payroll*) | Resource `SharePointRoleAssignment`, held **Direct** by whoever it was given to |
| Site collection administrator | The level *Site Collection Administrator* at the site collection |
| SharePoint group | Resource `SharePointGroup`; its members hold it **Direct** |
| *Everyone*, *Everyone except external users* | One group-shaped resource each, so a grant to them reads as exactly that |

A permission level is written only where a site, subsite or list has its own permissions. What a
subsite or list inherits is worked out when you look at it, by the effective-access engine; where
inheritance is broken, nothing from above reaches it.

A user SharePoint still names but Entra ID no longer has (a deleted account) is kept as an
orphaned account with the access it still holds.

## Limits

- Folders and items with their own permissions are not read yet; libraries and lists are.
- Sharing links are not read.
- A grant to the owners of a Microsoft 365 group is recorded against the group, flagged
  `viaGroupOwnersClaim`.
- *Everyone except external users* is not expanded to every account in the tenant.
