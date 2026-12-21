// Permission catalog — fixed in code, mapped to Entra app-role names at
// runtime via the WorkerConfig key AUTH_ROLE_PERMISSIONS (see authConfig.js).
//
// Adding to this list is safe: roles whose mapping uses '*' immediately
// inherit the new permission; roles with explicit permission lists do not.
// Removing or renaming a permission is a BREAKING change for any customer
// whose saved mapping references it — avoid.
//
// ASSEMBLED, not hand-kept: the catalog is BASE_PERMISSIONS (the read / export /
// write permissions, which belong to no single admin page) merged with the
// permissions the admin features declare in their own manifests
// (src/features/<key>/manifest.js, #2023). An admin.* key written here instead
// of in a manifest fails features.guard.test.js, naming this file.

import { FEATURE_PERMISSIONS } from '../features/index.js';

export const BASE_PERMISSIONS = Object.freeze({
  'data.read':                 { label: 'Read all data',           group: 'Read',
    description: "View matrix, dashboards, detail pages, governance reads. Effectively 'can sign in at all.'" },
  'data.read.reports':         { label: 'Ask questions in plain language', group: 'Read',
    description: 'Ask the local model a question and read the answer — in the Teams bot, or anywhere else that only asks. Does not allow creating, editing or deleting saved reports; that is Build custom reports, which does not imply this one either.' },

  'mcp.use':                   { label: 'Use the MCP server',      group: 'Read',
    description: 'Connect an AI assistant (Claude, ChatGPT, Copilot) to Identity Atlas over MCP and let it read data on your behalf. The assistant can only do what your other permissions allow: reports need Read all data, questions need Ask questions in plain language.' },

  'data.export.ui':          { label: 'Export to Excel/CSV',     group: 'Export',
    description: 'Show Excel / CSV export buttons in the UI and allow calls to /api/data-export/*.' },
  'data.export.apikey':        { label: 'Generate read-only API keys', group: 'Export',
    description: 'Mint fgr_ tokens for PowerQuery / BI tools to pull data on a schedule.' },

  'data.share':                { label: 'Create matrix share links', group: 'Export',
    description: 'Share a configured matrix with any signed-in colleague via a link, and manage/revoke existing shares.' },

  'data.write.tags':           { label: 'Manage tags',             group: 'Write',
    description: 'Create, edit, delete tags and apply them to users, resources and business roles.' },
  'data.write.reports':        { label: 'Build custom reports',    group: 'Write',
    description: 'Create, edit and delete custom reports and saved report views, and describe a report in plain language to the local model. Running and downloading an existing report only needs Read data.' },
  'data.write.contexts':       { label: 'Build contexts',          group: 'Write',
    description: 'Create manual contexts and edit their members, and build contexts with the context assistant. Viewing contexts only needs Read data; running any other context plugin needs Context plugins.' },
  'data.write.risk':           { label: 'Risk score overrides',    group: 'Write',
    description: 'Override analyst-decidable risk scores on identities and resources.' },
  'data.write.identity':       { label: 'Identity link decisions',  group: 'Write',
    description: 'Confirm, reject, or clear account-linking decisions on an identity\'s linked accounts.' },
  'data.write.certifications': { label: 'Certification decisions', group: 'Write',
    description: 'Review a business role step by step (who answers for it, its lifecycle, what it contains) and sign the review. Certification decisions from the source are still ingested by the crawlers.' },

  'data.write.review-campaigns': { label: 'Review campaigns', group: 'Write',
    description: 'Set up campaigns that ask the Accountable of business roles to review them, and follow their progress on the Reviews tab (experimental, part of Composition review). Doing a review a campaign asks of you needs no permission.' },

  // The nine admin.* permissions are declared by the features that own them —
  // see src/features/*/manifest.js — and merged in below.
});

/**
 * Every catalog permission: the base set, then the admin features' own. Merge
 * order only affects the row order of /api/permissions within a group, and the
 * Admin → Roles grid groups by `group`.
 */
export const PERMISSIONS = Object.freeze({ ...BASE_PERMISSIONS, ...FEATURE_PERMISSIONS });

export const PERMISSION_GROUPS = Object.freeze(['Read', 'Export', 'Write', 'Admin']);

// Default mapping shipped on a fresh install. The customer can edit any of
// this in the Admin UI; we never overwrite their saved mapping. '*' is a
// wildcard that grants every permission in the catalog (including future
// additions) — used for Admin so adding a permission to PERMISSIONS doesn't
// silently demote the admin role.
export const SEED_ROLE_PERMISSIONS = Object.freeze({
  Admin:       ['*'],
  RoleMiner:   ['data.read', 'data.read.reports', 'data.export.ui', 'data.export.apikey', 'data.share', 'data.write.reports', 'data.write.contexts'],
  Servicedesk: ['data.read'],
});

// Every catalog permission. `requirePermission(...ALL_PERMISSION_KEYS)` is the
// gate for read surfaces every mapped role may see (the Dashboard, run history
// on the Logs page): holding ANY permission passes, so no mapped role — custom
// roles without data.read included — loses access, while a signed-in user whose
// roles map to nothing is refused (SEC-2026-09 M-01). fgr_ read tokens pass it
// (they carry data.read) but stay barred from /api/admin/* by authMiddleware.
export const ALL_PERMISSION_KEYS = Object.freeze(Object.keys(PERMISSIONS));

export function isKnownPermission(key) {
  return key === '*' || Object.prototype.hasOwnProperty.call(PERMISSIONS, key);
}

// Resolve a token's roles to a Set of permission strings.
// Wildcards expand to every known permission key (so '*' membership and
// 'admin.auth' membership both work for downstream checks).
export function resolvePermissions(tokenRoles, mapping) {
  const out = new Set();
  if (!Array.isArray(tokenRoles)) return out;
  for (const role of tokenRoles) {
    const granted = mapping?.[role];
    if (!Array.isArray(granted)) continue;
    for (const p of granted) {
      if (p === '*') {
        out.add('*');
        for (const k of ALL_PERMISSION_KEYS) out.add(k);
      } else if (isKnownPermission(p)) {
        out.add(p);
      }
    }
  }
  return out;
}
