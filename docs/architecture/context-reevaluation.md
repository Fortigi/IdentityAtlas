# Access to Re-evaluate

`GET /api/contexts/:id/reevaluation` answers: **what do people who left this unit still hold that belongs to the unit, and that nothing else about them explains?**

It is the action layer on top of the correlation API. It adds no new evidence; it combines what the other parts already answer:

| Condition | Answered by |
|---|---|
| 1. The resource is linked to the unit | the holding signal, [Resource Links of a Context](context-resource-links.md) |
| 2. The person has left the unit | the HR source's employment history (the Former members list) |
| 3. No other unit of theirs explains the resource | the reverse question, `GET /api/resources/:id/context-links` |
| 4. The grace period has passed | a number of days, for now |

A holding is flagged when all four hold. A flag is a **signal for a reviewer**: nothing is stored and nothing is changed. Computed on request (`app/api/src/contexts/reevaluation.js`).

## The four conditions

**Linked to the unit.** The unit's members hold the resource far more often than the rest of the tree. By default only strong links count; `?level=moderate` includes moderately linked resources. What everybody holds everywhere is never linked, so it is never flagged.

**Left the unit.** Every stint the employment history gives the person in the unit has ended, and the unit does not list them now. Both people who moved on inside the organisation and people whose record ended are former members.

**Not explained elsewhere.** For each resource, the contexts that explain it are worked out across all trees: units of persons or accounts whose members hold it clearly more often than the rest of their tree, from a moderate link up. A person who sits in one of them, or in a unit under one, is not flagged for that resource. This covers the normal cases:

- someone moved to a department whose members hold the same resource;
- someone moved to a team *under* the unit: the unit itself still explains it;
- a resource that also belongs to a project or location the person is still in.

The count of holdings left out this way is in `explained`.

**Grace period.** `?grace` days must have passed since the person left (30 by default, 0 for none). People who left more recently are counted in `former.inGrace`. The grace period is one number for every resource. The timing signal ([Movers of a Context](context-movers.md)) measures how long leavers usually take to lose a resource; when the source's log holds enough removals, that delay can replace the fixed number.

## The answer

```json
{
  "context": { "id": "…", "displayName": "IT" },
  "tree": { "id": "…", "displayName": "Departments" },
  "grace": 30, "level": "strong", "since": "2026-11-16",
  "former": { "total": 12, "inGrace": 0, "considered": 12 },
  "linked": 63, "resources": 50, "resourcesTruncated": true,
  "explained": 255, "total": 33, "truncated": false,
  "flags": [{
    "identityId": "…", "displayName": "…",
    "left": "2026-11-02", "daysSince": 44,
    "next": { "department": "Security", "contextId": "…" },
    "resource": { "id": "…", "displayName": "DEP-IT", "resourceType": "Group", "system": "Entra ID" },
    "link": { "strength": 0.93, "level": "strong", "holders": 66, "members": 66, "share": 1, "otherShare": 0 },
    "accounts": [{ "principalId": "…", "assignmentType": "Direct" }],
    "explanation": "DEP-IT is strongly linked to IT: 66 of its 66 members hold it (100%), against 0% of the rest of its tree. … left IT 44 days ago (2026-11-02) and is in no other unit whose members typically hold it."
  }]
}
```

- One flag per person and resource. `accounts` says which of the person's accounts hold it and how: a `Direct` assignment can be removed; an `Indirect` one follows from a group, which is usually flagged too.
- `next` is where the employment record has the person after the unit; null when the record ends there (they left the organisation).
- Flags come strongest link first, then who left longest ago.

## Where it shows in the UI

The page of a context of persons has a folded section **Access to re-evaluate**, after Movers (`app/ui/src/components/reevaluation/ContextReevaluation.jsx`). It is read when the section is opened.

- One sentence says how many people left, how many are still inside the grace period, how many holdings are to re-evaluate and how many are explained by a unit the person is in now.
- One block per person, in the order of their strongest flag: when they left and where to, then each resource with how it is held (directly, through a group), the members' share and the link strength. **Why** opens the explanation in words.
- A checkbox adds the resources that are only moderately linked to the unit.

The section is for analysts; a context of accounts or resources does not have it. It only reads: there is no button that removes access or starts a review.

## Limits

- **At most 50 linked resources are examined** (the strongest links that a former member still holds); `resourcesTruncated` says when there were more. Each takes one extra read.
- **Former members come from the HR employment history only.** A unit without one (a cluster, a project list) has no former members here.
- **The unit's link is measured on today's members.** A resource the unit no longer uses is not linked, so it is not flagged.
- **Contexts of persons only.**
- **No link to reviews or change requests yet.** The flags are an answer to read, on the API and on the page; feeding them into a review campaign or a change request is the next step.

## Who may call it

Analysts and above. It is not on a context owner's allow-list.
