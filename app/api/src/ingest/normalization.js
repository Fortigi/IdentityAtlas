/**
 * Normalization — Type coercion, deterministic GUID generation, extendedAttributes packing.
 */
import crypto from 'crypto';
import { categoryForContextType } from '../lib/contextCategories.js';

/**
 * Generate a deterministic UUID v3-style GUID from a namespace prefix and external ID.
 * Uses MD5 to match the existing PowerShell CSV sync pattern.
 *
 * @param {string} prefix - Namespace prefix (e.g., 'omada-resource')
 * @param {string} externalId - External identifier
 * @returns {string} UUID-formatted GUID
 */
export function deterministicGuid(prefix, externalId) {
  const input = `${prefix}:${externalId}`;
  const hash = crypto.createHash('md5').update(input, 'utf8').digest('hex');
  // Format as UUID: 8-4-4-4-12
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    hash.slice(12, 16),
    hash.slice(16, 20),
    hash.slice(20, 32),
  ].join('-');
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// External-ID → target-column mappings that resolve 1:1 into a fixed entity
// namespace. Each entry: the caller-supplied field, the normalized column it
// fills, and the entity suffix whose "<sys>-<suffix>" namespace generated that
// entity's deterministic id. Resolved only when the field is present and the
// target isn't already set. parentExternalId and memberExternalId are handled
// separately in resolveExternalRefs (their target/namespace is dynamic).
const SIMPLE_EXTERNAL_REFS = [
  { field: 'childExternalId',     target: 'childResourceId', ns: 'resources' },
  { field: 'identityExternalId',  target: 'identityId',      ns: 'identities' },
  { field: 'userExternalId',      target: 'principalId',     ns: 'principals' },
  { field: 'resourceExternalId',  target: 'resourceId',      ns: 'resources' },
  { field: 'principalExternalId', target: 'principalId',     ns: 'principals' },
  { field: 'relatedPrincipalExternalId', target: 'relatedPrincipalId', ns: 'principals' },
  { field: 'contextExternalId',   target: 'contextId',       ns: 'contexts' },
];

// Manager references. The two columns are NOT interchangeable and sit side by
// side on "Contexts", so swapping them produces a link that reads as correct and
// points at the wrong table:
//
//   managerId         → a PRINCIPAL (an account). Self-referential on
//                       "Principals"; on "Contexts" it is the org unit's manager
//                       account (routes/riskScores/list.js joins it to
//                       "Principals".id).
//   managerIdentityId → an IDENTITY (a person). "Identities".managerIdentityId is
//                       the person-level manager (reports/templates/
//                       missing-managers.js reads exactly this pair, one per
//                       level). "Identities" has NO managerId column at all.
//
// Unlike SIMPLE_EXTERNAL_REFS these are resolved only when the target column
// really exists on the table being written. Both names are plausible on any
// person-shaped feed, and resolving one the table cannot store would silently
// drop it (resolveActiveColumns discards a key that is not a column); leaving it
// unresolved keeps it in extendedAttributes, where it is at least visible.
const MANAGER_EXTERNAL_REFS = [
  { field: 'managerExternalId',         target: 'managerId',         ns: 'principals' },
  { field: 'managerIdentityExternalId', target: 'managerIdentityId', ns: 'identities' },
];

// Access-review references (migration 134): a decision's or a reviewer's
// campaign, the account that took a decision, and the account a review request
// went on to. Column-gated like the manager references, so a feed that happens
// to carry one of these names on another entity keeps it as an attribute.
const CERTIFICATION_EXTERNAL_REFS = [
  { field: 'certificationCampaignExternalId', target: 'certificationCampaignId', ns: 'certification-campaigns' },
  { field: 'reviewedByExternalId',      target: 'reviewedByPrincipalId', ns: 'principals' },
  { field: 'actingPrincipalExternalId', target: 'actingPrincipalId', ns: 'principals' },
];

// The references of one record that are resolved only into a column the target
// table actually has (see MANAGER_EXTERNAL_REFS). Mutates `normalized`; returns
// the fields it resolved.
function resolveColumnGatedRefs(rec, normalized, coreSet, sysPrefix) {
  const resolved = [];
  for (const { field, target, ns } of [...MANAGER_EXTERNAL_REFS, ...CERTIFICATION_EXTERNAL_REFS]) {
    if (rec[field] && coreSet.has(target) && !normalized[target]) {
      normalized[target] = deterministicGuid(`${sysPrefix}-${ns}`, String(rec[field]));
      resolved.push(field);
    }
  }
  return resolved;
}

/**
 * Resolve a record's external-ID references to deterministic UUIDs in the same
 * "<sys>-<entity>" namespace the target entity used, so the generated FKs line
 * up with the rows the other endpoints created. Mutates `normalized`.
 *
 * All target column names come from trusted constants (never the record), so the
 * dynamic `normalized[target]` writes can't be remote-property-injected.
 *
 * Returns the names of the fields it resolved. Each is now held by the id column
 * it filled, and the row that id points at holds the external id itself, so the
 * caller leaves them out of extendedAttributes: stored there, the two ids of an
 * assignment were 78 of its 192 bytes (41% of the heap on a 41M-row rig) and
 * were copied into every history snapshot. A field that did not resolve (its
 * target was already set) is not returned, and is kept.
 */
export function resolveExternalRefs(rec, normalized, coreSet, sysPrefix) {
  const resolved = [];
  // A parentExternalId names the record's parent in the SAME entity family, so it
  // must land on whichever parent FK the target table has: a Context's parent is
  // another Context ("<sys>-contexts" → parentContextId); a resource
  // relationship's parent is another Resource ("<sys>-resources" →
  // parentResourceId). Keying off coreSet stops a context tree's parentExternalId
  // mis-resolving to a Resources id (which left the hierarchy unset, surviving
  // only as raw text in extendedAttributes).
  if (rec.parentExternalId) {
    if (coreSet.has('parentContextId') && !normalized.parentContextId) {
      normalized.parentContextId = deterministicGuid(`${sysPrefix}-contexts`, String(rec.parentExternalId));
      resolved.push('parentExternalId');
    } else if (coreSet.has('parentResourceId') && !normalized.parentResourceId) {
      normalized.parentResourceId = deterministicGuid(`${sysPrefix}-resources`, String(rec.parentExternalId));
      resolved.push('parentExternalId');
    }
  }

  for (const { field, target, ns } of SIMPLE_EXTERNAL_REFS) {
    if (rec[field] && !normalized[target]) {
      normalized[target] = deterministicGuid(`${sysPrefix}-${ns}`, String(rec[field]));
      resolved.push(field);
    }
  }

  resolved.push(...resolveColumnGatedRefs(rec, normalized, coreSet, sysPrefix));

  // A context-member's memberId namespace depends on what kind of entity it is.
  if (rec.memberExternalId && !normalized.memberId) {
    const memberNs = { Identity: 'identities', Principal: 'principals', Resource: 'resources' }[rec.memberType];
    if (memberNs) {
      normalized.memberId = deterministicGuid(`${sysPrefix}-${memberNs}`, String(rec.memberExternalId));
      resolved.push('memberExternalId');
    }
  }
  return resolved;
}

// A column that was renamed keeps being accepted under its old name, so a
// crawler that still sends the old name does not silently lose the value to
// extendedAttributes. Column-gated: only a table that has the new column takes
// it. reviewedBy → reviewedByPrincipalId is CertificationDecisions (migration 137),
// requestStatus → requestStateDetail is AssignmentRequests (migration 140).
const RENAMED_COLUMNS = [
  { field: 'reviewedBy', target: 'reviewedByPrincipalId' },
  { field: 'requestStatus', target: 'requestStateDetail' },
];

// Move a value sent under a column's old name to the column. The new name wins
// when both are sent. Mutates `normalized`; returns the old names it took, which
// the caller leaves out of extendedAttributes.
export function applyRenamedColumns(rec, normalized, coreSet) {
  const taken = [];
  for (const { field, target } of RENAMED_COLUMNS) {
    if (!coreSet.has(target) || coreSet.has(field) || !Object.prototype.hasOwnProperty.call(rec, field)) continue;
    if (normalized[target] === undefined) normalized[target] = coerceValue(rec[field]);
    taken.push(field);
  }
  return taken;
}

// Columns whose target type is BYTEA. JSON can't carry binary, so crawlers
// send these base64-encoded and we decode to a Buffer here — node-postgres
// binds a Buffer straight to a bytea parameter. Validation has already
// rejected anything that isn't well-formed base64 (see validation.helpers.js),
// so a value reaching this point is safe to decode.
//
// A name list rather than a schema lookup because normalizeRecords works off
// the table's real columns and never sees the entity schema. Keep in sync with
// the `type: 'base64'` fields in ingest/validation.js.
export const BINARY_COLUMNS = new Set(['photo']);

// Copy every core column present on the record into a fresh normalized object,
// coercing each value. Only property names from the trusted coreSet are written
// (never user-supplied record keys) to avoid remote-property-injection.
function pickCoreColumns(rec, coreSet) {
  const normalized = {};
  for (const key of coreSet) {
    if (Object.prototype.hasOwnProperty.call(rec, key)) {
      const value = coerceValue(rec[key]);
      normalized[key] = (value !== null && BINARY_COLUMNS.has(key))
        ? Buffer.from(String(value), 'base64')
        : value;
    }
  }
  return normalized;
}

// Gather the record's non-core, non-reserved fields for the extendedAttributes JSON.
function collectExtendedFields(rec, coreSet) {
  const extended = new Map();
  for (const [key, value] of Object.entries(rec)) {
    if (!coreSet.has(key) && key !== 'externalId') {
      extended.set(key, value);
    }
  }
  return extended;
}

// Apply deterministic id + external-ref resolution. No-op unless deterministic
// id generation is requested. Mutates `normalized`; returns the reference
// fields it resolved (see resolveExternalRefs).
function applyDeterministicIds(rec, normalized, coreSet, options) {
  const { idGeneration, idPrefix, systemPrefix } = options;
  if (idGeneration !== 'deterministic') return [];

  if (rec.externalId) {
    normalized.id = deterministicGuid(idPrefix, String(rec.externalId));
    normalized.externalId = String(rec.externalId);
  }

  // Resolve external-ID references (parent/child/resource/principal/identity/
  // context/member) to deterministic UUIDs so the generated FKs match the ids
  // the other endpoints created for the same externalId — see resolveExternalRefs.
  // Prefer the explicit systemPrefix the route recovers by stripping the known
  // entity suffix off idPrefix — it survives a system prefix that itself contains
  // hyphens (splitting on the first hyphen would resolve to the wrong namespace,
  // e.g. a ContextMembers_contextId_fkey violation).
  const sysPrefix = systemPrefix || idPrefix.split('-')[0];
  return resolveExternalRefs(rec, normalized, coreSet, sysPrefix);
}

// Interpret an already-present extendedAttributes value as a plain object to
// merge into: parse a legacy raw-string value, pass an object through, else {}.
function existingExtendedObject(value) {
  if (!value) return {};
  if (typeof value === 'string') return tryParseJson(value);
  return value;
}

// Serialize the collected extended fields (merged over any pre-existing
// extendedAttributes) into the normalized record's extendedAttributes string.
function packExtendedAttributes(normalized, extended) {
  if (extended.size > 0) {
    const existing = existingExtendedObject(normalized.extendedAttributes);
    normalized.extendedAttributes = JSON.stringify({ ...existing, ...Object.fromEntries(extended) });
    return;
  }
  if (normalized.extendedAttributes && typeof normalized.extendedAttributes === 'object') {
    normalized.extendedAttributes = JSON.stringify(normalized.extendedAttributes);
  }
}

/**
 * Normalize a batch of records for a given entity type.
 *
 * - Assigns deterministic GUIDs if idGeneration === 'deterministic'
 * - Coerces types (dates to ISO strings)
 * - Packs non-core fields into extendedAttributes JSON
 *
 * @param {object[]} records - Raw records from the API request
 * @param {string[]} coreColumns - Known columns in the target table
 * @param {object} options
 * @param {string} options.idGeneration - 'native' (default) or 'deterministic'
 * @param {string} options.idPrefix - Namespace for deterministic GUIDs
 * @param {string} options.systemPrefix - System-only prefix (no entity suffix) for
 *   cross-entity reference resolution. When omitted, falls back to idPrefix.split('-')[0],
 *   which is wrong whenever the system prefix itself contains a hyphen.
 * @param {number} options.systemId - System ID to set on each record
 * @returns {object[]} Normalized records
 */
// A synced context names its type in the source's words (OrgUnit, Department …);
// its template follows from that when the sender did not say. Only Contexts has
// both columns, so keying off coreSet keeps this out of every other entity.
function deriveContextCategory(normalized, coreSet) {
  if (!coreSet.has('contextCategory') || normalized.contextCategory !== undefined || !normalized.contextType) return;
  const category = categoryForContextType(normalized.contextType);
  if (category) normalized.contextCategory = category;
}

// A person's manager can be sent by the source or derived from their accounts
// (ingest/identityManagers.js), and the derivation must never overwrite the
// first. So whenever a record carries the person-level manager, the marker says
// the source set it; when the source clears it, the marker clears too. Never
// taken from the record: the marker is ours, not the sender's. Only "Identities"
// has the column, so keying off coreSet keeps this out of Contexts, which has a
// managerIdentityId of its own.
function stampManagerIdentitySource(normalized, coreSet) {
  if (!coreSet.has('managerIdentitySource')) return;
  delete normalized.managerIdentitySource;
  if (normalized.managerIdentityId === undefined) return;
  normalized.managerIdentitySource = normalized.managerIdentityId ? 'Source' : null;
}

export function normalizeRecords(records, coreColumns, options = {}) {
  const { idGeneration = 'native', idPrefix = '', systemId, systemPrefix } = options;
  const coreSet = new Set(coreColumns);

  return records.map(rec => {
    const normalized = pickCoreColumns(rec, coreSet);
    const extended = collectExtendedFields(rec, coreSet);
    for (const field of applyRenamedColumns(rec, normalized, coreSet)) extended.delete(field);

    const resolved = applyDeterministicIds(rec, normalized, coreSet, { idGeneration, idPrefix, systemPrefix });
    for (const field of resolved) extended.delete(field);

    // Set systemId if provided, the record doesn't override it, AND the table has the column
    if (systemId !== undefined && normalized.systemId === undefined && coreSet.has('systemId')) {
      normalized.systemId = systemId;
    }

    deriveContextCategory(normalized, coreSet);
    stampManagerIdentitySource(normalized, coreSet);
    packExtendedAttributes(normalized, extended);

    return normalized;
  });
}

// Per-record bounds on extendedAttributes (SEC-2026-09 L-16). Every distinct key a
// crawler stores becomes a candidate filter column, and column discovery scans
// them, so an unbounded key set makes every column-list request expensive. The
// limits sit far above any shipped crawler: the widest records are Entra users
// with a few dozen selected directory extensions and Entra directory roles whose
// action list is tens of KB.
export const EXT_ATTR_MAX_KEYS = 500;
export const EXT_ATTR_MAX_CHARS = 512 * 1024;

// The first record whose packed extendedAttributes exceeds the bounds, as an
// error string, or null. Runs on NORMALIZED records (extendedAttributes is the
// JSON string normalizeRecords produced). Pure.
export function extendedAttributesBoundsError(normalized, maxKeys = EXT_ATTR_MAX_KEYS, maxChars = EXT_ATTR_MAX_CHARS) {
  for (let i = 0; i < normalized.length; i++) {
    const packed = normalized[i].extendedAttributes;
    if (typeof packed !== 'string') continue;
    if (packed.length > maxChars) return `Record ${i}: extendedAttributes exceeds ${maxChars} characters`;
    const parsed = tryParseJson(packed);
    const keyCount = parsed && typeof parsed === 'object' ? Object.keys(parsed).length : 0;
    if (keyCount > maxKeys) return `Record ${i}: extendedAttributes has more than ${maxKeys} keys`;
  }
  return null;
}

export function coerceValue(value) {
  if (value === null || value === undefined) return null;
  // Empty strings → null. Postgres rejects '' for typed columns (uuid,
  // timestamptz, integer, boolean). Treating them as null is always safe and
  // matches the intent of "this field was not supplied".
  if (value === '') return null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'object' && !(value instanceof Date)) return JSON.stringify(value);
  return value;
}

function tryParseJson(str) {
  try { return JSON.parse(str); } catch { return {}; }
}

/**
 * Validate that a string is a valid UUID.
 */
export function isValidUuid(str) {
  return typeof str === 'string' && UUID_RE.test(str);
}
