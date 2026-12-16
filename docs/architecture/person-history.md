# History of a Person

`GET /api/identities/:id/history` answers: **where did this person work, and what did their accounts hold, and when?**

It reads sourced evidence only: dates a source states itself. That sets it apart from `GET /api/identities/:id/timeline`, which lists what Identity Atlas noticed between two syncs and so starts on the day of the first crawl. This endpoint reaches back as far as the source's own history does.

| Part of the answer | Read from | Delivered by |
|---|---|---|
| `employment` | `EmploymentPeriods` | an HR source's employment history (Odoo) |
| `access` | `AssignmentEvents` plus today's `ResourceAssignments` | a source's own log of membership changes (Entra ID audit log) |

Nothing is stored. The access periods are worked out when the question is asked (`app/api/src/history/accessPeriods.js`, read by `history/personHistory.js`).

## From events to periods

The source's log holds single events: this account was *added* to this group at this moment, or *removed*. A reader wants periods: held from, until. Per account, resource and assignment type (`Direct` or `Eligible`), the events are put in order and paired:

| What the log and today's data show | The period |
|---|---|
| Added, then Removed | closed; both dates known |
| Added, and held today | runs now; start known |
| Removed without an Added before it | ended; it started before the log's first day (`startKnown: false`) |
| Held today, no event at all | runs now; start unknown |
| Added, not held today, no Removed | open-ended, `current: false`: the log missed the end (for example the group was deleted) |
| A second Added while a period is open | ignored; the earlier start stands |

A person who held a group twice gets two periods. The actor of each event is kept as `startedBy` and `endedBy`.

Only what an account holds **itself** is listed. An `Indirect` assignment follows from a group and has no event of its own; the membership of that group has.

## The answer

```json
{
  "person": { "id": "…", "displayName": "Ann Example" },
  "accounts": [{ "id": "…", "displayName": "Ann Example", "system": "Entra ID" }],
  "employment": [
    { "validFrom": "2026-01-01", "validTo": null, "department": "Marketing", "contextId": "…",
      "jobTitle": "Lead", "manager": { "id": "…", "displayName": "…" }, "system": "HR" }
  ],
  "access": [
    { "resource": { "id": "…", "displayName": "SG-Finance", "resourceType": "Group", "deleted": false, "known": true },
      "principalId": "…", "assignmentType": "Direct",
      "from": "2026-12-01T08:00:00.000Z", "to": null,
      "startKnown": true, "endKnown": false, "current": true,
      "startedBy": "Identity Governance", "endedBy": null }
  ],
  "counts": { "current": 12, "ended": 3, "startKnown": 9 },
  "sourcedSince": "2026-11-16T09:12:44.000Z",
  "truncated": false
}
```

- `access` is ordered by latest change first (the end of a period, else its start); periods without any date come last.
- `sourcedSince` is the earliest event the log holds for these accounts. A period with `startKnown: false` started before the source's log begins, not necessarily before that moment.
- `resource.known: false` marks a resource only the log knows (deleted before the first crawl); its name is the one the log gave.
- At most 2,000 access periods are returned; `truncated` says when there are more. `counts` always covers all of them.

## Who may call it

Analysts and above. It is not on a context owner's allow-list.

## Where it shows in the UI

The page of a person has a tab **History**, next to Timeline (`app/ui/src/components/history/PersonHistory.jsx`). It is read when the tab is opened.

- **Employment:** one row per period, newest first, with the department and the manager as links.
- **Access:** one row per period, with the resource, the account (when the person has more than one), and From and Until, each with who made the change. A start the source does not state reads "Before the log starts"; an end the log missed reads "Not recorded".
- What is held without any date is not in the table at first: a button shows it ("Show 41 held without a start date"). On a tenant whose log goes back 30 days that is most of what a person holds, and it would bury the changes.
- A resource only the log knows is named but not a link. Deleted resources and PIM-eligible periods carry a badge.

The tab is left out of a shared view and for a context owner, whom the API refuses.

## What it does not do yet

- It does not set the two parts side by side ("gained within two weeks of joining Marketing"). That is the timing signal of the correlation API, which uses the same pairing.
- Role assignments and app role assignments are not in `AssignmentEvents` yet; only group membership is.
