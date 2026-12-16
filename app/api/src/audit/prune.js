// The periodic prune of "AuditLog": events older than the retention an admin
// chose (audit/settings.js) are deleted. Called from the prune job in
// bootstrap.js; resolves with how many rows went and never rejects, so one
// failed prune cannot stop the others in that job.

import { readSettings } from './settings.js';
import { pruneEvents } from './store.js';

export async function pruneAuditLog() {
  try {
    const { retentionDays } = await readSettings();
    const deleted = await pruneEvents(retentionDays);
    if (deleted > 0) console.log(`Audit log prune: deleted ${Number(deleted)} event(s) older than the retention`);
    return deleted;
  } catch (err) {
    console.error('Audit log prune failed (will retry next interval):', err.message);
    return 0;
  }
}