# Governance & Business Roles API

These endpoints manage business roles (access packages), review compliance, categories, and tags. When authentication is enabled, all endpoints require `Authorization: Bearer <JWT>`.

---

## Business Roles List

### GET /api/access-packages

Paginated list of business roles with category and compliance metadata. This powers the Access Packages page.

**Query Parameters**

| Parameter | Type | Default | Description |
|---|---|---|---|
| `search` | string | | Search `displayName` or catalog name (SQL `LIKE %term%`) |
| `categoryId` | int | | Filter to roles assigned to this category |
| `uncategorized` | string | | `true` = only roles with no category assigned |
| `limit` | int | 100 | Page size. Maximum: 500. |
| `offset` | int | 0 | Pagination offset. |
| `sortCol` | string | `displayName` | One of `displayName`, `totalAssignments`, `userCount`, `resourceCount`, `category`, `catalog` |
| `sortDir` | string | `asc` | `asc` or `desc` |
| `includeDeleted` | string | | `true` = also list business roles deleted in the source |

!!! note
    `categoryId` and `uncategorized=true` are mutually exclusive. If both are provided, `categoryId` takes precedence.

**Response**

```json
{
  "data": [
    {
      "id": "ap-001",
      "displayName": "Finance Base Access",
      "description": "Grants baseline access for Finance employees",
      "deletedAt": null,
      "catalogName": "Corporate Catalog",
      "catalogId": "c1a2b3c4-0000-0000-0000-000000000001",
      "totalAssignments": 48,
      "userCount": 47,
      "resourceCount": 5,
      "category": { "id": 3, "name": "Finance", "color": "#3B82F6" },
      "assignmentType": "Request-based",
      "accessModel": {
        "waysIn": ["Request"],
        "waysOut": ["Review", "Expiry"],
        "control": "Manual",
        "reviewRequired": true,
        "reviewGap": false
      },
      "lastReviewDate": "2026-03-01T00:00:00Z",
      "lastReviewedBy": "Jane Doe",
      "complianceStatus": "Compliant",
      "reviewDeadline": null,
      "daysOverdue": 0,
      "hasReviewConfigured": true,
      "reviewerInfo": null,
      "missedReviewsCount": 0
    }
  ],
  "total": 67
}
```

**Response Fields**

| Field | Type | Description |
|---|---|---|
| `catalogName` / `catalogId` | string / uuid | The role portfolio holding the role: the name and id of its `Catalog` context (null if none). When a role sits in more than one, a synced one is picked first |
| `totalAssignments` | int | Number of live governed assignments (`state='Delivered'` or no state) |
| `userCount` | int | Distinct live accounts holding the role, however they hold it |
| `resourceCount` | int | Resources the role contains (`Contains`), excluding ones deleted in the source |
| `category` | object | Assigned category `{ id, name, color }` (null if uncategorized) |
| `assignmentType` | string | Summary of the role's assignment policies: `Auto-assigned`, `Request-based`, `Request-based with auto-removal` or `Both` (null without policies) |
| `accessModel` | object | How the role is gained and lost, from its assignment policies. `waysIn` holds any of `Rule`, `Request`, `Assigned`; `waysOut` any of `Rule`, `Review`, `Expiry`, `Manual`. `Unknown` means the source does not say; an empty `waysOut` means the policies state nothing removes access. `control` is `Automatic` only when a rule alone hands the role out and a rule takes it away, otherwise `Manual` (or `Unknown`). A `Manual` role has `reviewRequired: true`, and `reviewGap: true` when no review takes it away |
| `complianceStatus` | string | Status of the most recent review (null when there are no active assignments and the review would be Overdue / In Progress) |

**Reads From:** `Resources` (`resourceType='BusinessRole'`) + `Contexts` (`contextCategory='Catalog'`) + `GovernanceCategoryAssignments` + `GovernanceCategories` + `ResourceAssignments` (`governed=true`) + `AssignmentPolicies` + `CertificationDecisions`

---

## Review Compliance

These endpoints report on the state of certification reviews. Identity Atlas does not conduct reviews — decisions are made in the source IGA platform (e.g. Entra ID Access Reviews) and mirrored read-only into `CertificationDecisions` by the crawler. Both endpoints summarise, per access package, the **most recent review instance** only.

Both endpoints require `USE_SQL=true`; when SQL mode is off they return an empty result (`{}` / `[]`).

### GET /api/governance/summary

Tenant-wide review-compliance KPIs — one count per compliance status across all access packages that have review decisions.

**Query Parameters:** none.

**Response**

```json
{
  "totalAPs": 42,
  "compliant": 30,
  "overdue": 4,
  "reviewedLate": 3,
  "inProgress": 5
}
```

**Response Fields**

| Field | Type | Description |
|---|---|---|
| `totalAPs` | int | Business roles (access packages in Entra ID) reviewed in at least one campaign |
| `compliant` | int | Business roles whose last review was fully completed on time |
| `overdue` | int | Business roles whose last review deadline passed with decisions still outstanding (`Missed`) |
| `reviewedLate` | int | Business roles whose last review was completed, but after the deadline |
| `inProgress` | int | Business roles whose last review is still open and not yet past its deadline |

The last review of a role is the campaign with the latest end date among the campaigns that have a decision on it. Decisions without a campaign are not counted.

**Reads From:** `CertificationDecisions` + `CertificationCampaigns`

---

### GET /api/governance/review-compliance

Per-access-package last-review status, ordered worst-first (Missed → Reviewed Late → In Progress → Compliant, then by days overdue).

**Query Parameters**

| Parameter | Type | Description |
|---|---|---|
| `filter` | string | Restrict to one status: `compliant`, `overdue`, `reviewed-late`, or `in-progress`. Omit for all. |
| `category` | int / string | Restrict to a category id, or `uncategorized` for access packages with no category. Omit for all. |

**Response**

A JSON array (not wrapped in a `data` envelope), one object per access package:

```json
[
  {
    "resourceId": "ap-001",
    "accessPackageName": "Finance Base Access",
    "catalogName": "Corporate Catalog",
    "categoryName": "Finance",
    "categoryColor": "#3B82F6",
    "complianceStatus": "Missed",
    "deadline": "2026-05-01T00:00:00.000Z",
    "daysOverdue": 12,
    "totalDecisions": 48,
    "onTime": 40,
    "reviewedLate": 3,
    "notReviewed": 5,
    "lastReviewedDate": "2026-05-03T09:12:00.000Z",
    "lastReviewedBy": "Alice Reviewer",
    "campaignStatus": "Completed"
  }
]
```

**Response Fields**

| Field | Type | Description |
|---|---|---|
| `resourceId` | string | The business role (access package) id |
| `accessPackageName` | string | Access package display name |
| `catalogName` | string | Name of the Catalog context the role is a member of (null if none) |
| `categoryName` / `categoryColor` | string | Assigned category label and hex color (null if uncategorized) |
| `complianceStatus` | string | `Compliant`, `Missed`, `Reviewed Late`, or `In Progress` |
| `deadline` | datetime | End date of the last campaign that reviewed this role |
| `daysOverdue` | int | Days past the deadline (0 if not overdue) |
| `totalDecisions` | int | Decisions on this role in that campaign |
| `onTime` | int | Decisions made on or before the deadline |
| `reviewedLate` | int | Decisions made after the deadline |
| `notReviewed` | int | Decisions still outstanding (`NotReviewed`) |
| `lastReviewedDate` | datetime | Most recent decision timestamp in that campaign |
| `lastReviewedBy` | string | Display name of the most recent reviewer |
| `campaignStatus` | string | The campaign's status, in the source's own words |

**Reads From:** `CertificationDecisions` + `CertificationCampaigns` + `Resources` (`resourceType='BusinessRole'`) + `Contexts` (`contextCategory='Catalog'`) + `GovernanceCategoryAssignments` + `GovernanceCategories`

---

## Category Management

Categories are single-assignment labels for business roles. Unlike tags, a business role can have **at most one** category. This constraint is enforced by a primary key on `(resourceId)` in the `GovernanceCategoryAssignments` table.

Categories drive business-role column ordering in the Matrix view — the columns are sorted first by category name, then by total assignment count within each category. Uncategorized business roles appear at the end. Category boundaries are marked with thicker borders and a colored indicator stripe.

### GET /api/categories

List all categories with the count of business roles assigned to each.

**Response**

```json
{
  "data": [
    {
      "id": 1,
      "name": "Finance",
      "color": "#3B82F6",
      "assignmentCount": 12
    },
    {
      "id": 2,
      "name": "HR",
      "color": "#10B981",
      "assignmentCount": 8
    }
  ]
}
```

**Reads From:** `GovernanceCategories` + `GovernanceCategoryAssignments`

---

### POST /api/categories

Create a new category.

**Request Body**

```json
{
  "name": "Legal",
  "color": "#F59E0B"
}
```

| Field | Required | Constraints |
|---|---|---|
| `name` | Yes | Must be unique. Max 200 characters. |
| `color` | No | Hex color string (`#RRGGBB` format). Validated with `/^#[0-9a-fA-F]{6}$/`. |

**Response:** `201 Created` with the new category object (including assigned `id`).

---

### PATCH /api/categories/:id

Update an existing category's name and/or color.

**Request Body**

```json
{
  "name": "Legal & Compliance",
  "color": "#EF4444"
}
```

All fields are optional. Omitted fields are unchanged.

**Response:** `200 OK` with the updated category object.

---

### DELETE /api/categories/:id

Delete a category and cascade-remove all its assignments from `GovernanceCategoryAssignments`. Business roles that had this category become uncategorized.

**Response:** `204 No Content`

---

### POST /api/categories/:id/assign

Assign a category to a business role. If the business role already has a category, it is **replaced** (not stacked).

**Request Body**

```json
{
  "resourceId": "ap-001"
}
```

**Response:** `200 OK`

---

### POST /api/categories/unassign

Remove the category from a business role (makes it uncategorized).

**Request Body**

```json
{
  "resourceId": "ap-001"
}
```

**Response:** `200 OK`

---

### GET /api/category-assignments

All category assignments as a flat list. Used by the Matrix view to determine column ordering without making per-category requests.

**Response**

```json
{
  "data": [
    {
      "resourceId": "ap-001",
      "categoryId": 1,
      "categoryName": "Finance",
      "categoryColor": "#3B82F6"
    }
  ]
}
```

**Reads From:** `GovernanceCategoryAssignments` + `GovernanceCategories`

---

## Tag Management

Tags are free-form labels for users and resources. Unlike categories, an entity can have **multiple tags**, and tags are scoped by `entityType` (`user`, `group`, `resource` or `identity`; `group` and `resource` both target Resources). Tags are stored as Contexts (`contextType='Tag'`) with their members in `ContextMembers`; reads go through `GraphTags` and `GraphTagAssignments`, which since the v6 Contexts redesign are **read-only backward-compatibility views** over that model, not standalone base tables.

### GET /api/tags

List all tags, optionally filtered by entity type, with who made each one and whether it is still in use.

**Query Parameters**

| Parameter | Type | Description |
|---|---|---|
| `entityType` | string | `user`, `group`, `resource` or `identity`. Omit to return all tags. |

**Response** — an array, ordered by name:

```json
[
  {
    "id": "5f0c2a4e-8d1b-4c7a-9e3f-2b6d1a7c9e10",
    "name": "VIP",
    "color": "#F59E0B",
    "entityType": "user",
    "assignmentCount": 17,
    "createdAt": "2026-03-02T09:14:00.000Z",
    "createdBy": "ann@example.com",
    "mine": false,
    "lastChangedAt": "2026-11-20T13:05:00.000Z",
    "lastChangedBy": "ann@example.com",
    "lastUsedAt": "2026-12-01T08:30:00.000Z",
    "lastUsedBy": "bob@example.com",
    "usedIn": [
      { "kind": "matrix", "id": "…", "name": "VIP access" }
    ]
  }
]
```

| Field | Meaning |
|---|---|
| `createdBy` | Who made the tag, or `null` when nobody was recorded. |
| `mine` | Whether the caller made the tag. With sign-in off, every tag without a recorded creator is the caller's. |
| `lastChangedAt`, `lastChangedBy` | The last rename or change of the tagged rows. For a tag not changed since this was recorded, `lastChangedAt` is the tag's own update time and `lastChangedBy` is `null`. |
| `lastUsedAt`, `lastUsedBy` | The last time someone filtered a list (`?tagId=` or a `__userTag` / `__resourceTag` / `__groupTag` / `__identityTag` filter) or a matrix on the tag. Written at most once an hour per tag; `null` when never. |
| `usedIn` | The saved matrices (`matrix`), matrix shares that carry their own filter (`share`) and report views (`reportView`) that refer to the tag. |

**Reads From:** `GraphTags` + `GraphTagAssignments`, `Contexts` (creator), `ContextActivity` (last changed / last used), and `SavedMatrixFilters`, `MatrixShares`, `ReportViews` (used in)

---

### POST /api/tags

Create a new tag.

**Request Body**

```json
{
  "name": "Contractor",
  "color": "#8B5CF6",
  "entityType": "user"
}
```

| Field | Required | Constraints |
|---|---|---|
| `name` | Yes | Must be unique within the same `entityType`. Max 200 characters. |
| `color` | No | Hex color string (`#RRGGBB`). Validated with `/^#[0-9a-fA-F]{6}$/`. |
| `entityType` | Yes | `user`, `group`, `resource` or `identity`. |

**Response:** `201 Created` with the new tag object.

---

### PATCH /api/tags/:id

Update a tag's name and/or color. `entityType` cannot be changed.

**Request Body**

```json
{
  "name": "External Contractor",
  "color": "#7C3AED"
}
```

**Response:** `200 OK` with the updated tag object.

---

### DELETE /api/tags/:id

Delete a tag (its `Contexts` row) and cascade-remove all its assignments from `ContextMembers`.

**Response:** `204 No Content`

---

### GET /api/tags/:id/conversion

What a tag can become, for the convert wizard.

```json
{
  "id": "5f0c2a4e-8d1b-4c7a-9e3f-2b6d1a7c9e10",
  "name": "Finance",
  "targetType": "Resource",
  "memberCount": 12,
  "hasChildren": false,
  "options": [
    { "to": "OrganizationalUnit", "allowed": true, "memberKinds": ["Identity", "Principal", "Resource"] },
    { "to": "LogicalApplication", "allowed": true, "memberKinds": ["Resource"] }
  ],
  "usedIn": []
}
```

---

### POST /api/tags/:id/convert

Turn a tag into an organizational unit or a logical application. The context keeps its id and its members, so saved matrices and report views that refer to it keep working. One way: there is no route back. Requires `data.write.contexts` (or `admin.context-plugins`).

**Request Body**

| Field | Type | Description |
|---|---|---|
| `to` | string | `OrganizationalUnit` or `LogicalApplication`. A logical application needs a tag on resources. |
| `parentContextId` | uuid | Optional. The context to place it under: same member kind, same template. Omit for the top level. |
| `name` | string | Optional new name. |

**Response:** `200 OK` with `{ id, displayName, targetType, contextType, contextCategory, parentContextId }`.

At the top level the context type follows the template and the kind of member (`contextType` in the response); under a parent it takes the parent's type. `extendedAttributes.tagColor` is removed and `extendedAttributes.convertedFromTag` records who converted it and when.

**Errors:** `400` unknown target, member kind that does not fit, parent missing or of another kind or template; `404` not a tag; `409` the tag has contexts under it, or was converted by someone else meanwhile.

---

### POST /api/tags/:id/assign

Assign a tag to one or more entities.

**Request Body**

```json
{
  "entityIds": ["uuid-1", "uuid-2", "uuid-3"]
}
```

| Field | Constraints |
|---|---|
| `entityIds` | Array of entity UUIDs. Maximum **500 IDs** per request. |

Assignment is idempotent — entities that already have the tag are skipped (single batched `INSERT ... WHERE NOT EXISTS`).

**Response:** `200 OK`

---

### POST /api/tags/:id/unassign

Remove a tag from one or more entities.

**Request Body**

```json
{
  "entityIds": ["uuid-1", "uuid-2"]
}
```

Maximum **500 IDs** per request. Uses a single batched `DELETE ... WHERE id IN (...)`.

**Response:** `200 OK`

---

### POST /api/tags/:id/assign-by-filter

Bulk-assign a tag to all entities matching a server-side filter. Useful for tagging entire departments or job title groups at once.

**Request Body**

```json
{
  "entityType": "user",
  "search": "contractor",
  "filters": {
    "department": "Finance"
  }
}
```

| Field | Required | Description |
|---|---|---|
| `entityType` | Yes | `user`, `group`, `resource` or `identity` — determines which table is queried |
| `search` | No | Full-text search on `displayName` / `userPrincipalName` |
| `filters` | No | Attribute filters (same format as Matrix server-side filters) |

!!! warning "Row Cap"
    This endpoint applies a **50,000-row safety cap** (`LIMIT 50000` in SQL). Adjust your filter to narrow the scope if the target set exceeds this limit.

**Response:** `200 OK` with count of newly assigned entities.

```json
{
  "assigned": 134
}
```
