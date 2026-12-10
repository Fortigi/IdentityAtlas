// Shared setup of the context-upload contract tests: the service and the
// ingest it writes through, against the contract database, and a temporary
// upload folder for the drafts. Import it before anything that reads the
// database connection.

import { beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

process.env.DATABASE_URL = process.env.CONTRACT_DB_URL;
export const db = await import('../src/db/connection.js');
export const { analyzeUpload, applyUpload } = await import('../src/contexts/upload/service.js');
export const { contextIdFor } = await import('../src/contexts/upload/records.js');
export const { uploadProvenance } = await import('../src/contexts/upload/lists.js');
const { runIngest } = await import('../src/routes/ingest/handlers.js');
const { insertRoleRows, insertOwnerRows, insertRelationshipRows } = await import('../src/routes/ingest/contextLinks.js');
const { refreshMemberCounts } = await import('../src/contexts/memberCounts.js');

/** What applyUpload writes through. */
export const deps = { db, runIngest, insertRoleRows, insertOwnerRows, insertRelationshipRows, refreshMemberCounts };

/** A temporary UPLOAD_ROOT for the file's tests, removed afterwards. */
export function useUploadRoot(prefix) {
  let root;
  beforeAll(async () => { root = await mkdtemp(join(tmpdir(), prefix)); process.env.UPLOAD_ROOT = root; });
  afterAll(async () => { await rm(root, { recursive: true, force: true }); delete process.env.UPLOAD_ROOT; });
}
