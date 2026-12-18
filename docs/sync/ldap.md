# Syncing from Active Directory (LDAP)

!!! warning "Experimental"
    This crawler is [experimental](../reference/experimental-features.md): built and tested, but
    it has had little real-world use so far. It appears in **Admin → Crawlers → Add Crawler** only
    while **Admin → Experimental → Experimental crawlers** is switched on.

Identity Atlas can read an **on-premises Active Directory** over LDAPS: user
accounts, computers, managed service accounts and groups, with their memberships,
nesting, group owners and managers. It needs one read-only account. Nothing is
written to the directory.

---

## What Gets Imported

| Active Directory | Identity Atlas |
|---|---|
| User account | **Principals** (`principalType = User`) |
| Computer account | **Principals** (`principalType = MachineAccount`) |
| (Group) managed service account | **Principals** (`principalType = ManagedIdentity`) |
| Group (security or distribution, any scope) | **Resources** (`resourceType = Group`) |
| Membership, including the primary group | **ResourceAssignments** (`assignmentType = Direct`) |
| Group inside a group | **ResourceRelationships** (`Contains`) **and** an `Indirect` assignment per account on the outer group |
| *Managed by* on a group | A `GroupOwnership` resource for that group, with the owner as a `Direct` member |
| *Manager* on a user | The account's manager |

### Account details

| Active Directory attribute | Identity Atlas field |
|---|---|
| `objectGUID` | id |
| `displayName` (else `cn`, else `sAMAccountName`) | display name |
| `userAccountControl` (disabled flag) | enabled |
| `mail` (else `userPrincipalName`) | email |
| `givenName`, `sn` | given name, surname |
| `department`, `title`, `company` | department, job title, company |
| `employeeID` | employee id |
| `whenCreated` | created |

Stored with the account as extra attributes: distinguished name,
`sAMAccountName`, `userPrincipalName`, SID, source anchor, `employeeType`,
description, account expiry, password last set, last logon, the security-relevant
`userAccountControl` flags (password never expires, password not required,
Kerberos pre-authentication not required, trusted for delegation, smart card
required), `adminCount`, service principal names, and for computers the DNS
host name and operating system.

Groups keep their scope (domain local, global, universal), whether they are
security groups, their distinguished name, `sAMAccountName`, SID and *managed by*.

### Accounts that are also in Entra ID

## Accounts synced to Entra ID

Entra Connect or Cloud Sync can copy an AD account into Entra ID. After both crawlers have run, Identity Atlas compares the AD source anchor with `onPremisesImmutableId` first, then the SID with `onPremisesSecurityIdentifier`. Only an exact match establishes a **SyncedFrom** link from the copy to the source. A shared email address or display name alone cannot establish that link.

Both records keep their own access. For example, the AD account can belong to a file-share group while the Entra copy holds a cloud role. The [access graph](../ui/detail-pages.md#trace-a-grant-in-the-access-graph) shows them together. A person's separate administrator and everyday accounts can belong to the same identity without being synced copies.

---

## Prerequisites

- A domain controller reachable from the Identity Atlas worker on port 636
  (LDAPS) or 389 (StartTLS).
- A domain account to bind with. An ordinary domain user can read everything
  this crawler reads. It needs no administrative rights.
- For LDAPS: the root certificate of the CA that issued the domain controller's
  certificate, in PEM format, unless that CA is already trusted by the worker.

---

## Running a Sync

1. Go to **Admin → Crawlers**.
2. Click **Add Crawler** and choose **Active Directory (LDAP)**.
3. Fill in the four steps: connection, bind account, objects, schedule.
4. Click **Add Crawler**, then **Run now**.

## Configuration

| Field | Required | Description |
|---|---|---|
| `host` | Yes | Domain controller host name or IP address |
| `port` | No | Defaults to 636 for LDAPS, 389 otherwise |
| `security` | No (default `ldaps`) | `ldaps`, `starttls` or `none`. `none` sends the password unencrypted; use it only in a lab |
| `caCertificate` | No | PEM of the root CA to trust for the domain controller's certificate |
| `skipCertificateValidation` | No (default `false`) | Accept any certificate. For a lab only |
| `baseDn` | Yes | Where to search, e.g. `DC=corp,DC=example,DC=com` |
| `username` / `password` | Yes | The bind account, as `user@domain` or `DOMAIN\user` |
| `systemName` | No | How this source is labelled. Defaults to *Active Directory (&lt;base DN&gt;)* |
| `pageSize` | No (default 500) | LDAP paging size |
| `timeoutSeconds` | No (default 120) | Per-request timeout |
| `selectedObjects` | No | `{ users, computers, groups, groupMembers, groupOwners }`, all `true` by default |

The password is stored in the secrets vault, never in the crawler's settings.

## Refreshes

Every run is a full read of the directory. A delta schedule runs a full read
too. What has disappeared from the directory since the previous run is removed
as described in [What a refresh removes](overview.md#what-a-refresh-removes).
