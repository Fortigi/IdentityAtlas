// The synced-accounts post-crawl job: derive the SyncedFrom pairs, put each
// unlinked half under its partner's person, and refresh person-level managers
// when that changed who belongs to whom.

import * as db from '../db/connection.js';
import { deriveSyncedAccounts, attachSyncedAccounts } from './derive.js';
import { deriveIdentityManagers } from '../ingest/identityManagers.js';

export async function runSyncedAccounts(triggeredBy = 'system', runner = db) {
  const derived = await deriveSyncedAccounts(runner);
  const linked = await attachSyncedAccounts(runner);
  if (linked.attached > 0) await deriveIdentityManagers(runner);
  console.log(`[synced-accounts] (${triggeredBy}) ${derived.pairs} pair(s): +${derived.added} new, ` +
    `${derived.changed} changed, -${derived.removed} gone; ${linked.attached} account(s) joined their person`);
  return { ...derived, ...linked };
}
