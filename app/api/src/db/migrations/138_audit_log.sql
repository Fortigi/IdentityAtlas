-- Migration 138: the audit log of what people do in Identity Atlas.
--
-- One row per recorded request of a signed-in user or a read API key: who, when,
-- what kind of thing (opened the app, read something, changed something), which
-- endpoint, with which parameters, and how it ended. How much is recorded is an
-- admin setting (WorkerConfig AUDIT_LOG_LEVEL: off / writes / all); rows older
-- than AUDIT_LOG_RETENTION_DAYS are pruned.
--
-- Crawler traffic is not recorded here (CrawlerAuditLog), nor are MCP tool calls
-- (McpToolCalls).
--
-- Written by middleware/auditLog.js through audit/store.js, read by
-- GET /api/admin/audit-log and /api/admin/audit-log/users.

CREATE TABLE IF NOT EXISTS "AuditLog" (
    "id"          BIGSERIAL PRIMARY KEY,
    "occurredAt"  TIMESTAMPTZ NOT NULL DEFAULT now(),
    "userOid"     TEXT,
    "userName"    TEXT NOT NULL,
    "actorType"   TEXT NOT NULL CHECK ("actorType" IN ('user', 'readToken', 'anonymous')),
    "kind"        TEXT NOT NULL CHECK ("kind" IN ('signin', 'read', 'write')),
    "method"      TEXT NOT NULL,
    "area"        TEXT,
    "route"       TEXT,
    "path"        TEXT NOT NULL,
    "details"     JSONB,
    "statusCode"  INTEGER,
    "durationMs"  INTEGER
);

CREATE INDEX IF NOT EXISTS "ix_AuditLog_occurredAt" ON "AuditLog" ("occurredAt" DESC);
CREATE INDEX IF NOT EXISTS "ix_AuditLog_user" ON "AuditLog" ("userName", "occurredAt" DESC);
