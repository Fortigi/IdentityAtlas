# Movers of a Context

`GET /api/contexts/:id/movers` answers: **who joined and who left this unit, what did the joiners gain and the leavers lose shortly after, and who differs from that pattern?**

It is the second part of the correlation API: the **timing** signal. The first part, the holding signal ([Resource Links of a Context](context-resource-links.md)), reads today's data only. This one joins the two sourced timelines on person and time:

| Question | Read from | Delivered by |
|---|---|---|
| Who moved, and when | `EmploymentPeriods` | an HR source's employment history |
| What changed, and when | `AssignmentEvents` | a source's own log of membership changes (Entra ID audit log) |
| Who holds it now | `ResourceAssignments` | the crawlers |

Nothing is stored. A move is not a record with a list of gained and lost permissions; it is this query (`app/api/src/contexts/movers.js` reads, `moverSignals.js` scores).

## Who is a mover

A person was in a unit while one of their employment periods points at it: a department by its context, a reporting-lines node by its manager (the same rules as the Former members list, `employmentHistory.js`). Periods that touch are one stint.

- A **joiner** is a person whose stint started within the look-back (`since`, 365 days by default). A new hire is a joiner too; `from` is then null.
- A **leaver** is a person whose stint ended within it. `to` is null when the record ends there.

`?other=<context id>` narrows both: only the joiners who came from that context and the leavers who went to it. "Who moved from Development to Marketing" is the joiners of Marketing with `other` = Development.

## What counts as gained and lost

For each mover, the events on any of their accounts from the day of the move up to `days` days after it (90 by default):

- **Gained:** the last event on a resource inside the window is an `Added`.
- **Lost:** it is a `Removed`.

It is the net change that counts. A group that was rebuilt (every member removed and added back) is not a loss, and access given and taken away again is not a gain.

A move is only **measured** when the log reaches its window. Someone who joined two years before the log starts says nothing about what joiners gain; they are listed, and left out of the numbers (`measured` against `total`).

## Compared with whom

Many people gaining the same group on the same day is a rollout, not a pattern of this unit. So each resource is compared with the people in the same tree who did **not** make the move: how many of them had the same change, in the span from the earliest move to the end of the latest window.

That span is longer than a single mover's window, which counts in favour of the others. Together with the link strength of the holding signal (the lower bound of the movers' share minus the upper bound of the others' share, Wilson 95%), this keeps the answer cautious: two of two movers is not a strong pattern, and what everybody got scores 0.

A resource is reported when at least two movers gained (or lost) it.

## The exceptions

Per resource, the movers who differ from the pattern, at most 50 by name:

- for what joiners gained: the joiners who **do not hold it now**;
- for what leavers lost: the leavers who **still hold it** (effective access: direct or through a group).

## The answer

```json
{
  "context": { "id": "…", "displayName": "Development" },
  "tree": { "id": "…", "displayName": "Departments" },
  "other": null,
  "window": { "days": 90, "since": 365, "logSince": "2026-12-09T10:39:23.102Z" },
  "joiners": { "total": 42, "measured": 9, "truncated": false,
    "people": [{ "identityId": "…", "displayName": "…", "date": "2026-11-02", "from": { "department": "Platform", "contextId": "…" } }] },
  "leavers": { "total": 14, "measured": 4, "truncated": false, "people": [] },
  "gained": { "total": 11, "truncated": false, "others": 1466,
    "patterns": [{ "resourceId": "…", "displayName": "…", "resourceType": "Group", "system": "Entra ID", "deleted": false,
      "changed": 9, "of": 9, "otherChanged": 245, "others": 1466, "share": 1, "otherShare": 0.167, "lift": 6,
      "strength": 0.514, "level": "strong", "medianDays": 37,
      "exceptions": [], "exceptionsTotal": 0 }] },
  "lost": { "total": 0, "truncated": false, "others": 1471, "patterns": [] }
}
```

`medianDays` is the typical number of days between the move and the change. Patterns come strongest first; `limit` (50, at most 200) cuts each direction.

## Where it shows in the UI

The page of a context of persons has a folded section **Movers**, after Typical access (`app/ui/src/components/movers/ContextMovers.jsx`). It is read when the section is opened.

- One sentence says how many people joined and left, and how many of those moves the log of access changes reaches.
- **Who joined** and **Who left** open a list of names, each with the day and where the person came from or went.
- **What joiners gained** and **What leavers lost** are tables: the resource, how many movers against how many others, the typical delay, the pattern's strength, and the exceptions by name (five, then a count). Weak patterns wait behind a button, as on Typical access.
- Without a log of access changes the movers are listed and no comparison is shown.

The section is for analysts; a context of accounts or resources does not have it.

## Limits

- **Only events on the resource itself.** A person who gains access through a group they were already in has no event on the resource, so it is not a gain here. Group nesting is not followed yet.
- **Only what `AssignmentEvents` holds:** group membership from the Entra ID audit log, as far back as it reaches.
- **One log start for everything:** the earliest event on record decides which moves are measured, not the log of each account's own system.
- **At most 500 joiners and 500 leavers** are measured (the latest), and at most 500 resources per direction are compared.
- **Contexts of persons only.** Sub-units are not included: a move into a team below the unit is not a move into the unit.

## Who may call it

Analysts and above. It is not on a context owner's allow-list.
