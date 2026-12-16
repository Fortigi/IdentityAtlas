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

## The reverse question: which contexts explain a resource

`GET /api/resources/{id}/context-links` asks the same thing from the resource's side. It finds everyone who holds the resource, and scores every context of persons or accounts that contains at least three of them, in every tree: departments, reporting lines, projects, units of accounts.

Each link has the same numbers as above, read from the context's side: `holders` of its `members` hold the resource, against `otherHolders` of the `others` in its tree. Three fields are added:

| Field | Meaning |
|---|---|
| `coverage` | Which share of the resource's holders the context contains. A strong link with a coverage of 0.1 explains a tenth of the holders |
| `depth` | How many levels the context sits below the root of its tree |
| `bestInTree` | True for the strongest context of each tree. When two are equally strong, the smaller one wins, so a team beats the department around it |

A holder counts in the context that lists them and in every context above it. A person counts in contexts of persons, an account in contexts of accounts. The answer says how many of each hold the resource.

The root of a tree gets counts and shares, and no strength: within its own tree there is nobody to compare it with. A resource that everybody holds therefore has no best context in any tree, which is the right answer.

`minShare` (default 0.1) leaves out contexts where fewer than that share of the members hold the resource. At most 500 contexts are scored, those containing most holders first; `candidatesTruncated` says when that limit was reached.

Asked about an ownership resource directly, the endpoint answers for its owners. Ownership is only left out when the question starts from a context.

## Where it shows in the UI

| Page | Where | What it lists |
|---|---|---|
| A context of persons or accounts | The folded section **Typical access**, above the Timeline | The resources linked to the unit, with the members' share, the others' share and the link strength |
| A resource | The tab **Explained by** | The contexts linked to the resource, each with its tree, both shares, the share of all holders it accounts for, and the link strength. The strongest context of each tree is marked |

Both read their endpoint when opened, and ask for the 200 strongest links. Strong and moderate links are listed; the weak ones wait behind a button, as they are mostly resources that everybody holds.

The section and the tab are for analysts. A reader of a context page, a shared view and a context owner do not get them.

## Cost

Both comparisons are computed on request and stored nowhere. They run read-only under a 20-second statement timeout. When a read exceeds it, the answer is 503. For a context, pick a smaller unit or a higher `minShare`. For a resource, the cost follows the number of holders, not the size of the trees.

## Who may call it

Any signed-in user with a role. A context owner's scope does not include either endpoint yet: owners are refused.

## Not covered yet

- One comparison across trees. Each context is compared within its own tree; whether the department or the project explains a resource better is left to the reader, with `strength` and `coverage` side by side.
- The timing signal: resources people gain after joining a unit.
- Marking a leaver's assignments that are strongly linked to the unit they left.
