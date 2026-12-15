# Resource links of a context

Which resources belong to a unit? `GET /api/contexts/{id}/resource-links` answers that for one context of persons or accounts: the resources its members hold far more often than everyone else in the same tree, each with a cautious link strength.

It is the first part of the correlation API: the **holding** signal. It reads today's data only. Who gained a resource shortly after joining the unit (the timing signal) is a later step and will read the employment history.

## What it compares

| Term | Meaning |
|---|---|
| Members | The context's members and those of every context under it |
| Others | The other people in the same tree: everyone under the same root who is not a member |
| Holding | A live `Direct` or `Indirect` assignment, so access through a nested group counts. `Eligible` does not |

For a context of persons, a person holds what any of their accounts holds and what is assigned to the person. A person with two accounts that both hold a resource counts once. For a context of accounts, each account counts by itself.

Ownership resources (`GroupOwnership` and the like) are left out: owning a group is not access through it. Removed assignments and removed resources are left out too.

People outside the tree are not part of the comparison. A resource that Support and one team in another tree both hold is still Support's within the organisation tree.

## The numbers per resource

| Field | Meaning |
|---|---|
| `holders`, `share` | How many members hold it, and which share of the members that is |
| `otherHolders`, `otherShare` | The same for the others |
| `lift` | How many times more common it is among the members. Empty when nobody else holds it |
| `strength` | Between 0 and 1: the lower bound of the members' share minus the upper bound of the others' share, never below 0 |
| `level` | `strong` from 0.5, `moderate` from 0.25, otherwise `weak` |

Both bounds are Wilson score intervals at 95%. This keeps small units honest: four of four members against none of six others scores 0.12, not 1. The same shares in a unit of 142 among 1,475 score above 0.95. The link gets stronger as cases accumulate.

The two level thresholds are working values. They are not settled.

The root of a tree has nobody to compare with. Its resources come back with counts and shares, and without a strength.

## Which resources are compared

A resource is a candidate when at least `minShare` of the members hold it (default 0.1) and never fewer than three members. Only candidates are compared with the rest of the tree. That keeps the read bounded by the unit, not by the tree.

At most 2,000 candidates are compared, those most members hold first. `candidatesTruncated` says when that limit was reached.

The answer lists the strongest links first, 50 by default (`limit`, at most 200). Among links of equal strength, the one with the larger gap between the two shares comes first, so a resource everybody holds everywhere ends at the bottom.

## Cost

The comparison is computed on request and stored nowhere. It runs read-only under a 20-second statement timeout. When a very large tree exceeds it, the answer is 503 with the advice to pick a smaller unit or a higher `minShare`.

## Who may call it

Any signed-in user with a role. A context owner's scope does not include it yet: owners are refused.

## Not covered yet

- The reverse question: for one resource, which contexts it belongs to, across trees.
- The timing signal: resources people gain after joining a unit.
- Marking a leaver's assignments that are strongly linked to the unit they left.
- A page in the UI. For now this is an API only.
