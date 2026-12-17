// Context upload — the best guess of how to arrange the units, pure.
//
//   guessArrange(profile, mapping) → { levels, factColumns, unitKind }
//
// A project or customer list often says whether each row is still going
// ("Status": Active, On hold, Closed, Cancelled) and who it belongs to ("Owning
// department"). Those columns make the tree: first the status, folded into
// Active and Finished when the values say which is which, then the department.
// The same columns, with the dates, are the details shown on each unit.
//
// Only for a list of organisational units without a parent column of its own: a
// list that already says its hierarchy keeps it. The analyst can change all of
// it in the wizard.
//
// What the units are (unitKind, contexts/unitKinds.js) is guessed too: a list
// named for projects or programmes is one; so is a list with a status and a
// date column (work that starts and ends); anything else is "Other units".

import { says } from './guess.js';
import { DEFAULT_UPLOAD_UNIT_KIND } from '../unitKinds.js';
import { MAX_LEVELS } from './levels.js';

const STATUS_WORDS = new Set(['status', 'state', 'stage', 'fase', 'phase', 'toestand', 'staat']);
const DEPARTMENT_WORDS = new Set(['department', 'departement', 'afdeling', 'dept', 'division', 'divisie',
  'directie', 'businessunit', 'bu', 'domein', 'domain']);
const FINISHED_VALUES = new Set(['closed', 'cancelled', 'canceled', 'finished', 'done', 'completed', 'complete',
  'afgerond', 'gesloten', 'geannuleerd', 'gestopt', 'stopped', 'archived', 'gearchiveerd', 'retired', 'inactive',
  'inactief', 'ended', 'beeindigd', 'beëindigd', 'opgeheven', 'decommissioned', 'uitgefaseerd']);

export const FINISHED = 'Finished';
export const ACTIVE = 'Active';
const MAX_GROUPS = 30;
const MAX_STATUS_VALUES = 12;
const MAX_FACT_GUESS = 6;

const isFinished = (value) => FINISHED_VALUES.has(value.trim().toLowerCase());

// A column a level can use: text the file repeats, with a handful of values.
const groupable = (c, max) => Array.isArray(c.values) && c.values.length >= 2 && c.values.length <= max
  && (c.shape === 'text' || c.shape === 'lookup');

/** Fold the statuses into Active and Finished — only when some value is a finished one. */
export function statusGroups(values) {
  const names = (values ?? []).map(v => v.value);
  if (!names.some(isFinished)) return null;
  return Object.fromEntries(names.map(v => [v, isFinished(v) ? FINISHED : ACTIVE]));
}

// Projects or programmes by the list's name, else by a status and a date column.
export function guessUnitKind(profile, mapping) {
  if (mapping?.template !== 'OrganizationalUnit') return undefined;
  const name = String(mapping.listName ?? '');
  if (/programm/i.test(name)) return 'Program';
  if (/project/i.test(name)) return 'Project';
  const free = new Set(mapping.attributeColumns ?? []);
  const cols = (Array.isArray(profile) ? profile : []).filter(c => free.has(c.name));
  const work = cols.some(c => says(c.name, STATUS_WORDS)) && cols.some(c => c.shape === 'date');
  return work ? 'Project' : DEFAULT_UPLOAD_UNIT_KIND;
}

export function guessArrange(profile, mapping) {
  const unitKind = guessUnitKind(profile, mapping);
  const none = { levels: [], factColumns: [], ...(unitKind ? { unitKind } : {}) };
  if (mapping?.template !== 'OrganizationalUnit' || mapping.parentColumn) return none;
  const free = new Set(mapping.attributeColumns ?? []);
  const cols = (Array.isArray(profile) ? profile : []).filter(c => free.has(c.name));
  // The first status column, by header order: "Status" before "Phase".
  const status = cols.find(c => says(c.name, STATUS_WORDS) && groupable(c, MAX_STATUS_VALUES));
  const department = cols.find(c => c !== status && says(c.name, DEPARTMENT_WORDS) && groupable(c, MAX_GROUPS));
  const levels = [
    status && { column: status.name, groups: statusGroups(status.values) },
    department && { column: department.name, groups: null },
  ].filter(Boolean).slice(0, MAX_LEVELS);
  const dates = cols.filter(c => c.shape === 'date');
  const factColumns = [status, ...dates, department].filter(Boolean).map(c => c.name).slice(0, MAX_FACT_GUESS);
  return { levels, factColumns, unitKind };
}
