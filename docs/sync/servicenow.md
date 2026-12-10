# Syncing from ServiceNow

!!! warning "Experimental"
    This crawler is [experimental](../reference/experimental-features.md): built and tested, but
    it has had little real-world use so far. It appears in **Admin → Crawlers → Add Crawler** only
    while **Admin → Experimental → Experimental crawlers** is switched on.

Identity Atlas can read a **ServiceNow instance**: user accounts, groups and
roles, who holds which role, and the business applications in the CMDB.
Accounts and groups that Entra ID provisioned into
ServiceNow are linked to their Entra account or group. It needs one read account.
Nothing is written to the instance.

---

## What Gets Imported

| ServiceNow | Identity Atlas |
|---|---|
| User (`sys_user`) | **Principals** (`principalType = User`) |
| Group (`sys_user_group`) | **Resources** (`resourceType = Group`) |
| Role (`sys_user_role`) | **Resources** (`resourceType = ServiceNowRole`) |
| Group membership (`sys_user_grmember`) | **ResourceAssignments** (`assignmentType = Direct`) |
| Role granted to the user | **ResourceAssignments** on the role (`assignmentType = Direct`) |
| Role the user gets through a group or another role | **ResourceAssignments** on the role (`assignmentType = Indirect`) |
| Role granted to a group (`sys_group_has_role`) | **ResourceRelationships** group → role (`GrantsAccessTo`) |
| Role that contains another role (`sys_user_role_contains`) | **ResourceRelationships** role → role (`GrantsAccessTo`) |
| Parent group | **ResourceRelationships** parent → child group (`Contains`) |
| Group manager | A `GroupOwnership` resource for that group, with the manager as a `Direct` member |
| Account provisioned from Entra ID | A `SyncedFrom` link to its Entra account |
| Group provisioned from Entra ID | A `SyncedFrom` link to its Entra group (its members are managed in Entra ID) |
| Business application (`cmdb_ci_business_app`) | An **application** (a context of the Logical application template) |
| Its business owner (`owned_by`) | The application's **Accountable** |
| Its IT application owner, application manager and support manager | **Responsible** on the application |
| Its tags (`label_entry`) | The application's `tags` attribute |

### Users

Every ServiceNow account is a `User`. ServiceNow has no separate class for
integration accounts. Those are marked in the account's extra attributes
instead: `webServiceAccessOnly` for a web-service-only account, and
`internalIntegrationUser` for an internal integration user. Filter on these to
find the non-human accounts.

### Business applications

Each business application in the CMDB becomes an application in Identity
Atlas, under **Contexts → Applications**. Its business owner is the
Accountable, and its IT application owner, application manager and support
manager are Responsible (once each; not the business owner again). The
CMDB's own facts are kept as attributes: number, business criticality,
emergency tier, data classification, install and operational status,
application type, install type, platform, audience, department, business
unit, vendor, support group, change control, URL, number of users, go-live
date, yearly cost, contract end, version currency, review (attestation)
status, date and reviewer, and the first 4,000 characters of the notes. Tags
such as *Mission critical* or *NIS2* are kept as the list `tags`.

Which groups and roles make up an application is not in the CMDB, so the
applications start without members.

When the account cannot read the business applications (the instance has no
Application Portfolio Management tables, or the account lacks read access),
the run says so and leaves the applications of an earlier run as they are.

### Role assignments

ServiceNow records each way a user holds a role. A role granted to the user is
`Direct`. A role that came through a group or through a containing role is
`Indirect`. When a user gets one role in several ways, Identity Atlas keeps one
`Indirect` assignment that lists every group and role it came through. Only
active role rows count.

### Links to Entra ID

When Entra ID provisions accounts and groups into ServiceNow, the ServiceNow
record can carry the Entra object id. Identity Atlas then links the two with a
`SyncedFrom` link: the ServiceNow account or group is a copy of the Entra one.
The Relationships tab draws the pair as one, with the Entra side as its source.

For this to work:

1. ServiceNow must store the Entra object id on the user and on the group. Add
   the field with the same name to both tables (for example
   `u_entra_object_id` on `sys_user` and `sys_user_group`) and map
   `objectId` to it in the user and the group attribute mapping of the Entra
   provisioning to ServiceNow.
2. Enter that field as the **anchor field** and the Entra **tenant id** in the
   crawler's *Entra link* step.
3. Run the Entra ID crawler for that tenant first.

Only accounts and groups whose Entra side Identity Atlas has already loaded are
linked; groups only when groups are read.
The run's log says how many it could not link. Leave the anchor field blank to
link nothing.

---

## Prerequisites

- An instance the Identity Atlas worker can reach over https.
- A read account. The roles `snc_read_only` and `itil` let it read the user,
  group and role tables. Reading `sys_user_has_role` (who holds which role) may
  need `user_admin`.
- ServiceNow hides a few role records from an account without `admin` (the
  `admin` role itself among them). Who holds those roles is still read: the
  crawler keeps such a role by name only, marked `detailsHidden`, and writes
  its grants as usual.
- For **basic auth**: since the Brazil release ServiceNow only accepts basic
  auth for an account with the role `snc_basic_auth_api_access`, or for a
  web-service-only account.
- For **OAuth2 client credentials**: an OAuth application registered on the
  instance with the client credentials grant, running as the read account.
  The token is requested from `<instance>/oauth_token.do`.

---

## Running a Sync

1. Go to **Admin → Crawlers**.
2. Click **Add Crawler** and choose **ServiceNow**.
3. Fill in the four steps: connection, Entra link, what to read, schedule.
4. Click **Add Crawler**, then **Run now**.

## Configuration

| Field | Required | Description |
|---|---|---|
| `baseUrl` | Yes | The instance URL, e.g. `https://dev12345.service-now.com`. In the wizard you can type just the instance name (`dev12345`) |
| `authMethod` | Yes (default `BasicAuth`) | `BasicAuth` or `OAuth2CC` |
| `username` / `password` | For `BasicAuth` | The read account |
| `clientId` / `clientSecret` | For `OAuth2CC` | The OAuth application |
| `entraAnchorField` | No (default `u_entra_object_id`) | User and group field that holds the Entra object id. Blank links nothing |
| `entraTenantId` | For links | The Entra tenant the anchor field points at |
| `systemName` | No | How this instance is labelled. Defaults to the crawler's name |
| `pageSize` | No (default 1000) | Records per Table API page, 100 to 10000 |
| `allowPrivateNetwork` | No (default `false`) | Allow an instance on a private network address |
| `allowInsecureHttp` | No (default `false`) | Allow plain `http`. For a lab only |
| `selectedObjects` | No | `{ users, groups, roles, groupMembers, roleAssignments, groupOwners, entraLinks, businessApps }`, all `true` by default |

The password and client secret are stored in the secrets vault, never in the
crawler's settings.

## Refreshes

Every run is a full read of the instance. A delta schedule runs a full read
too. What has disappeared from the instance since the previous run is removed
as described in [What a refresh removes](overview.md#what-a-refresh-removes).
