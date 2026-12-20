# Admin → Audit Log

The **Audit Log** tab shows who used Identity Atlas and what they did: who
signed in, what they created, changed or deleted, and, if you choose to record
it, every page they opened and every matrix or report they ran, with the
filters and search terms they used.

You need the **Audit log** permission (`admin.audit-log`) to see the tab and to
change what is recorded. Roles mapped to `*` (the shipped `Admin` role) have it.
See [Permissions & Role Mapping](../reference/permissions.md).

## What is recorded

Choose the level at the top of the tab:

| Level | What is recorded |
|---|---|
| **Nothing** | No new events. Events recorded earlier stay until they are older than the retention. |
| **Sign-ins and changes** (default) | Who opened the app, and every request that creates, changes or deletes something: tags, saved matrices, contexts, business-role owners, crawler settings, role mappings, feature switches. |
| **Sign-ins, changes and everything people view** | Also every list, detail page, matrix and report people open, with the query or filter they sent. Expect many rows per person per day. |

Each event holds:

- **When**, and **who**: the signed-in person's e-mail or user name, or
  `API key: <name>` for a read API key (Power Query, BI tools). With sign-in
  switched off there is no one to name, and events say `anonymous`.
- **What**: signed in, viewed or changed, and the part of the app
  (for example *Deleted tags* or *Changed crawler configs (admin)*).
- **The request**: method and path, and under **Details** the parameters,
  query string and body that were sent. That is where you see the exact filter
  of a matrix, the search term of a list, or the name of a new tag.
- **The result**: OK, *Refused* (the person lacked the permission) or *Failed*.

A sign-in is recorded when the app opens, at most once per person per half hour.

!!! note "Never stored"
    Any field whose name says it holds a password, secret, token, API key,
    cookie, credential or private key is replaced by `[redacted]` before the
    event is written, wherever in the request it appears. Very large requests
    are cut off after 4,000 characters.

Not in this log: crawler runs and ingest traffic (they have their own audit
trail per crawler, under Admin → Crawlers) and AI-assistant calls over MCP
(Admin → Experimental → MCP server).

## Timeline

Every event, newest first. Filter on one kind (sign-ins, changes, views), search
on part of a path or a name, or click a name to see only that person. **Show
older** loads the next 100.

## Users

One row per person over the last 7, 30, 90 or 365 days, the most active first:
how many sign-ins, changes and views, on how many days, and when they were last
seen. Click a name to open their timeline.

The counts follow the recording level: while only sign-ins and changes are
recorded, *Views* stays 0.

## Retention

**Keep for (days)** sets how long events are kept (default 180; 0 keeps
everything). Older events are deleted every 6 hours, together with the other
history prune described under [Admin → Data](data-tab.md). Admin → Data →
Clean database keeps the audit log.
