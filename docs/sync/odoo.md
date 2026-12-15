# Syncing from Odoo HR

Identity Atlas can take its **persons and org structure from Odoo**, the open-source
ERP with an HR module (*Employees*). With this crawler the HR system becomes the
source of who works for the organisation, in which department, under which manager,
instead of deriving people and departments from the accounts in Entra ID or Active
Directory.

The crawler uses Odoo's JSON-2 API, so it needs **Odoo 19 or later**.

---

## What Gets Imported

| Odoo | Identity Atlas |
|---|---|
| Employee (`hr.employee`) | **Identities**: one person each |
| Several employee records of one person (one per company) | **One** Identity; the other employments are kept on it |
| Archived employee | An Identity marked as a **former** employee (optional) |
| Department (`hr.department`) | **Contexts**: a department context (`contextType = Department`, template *Organizational unit*) over persons, nested like in Odoo |
| Department manager | The department context's Accountable (moves when the manager changes in Odoo; an Accountable you set yourself is kept) |
| Employee's department | **ContextMembers**: the person is a member of that department context (active employments only) |
| Employee version (`hr.version`) | **EmploymentPeriods**: the person's employment history, one period per version (optional) |

The HR system holds no accounts, so the crawler writes **no accounts and no
account links**. The accounts in Entra ID, Active Directory and your other systems
are attached to these persons by [Account Linking](../architecture/account-linking.md),
which matches on the **employee number** first. Make sure the employee number in
Odoo is the value your other systems store as `employeeId`.

### Person fields

| Odoo field | Identity Atlas field |
|---|---|
| Employee number: *Badge ID* (`barcode`) by default, configurable | `employeeId`, and the person's key |
| `name` | `displayName` |
| `work_email` | `email` |
| `job_title` (falls back to the job position) | `jobTitle` |
| Department (last level of the path) | `department` |
| Company | `companyName` |
| Manager (`parent_id`) | `managerIdentityId`: the manager as a person |

Kept in `extendedAttributes`: the employment status (`Active` / `Former`), the
employee type, contract start and end, the first contract date, the work location,
the full department path, the Odoo record ids, and for a former employee the
departure date and reason. A person employed by more than one company has their
other employments listed under `otherEmployments`.

### Employment history

Odoo keeps an employee's history as **versions**: each one starts on its effective
date and holds the department, job and contract of that period. With *Employment
history* selected, every version of every person becomes one period in Identity
Atlas:

| Odoo version field | Period field |
|---|---|
| Effective date (`date_version`) | `validFrom` |
| The next version's effective date, or the day after the contract ended or the employee left, whichever is first | `validTo`: the first day the period no longer held. Empty while it still runs |
| Department (last level of the path) | `department`, and a link to the department context when that department is synced |
| `job_title` (falls back to the job position) | `jobTitle` |
| Employee type | `employeeType` |
| Company | `companyName` |
| Version name | `displayName` |

A contract that ends in the future gives a `validTo` in the future: the period is
current until that day. A person with two employee records has the periods of
both, and they may overlap.

**Earlier managers.** Odoo keeps only today's manager on the employee; a version
has none. To read who managed someone in an earlier period, add a field to the
employee version (`hr.version`) that links to an employee, fill it for each
version, and name it under *Manager field on versions* (`x_manager_id` by
default). Without such a field, only the newest period of each employee names a
manager: today's.

The periods are dates the HR system states. They are separate from the change
history Identity Atlas records itself, which starts at the first crawl.

### One person, several employee records

Odoo keeps one employee record per company. Someone with a second, part-time
contract at a sister company has two records. The crawler treats records with the
same **work e-mail** as one person. The record that represents them is the active
one with the longest-running employment; its employee number is the person's key.

---

## Set it up

1. In Odoo, sign in as a user that may read Employees, their versions and
   Departments (an HR officer, or an administrator), open **Preferences → Account Security** and
   create an **API key**.
2. In Identity Atlas open **Admin → Crawlers → Add Crawler → Odoo HR**.
3. **Connection**: the address you open Odoo on (for example
   `https://hr.example.com`). An Odoo server on your own network needs *Allow
   private network*. Name the database only when the server hosts several.
4. **API key**: paste the key. It is stored encrypted.
5. **Objects**: what to sync, which Odoo field holds the employee number, and which
   field on a version holds the manager of that period.
6. **Schedule**: every run is a full run.

### Replacing persons from Entra ID

When the persons came from the Entra ID crawler before (its *identity filter*),
switch that off once the Odoo crawler has run, so there is one source of persons.
Account Linking then attaches every Entra ID and Active Directory account to its
Odoo person by employee number. Admin accounts that carry their owner's employee
number are linked to that same person as admin accounts.

---

## What a run changes

Every run is a full run for this system: a person, department or employment period
that is no longer in Odoo is removed from Identity Atlas, and a person who leaves (archived in Odoo) stays
as a former employee as long as *Former employees* is selected. Nothing from other
systems is touched.

The crawler only reads. It never changes anything in Odoo.

## Reporting lines next to the department tree

Departments and reporting lines do not always match: a head of department can report to someone outside the parent department. To see both, add a **Reporting lines (persons)** tree (plugin `person-manager-hierarchy`) with the Odoo system as its `scopeSystemId`. It makes one unit per manager, with the people who report to them as members and the manager as Accountable. Add the people filter `employmentStatus` *notEquals* `Former` to leave former employees out.
