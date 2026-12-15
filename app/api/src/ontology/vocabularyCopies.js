// The guard net over the hand-kept copies of the closed vocabularies (#1886,
// slice 1b of #1695).
//
// Six value lists are closed: principalType, assignmentType, assignment origin,
// resource relationshipType, principal relationshipType and context
// relationshipType. Until slices 2, 3 and 4 make every consumer DERIVE them,
// copies of those lists sit in crawlers, wizards, SQL fragments, JSON Schema
// enums and developer documentation. This module is the register of those
// copies plus the extractors that read them, so the guard tests can fail —
// naming the file — the moment one disagrees with the vocabulary.
//
// What it is NOT: a second copy of the vocabularies. The values come from
// src/ingest/validation.js, the code the ingest enforces (and which
// `npm run ontology:check` already compares with /ontology/core.ttl). When
// slice 1a (#1885) makes validation.js read the JSON vocabulary files, this
// module compares every copy with that JSON transitively, unchanged.
//
// Lifecycle: every entry names the slice that DELETES it. A converted site is
// removed from the inventory by the slice that converts it, and the slice that
// empties the inventory deletes the guard test with it (the test fails on an
// empty inventory, so an empty register cannot sit here looking like coverage).

import { readFileSync } from 'fs';
import { join } from 'path';
import { repoRoot } from '../lib/repoRoot.js';
import {
  PRINCIPAL_TYPES,
  ASSIGNMENT_TYPES,
  ASSIGNMENT_ORIGINS,
  RELATIONSHIP_TYPES,
  PRINCIPAL_RELATIONSHIP_TYPES,
  CONTEXT_RELATIONSHIP_TYPES,
} from '../ingest/validation.js';

/** The closed lists this slice guards, and where their one declaration lives. */
export const VOCABULARIES = {
  principalType: { values: PRINCIPAL_TYPES, source: 'src/ingest/validation.js → PRINCIPAL_TYPES' },
  assignmentType: { values: ASSIGNMENT_TYPES, source: 'src/ingest/validation.js → ASSIGNMENT_TYPES' },
  assignmentOrigin: { values: ASSIGNMENT_ORIGINS, source: 'src/ingest/validation.js → ASSIGNMENT_ORIGINS' },
  relationshipType: { values: RELATIONSHIP_TYPES, source: 'src/ingest/validation.js → RELATIONSHIP_TYPES' },
  principalRelationshipType: { values: PRINCIPAL_RELATIONSHIP_TYPES, source: 'src/ingest/validation.js → PRINCIPAL_RELATIONSHIP_TYPES' },
  contextRelationshipType: { values: CONTEXT_RELATIONSHIP_TYPES, source: 'src/ingest/validation.js → CONTEXT_RELATIONSHIP_TYPES' },
};

// ─── Extractors ───────────────────────────────────────────────────────────────
//
// Each takes the file's text and the entry's `marker` regex and returns the
// values the site declares, or null when it could not read them. null is never
// "nothing to see": the guard turns it into a named failure, because a site the
// extractor silently skips is a copy nobody is guarding.
//
// Shared rule for the bracket-scanning extractors: the marker must end
// immediately BEFORE the list's opening bracket, so the same code reads a
// PowerShell `@(…)`, a JavaScript `[…]`, a `new Set([…])`, a JSON Schema
// `"enum": […]` and a SQL `IN (…)`.

const QUOTED = /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g;
const BACKTICKED = /`([^`]+)`/g;

/** The text inside the first balanced bracket group at or after `from`. */
export function bracketedGroup(text, from) {
  const offset = text.slice(from).search(/[[(]/);
  if (offset < 0) return null;
  const start = from + offset;
  const open = text[start];
  const close = open === '[' ? ']' : ')';
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === open) depth++;
    else if (text[i] === close && --depth === 0) return text.slice(start + 1, i);
  }
  return null;
}

/** Every capture of `token` inside the bracket group the marker points at. */
function listAfter(text, marker, token) {
  const m = marker.exec(text);
  if (!m) return null;
  const group = bracketedGroup(text, m.index + m[0].length);
  if (group === null) return null;
  const values = [...group.matchAll(token)].map(t => t.slice(1).find(v => v !== undefined));
  return values.length ? values : null;
}

/** `@('A', 'B')`, `['A', 'B']`, `IN ('A', 'B')`, `"enum": ["A", "B"]`. */
export const quotedList = (text, marker) => listAfter(text, marker, QUOTED);

/** A markdown list of `` `A` ``, `` `B` `` inside brackets — a doc bullet's parenthesis. */
export const backtickedList = (text, marker) => listAfter(text, marker, BACKTICKED);

/**
 * A prose run of `` `A` / `B` / `C` `` directly after the marker, with nothing
 * but separators between the items. Stops at the first word, so the sentence
 * that follows the run is not read as part of it.
 */
export function backtickedRun(text, marker) {
  const m = marker.exec(text);
  if (!m) return null;
  // Token, separator, token — walked one step at a time rather than as one
  // nested-quantifier regex, which is where this shape turns into a ReDoS.
  let rest = text.slice(m.index + m[0].length);
  const values = [];
  for (;;) {
    const token = /^`([^`]+)`/.exec(rest);
    if (!token) break;
    values.push(token[1]);
    rest = rest.slice(token[0].length);
    const separator = /^\s*(?:\/|,|and|or)\s*/.exec(rest);
    if (!separator) break;
    rest = rest.slice(separator[0].length);
  }
  return values.length ? values : null;
}

/**
 * The first column of the first markdown table after the marker, each cell read
 * as a single `` `value` ``. The header row and its `|---|` rule are skipped;
 * a cell with no backticked value ends the read (tables in these docs put the
 * value first and the prose second).
 */
export function markdownTableColumn(text, marker) {
  const m = marker.exec(text);
  if (!m) return null;
  const lines = text.slice(m.index + m[0].length).split('\n');
  const start = lines.findIndex(l => l.trimStart().startsWith('|'));
  if (start < 0) return null;
  const values = [];
  for (const line of lines.slice(start)) {
    const trimmed = line.trimStart();
    if (!trimmed.startsWith('|')) break;
    // A line starting with '|' always splits into at least two parts, so the
    // first cell is a string even for a bare '|'.
    const value = BACKTICKED.exec(trimmed.split('|')[1]);
    BACKTICKED.lastIndex = 0;
    if (value) values.push(value[1]);
  }
  return values.length ? values : null;
}

export const EXTRACTORS = { quotedList, backtickedList, backtickedRun, markdownTableColumn };

// ─── The inventory ────────────────────────────────────────────────────────────
//
// classification:
//   'full-copy' — the site restates the whole vocabulary; it must EQUAL it.
//   'subset'    — the site deliberately names only some values (D4); it must be
//                 CONTAINED IN the vocabulary.
//   'no-vocabulary' — a hand-written list with no source of truth to compare
//                 against yet. Only the parse is guarded, so the site is
//                 visible here instead of silently unguarded (P1).

/** Copies in code: crawlers, wizards, SQL fragments and JSON Schema enums. */
export const COPY_SITES = [
  // principalType — full copies.
  {
    file: 'tools/crawlers/csv/CSVCrawler.Transform.ps1',
    vocabulary: 'principalType', classification: 'full-copy', convertingSlice: '#1888',
    extractor: 'quotedList', marker: /\$validTypes\s*=\s*/,
    note: 'the CSV crawler falls back to User for anything not in this list — the #1695 incident itself',
  },
  {
    file: 'tools/crawlers/mssql/SqlCrawler.Functions.ps1',
    vocabulary: 'principalType', classification: 'full-copy', convertingSlice: '#1888',
    extractor: 'quotedList', marker: /\$script:SqlPrincipalTypes\s*=\s*/,
  },
  {
    file: 'tools/crawlers/mssql/wizardLogic.js',
    vocabulary: 'principalType', classification: 'full-copy', convertingSlice: '#1887',
    extractor: 'quotedList', marker: /export const PRINCIPAL_TYPES\s*=\s*/,
  },
  {
    file: 'tools/crawlers/midpoint/ConfigWizard.jsx',
    vocabulary: 'principalType', classification: 'full-copy', convertingSlice: '#1887',
    extractor: 'quotedList', marker: /const PRINCIPAL_TYPE_OPTIONS\s*=\s*/,
  },
  {
    file: 'tools/crawlers/scim/ConfigWizard.jsx',
    vocabulary: 'principalType', classification: 'full-copy', convertingSlice: '#1887',
    extractor: 'quotedList', marker: /const PRINCIPAL_TYPE_OPTIONS\s*=\s*/,
  },
  {
    file: 'tools/crawlers/midpoint/crawler.json',
    vocabulary: 'principalType', classification: 'full-copy', convertingSlice: '#1885',
    extractor: 'quotedList', marker: /"principalType":\s*\{\s*"type":\s*"string",\s*"enum":\s*/,
    note: 'a JSON Schema enum — guarded while it is still a literal, replaced by $vocab in slice 1a',
  },
  {
    file: 'tools/crawlers/scim/crawler.json',
    vocabulary: 'principalType', classification: 'full-copy', convertingSlice: '#1885',
    extractor: 'quotedList', marker: /"principalType":\s*\{\s*"type":\s*"string",\s*"enum":\s*/,
    note: 'a JSON Schema enum — guarded while it is still a literal, replaced by $vocab in slice 1a',
  },

  // principalType — deliberate subsets (D4: containment only).
  {
    file: 'app/api/src/accountlinking/orphanQuery.js',
    vocabulary: 'principalType', classification: 'subset', convertingSlice: '#1887',
    extractor: 'quotedList', marker: /export const NON_HUMAN_PRINCIPAL_TYPES\s*=\s*/,
    note: 'the account classes that are never orphans. NOTE (P3): containment does NOT catch the missing '
      + 'WorkloadIdentity this slice cites as motivation — that closes in #1887, when the list derives from '
      + 'a semantic flag on the vocabulary instead of being named here',
  },
  {
    file: 'app/ui/src/components/accessGraph/accessGraphPresentation.js',
    vocabulary: 'principalType', classification: 'subset', convertingSlice: '#1887',
    extractor: 'quotedList', marker: /const NON_HUMAN\s*=\s*new Set\s*/,
    note: 'the graph\'s non-human chip. NOTE (P3): disagrees with orphanQuery.js over MachineAccount vs '
      + 'WorkloadIdentity; both become one derived list in #1887',
  },
  {
    file: 'tools/crawlers/entra-id/crawler.json',
    vocabulary: 'principalType', classification: 'subset', convertingSlice: '#1888',
    extractor: 'quotedList', marker: /"principalTypes":\s*/,
    note: 'the manifest\'s emits block — also compared with the ontology by npm run ontology:check',
  },
  {
    file: 'tools/crawlers/azure-rm/AzureRMCrawler.Phases.ps1',
    vocabulary: 'principalType', classification: 'subset', convertingSlice: '#1888',
    extractor: 'quotedList', marker: /\$pType -in\s*/,
    note: 'the two classes Azure RM stubs a principal for',
  },
  {
    file: 'tools/crawlers/omada/OmadaCrawler.Functions.ps1',
    vocabulary: 'principalType', classification: 'subset', convertingSlice: '#1888',
    extractor: 'quotedList', marker: /\$BuiltIn\s*=\s*/,
    note: 'the types Omada always sends a batch for, so a type that emptied is reconciled',
  },
  {
    file: 'tools/crawlers/scim/ScimCrawler.Phases.ps1',
    vocabulary: 'principalType', classification: 'subset', convertingSlice: '#1888',
    extractor: 'quotedList', marker: /\[string\[\]\]\$Buckets\s*=\s*/,
    note: 'the default bucket a SCIM user lands in when no mapping says otherwise',
  },

  // assignmentType — full copies.
  {
    file: 'app/api/src/ingest/assignmentTypes.guard.test.js',
    vocabulary: 'assignmentType', classification: 'full-copy', convertingSlice: '#1887',
    extractor: 'quotedList', marker: /const ALLOWED\s*=\s*/,
    note: 'the hard-rule guard derives RETIRED from this list, so a vocabulary change has to reach it',
  },
  {
    file: 'app/api/src/auth/ownerAccess/tiers.js',
    vocabulary: 'assignmentType', classification: 'full-copy', convertingSlice: '#1887',
    extractor: 'quotedList', marker: /"assignmentType" IN\s*/,
  },
  {
    file: 'app/api/src/contexts/teamOverview.js',
    vocabulary: 'assignmentType', classification: 'full-copy', convertingSlice: '#1887',
    extractor: 'quotedList', marker: /"assignmentType" IN\s*/,
  },
  {
    file: 'app/api/src/contexts/workbench/investigationDraft.js',
    vocabulary: 'assignmentType', classification: 'full-copy', convertingSlice: '#1887',
    extractor: 'quotedList', marker: /export const ACCESS_TYPES\s*=\s*Object\.freeze\s*/,
  },
  {
    file: 'app/api/src/nlreports/catalog.js',
    vocabulary: 'assignmentType', classification: 'full-copy', convertingSlice: '#1887',
    extractor: 'quotedList', marker: /assignmentType:\s*`SELECT unnest\(ARRAY/,
    note: 'grounds the report prompt — a missing value makes a question about it unanswerable',
  },
  {
    file: 'app/api/src/routes/identities/detail.js',
    vocabulary: 'assignmentType', classification: 'full-copy', convertingSlice: '#1887',
    extractor: 'quotedList', marker: /const ALLOWED\s*=\s*/,
  },
  {
    file: 'app/ui/src/components/workbench/workbench.save.js',
    vocabulary: 'assignmentType', classification: 'full-copy', convertingSlice: '#1887',
    extractor: 'quotedList', marker: /const ACCESS_TYPES\s*=\s*new Set\s*/,
  },
  {
    file: 'tools/crawlers/mssql/wizardLogic.js',
    vocabulary: 'assignmentType', classification: 'full-copy', convertingSlice: '#1887',
    extractor: 'quotedList', marker: /export const ASSIGNMENT_TYPES\s*=\s*/,
  },
  {
    file: 'tools/crawlers/mssql/SqlCrawler.Functions.ps1',
    vocabulary: 'assignmentType', classification: 'full-copy', convertingSlice: '#1888',
    extractor: 'quotedList', marker: /\$script:SqlAssignTypes\s*=\s*/,
  },
  {
    file: 'test/demo-dataset/parts/DemoState.ps1',
    vocabulary: 'assignmentType', classification: 'full-copy', convertingSlice: '#1888',
    extractor: 'quotedList', marker: /function Add-DemoAssignment[\s\S]*?ValidateSet/,
  },
  {
    file: 'test/demo-dataset/parts/DemoRealismAccess.ps1',
    vocabulary: 'assignmentType', classification: 'full-copy', convertingSlice: '#1888',
    extractor: 'quotedList', marker: /function Add-DemoRealismMember[\s\S]*?ValidateSet/,
  },
  {
    file: 'test/unit/CrawlerTransformOutputShape.Tests.ps1',
    vocabulary: 'assignmentType', classification: 'full-copy', convertingSlice: '#1888',
    extractor: 'quotedList', marker: /\$script:LEGAL_ASSIGNMENT\s*=\s*/,
  },

  // assignmentType — deliberate subsets.
  {
    file: 'test/load-test/Generate-LoadTestData.ps1',
    vocabulary: 'assignmentType', classification: 'subset', convertingSlice: '#1888',
    extractor: 'quotedList', marker: /\$assignmentTypes\s*=\s*/,
    note: 'a weighted pool, so values repeat; containment is the only thing to assert',
  },

  // relationshipType — the SQL connector deliberately offers two of them.
  {
    file: 'tools/crawlers/mssql/wizardLogic.js',
    vocabulary: 'relationshipType', classification: 'subset', convertingSlice: '#1887',
    extractor: 'quotedList', marker: /export const RELATIONSHIP_TYPES\s*=\s*/,
  },
  {
    file: 'tools/crawlers/mssql/SqlCrawler.Functions.ps1',
    vocabulary: 'relationshipType', classification: 'subset', convertingSlice: '#1888',
    extractor: 'quotedList', marker: /\$script:SqlRelTypes\s*=\s*/,
  },
  {
    file: 'test/demo-dataset/parts/DemoState.ps1',
    vocabulary: 'relationshipType', classification: 'full-copy', convertingSlice: '#1888',
    extractor: 'quotedList', marker: /function Add-DemoRelationship[\s\S]*?ValidateSet/,
  },
  {
    file: 'test/load-test/Generate-LoadTestData.ps1',
    vocabulary: 'relationshipType', classification: 'subset', convertingSlice: '#1888',
    extractor: 'quotedList', marker: /\$relationshipTypes\s*=\s*/,
    note: 'a weighted pool, so values repeat',
  },

  // principalRelationshipType — deliberate subset.
  {
    file: 'tools/crawlers/entra-id/EntraIDCrawler.PrincipalRelationships.ps1',
    vocabulary: 'principalRelationshipType', classification: 'subset', convertingSlice: '#1888',
    extractor: 'quotedList', marker: /\[ValidateSet/,
    note: 'Entra states Owner and Sponsor; SyncedFrom is derived by the synced-accounts post-crawl job',
  },
];

/** Hand-written type lists in the developer documentation (D10). */
export const DOC_SITES = [
  {
    file: 'tools/crawlers/CLAUDE.md',
    vocabulary: 'principalType', classification: 'full-copy', convertingSlice: '#1888',
    extractor: 'markdownTableColumn', marker: /\*\*`Principals\.principalType`\*\*/,
    note: 'the table every crawler author reads before choosing a value',
  },
  {
    file: 'CLAUDE.md',
    vocabulary: 'principalType', classification: 'full-copy', convertingSlice: '#1888',
    extractor: 'backtickedList', marker: /\*\*Principals\*\* — Accounts from any system with `principalType`/,
  },
  {
    file: 'CLAUDE.md',
    vocabulary: 'principalRelationshipType', classification: 'full-copy', convertingSlice: '#1888',
    extractor: 'backtickedList', marker: /\*\*PrincipalRelationships\*\* — Account-to-account responsibility links with `relationshipType`/,
  },
  {
    file: 'CLAUDE.md',
    vocabulary: 'principalRelationshipType', classification: 'full-copy', convertingSlice: '#1888',
    extractor: 'backtickedRun', marker: /All live in `ResourceRelationships`; account-to-account /,
  },
  {
    file: 'tools/crawlers/CLAUDE.md',
    vocabulary: null, classification: 'no-vocabulary', convertingSlice: 'an identityType column ships',
    extractor: 'markdownTableColumn', marker: /\*\*`Identities\.identityType`\*\*/,
    note: 'P1: there is no identityType column, no exported list and no ia:identityType, so there is nothing '
      + 'to compare the rows with. Listed so the table is visibly unguarded rather than silently skipped; it '
      + 'becomes a full copy the day the column lands',
  },
];

// ─── The vocabulary copies that live in the schema (D8′) ─────────────────────
//
// A `col IN (…)` CHECK constraint is a copy of a vocabulary too, and the only
// one a code change cannot fix: it takes a migration. These are the columns that
// ALREADY have one — this slice adds none, and none should be added for a column
// that has none (an open vocabulary stays open). The comparison runs against a
// real migrated database in contract-tests/vocabularyChecks.contract.test.js.

export const CHECK_SITES = [
  {
    table: 'ResourceAssignments', column: 'assignmentType', vocabulary: 'assignmentType',
    migration: '054_value_guard_constraints.sql',
  },
  {
    table: 'ResourceAssignments', column: 'origin', vocabulary: 'assignmentOrigin',
    migration: '082_assignment_origin.sql',
  },
  {
    table: 'ContextRelationships', column: 'relationshipType', vocabulary: 'contextRelationshipType',
    migration: '105_context_repairs.sql',
  },
  {
    table: 'PrincipalRelationships', column: 'relationshipType', vocabulary: 'principalRelationshipType',
    migration: '127_principal_relationship_synced_from.sql',
  },
];

/**
 * Columns that hold a closed vocabulary and deliberately have NO CHECK. Having
 * none is fine — the ingest enforces the list — so these are the explicit
 * "no CHECK: fine" cases, asserted rather than skipped.
 */
export const UNCHECKED_COLUMNS = [
  {
    table: 'ResourceRelationships', column: 'relationshipType', vocabulary: 'relationshipType',
    reason: 'resource relationships were never constrained in the schema; ingest validation is the gate, and '
      + 'this slice adds no CHECK constraints',
  },
];

/**
 * How a column's CHECK disagrees with its vocabulary, or '' when it agrees —
 * including when there is no CHECK at all (`values === null`), which is a legal
 * state, not a skipped one.
 *
 * @param site   one CHECK_SITES entry
 * @param values the constraint's IN-list, or null when the column has no CHECK
 */
export function compareCheck(site, values) {
  if (values === null) return '';
  const expected = VOCABULARIES[site.vocabulary].values;
  const onlyInCheck = values.filter(v => !expected.includes(v));
  const onlyInVocabulary = expected.filter(v => !values.includes(v));
  if (!onlyInCheck.length && !onlyInVocabulary.length) return '';
  return [
    `${site.table}.${site.column}: the CHECK constraint admits [${values.join(', ')}], the ${site.vocabulary} vocabulary is [${expected.join(', ')}].`,
    onlyInCheck.length ? `  only in the CHECK: ${onlyInCheck.join(', ')}` : '',
    onlyInVocabulary.length ? `  only in the vocabulary: ${onlyInVocabulary.join(', ')}` : '',
    `  A MIGRATION MUST BE WRITTEN: add a new file under app/api/src/db/migrations/ that drops and recreates this`,
    `  constraint with the vocabulary's values (the one in force came from ${site.migration}). Editing`,
    `  ${VOCABULARIES[site.vocabulary].source} alone does not change a deployed database.`,
  ].filter(Boolean).join('\n');
}

// ─── Reading and comparing a site ─────────────────────────────────────────────

const readRepoFile = (file) => readFileSync(join(repoRoot(), file), 'utf8').replace(/\r\n/g, '\n');

/** A stable name for one entry — a file can hold a copy of more than one vocabulary. */
export const siteName = (entry) => `${entry.file} (${entry.vocabulary ?? 'no vocabulary'}, ${entry.extractor})`;

/**
 * The values one site declares: `{ values }`, or `{ error }` naming the file and
 * what went wrong. Never an empty success — a site that reads as nothing is a
 * site nobody is guarding.
 *
 * @param entry one COPY_SITES / DOC_SITES entry
 * @param read  file reader, injected by the tests that simulate a drifted site
 */
export function siteValues(entry, read = readRepoFile) {
  let text;
  try {
    text = read(entry.file);
  } catch (err) {
    return { error: `${entry.file}: could not be read (${err.code ?? err.message}). Either restore it or delete its entry from COPY_SITES/DOC_SITES in src/ontology/vocabularyCopies.js.` };
  }
  const extractor = EXTRACTORS[entry.extractor];
  if (!extractor) return { error: `${entry.file}: unknown extractor "${entry.extractor}" in src/ontology/vocabularyCopies.js.` };
  // The marker is used as-is: the inventory guard requires a non-global regex,
  // so no lastIndex travels from one site's read to the next.
  const values = extractor(text, entry.marker);
  if (!values) {
    return { error: `${entry.file}: could not parse the ${entry.vocabulary ?? 'type'} list here — the ${entry.extractor} extractor found nothing for ${entry.marker}. The copy may have been reshaped or converted; update its marker in src/ontology/vocabularyCopies.js, or delete the entry if the site now derives the vocabulary.` };
  }
  return { values };
}

/**
 * How the site's values disagree with its vocabulary, or '' when they agree.
 * Equality for a full copy, containment for a deliberate subset (D4).
 */
export function compareValues(entry, values) {
  if (entry.classification === 'no-vocabulary') return '';
  const expected = VOCABULARIES[entry.vocabulary].values;
  const found = [...new Set(values)];
  const extra = found.filter(v => !expected.includes(v));
  const missing = entry.classification === 'full-copy' ? expected.filter(v => !found.includes(v)) : [];
  if (!extra.length && !missing.length) return '';
  const what = entry.classification === 'full-copy'
    ? `is a full copy of the ${entry.vocabulary} vocabulary and must list exactly its values`
    : `is a deliberate subset of the ${entry.vocabulary} vocabulary and must only list values it contains`;
  return [
    `${entry.file}: ${what}.`,
    missing.length ? `  missing: ${missing.join(', ')}` : '',
    extra.length ? `  not in the vocabulary: ${extra.join(', ')}` : '',
    `  the vocabulary (${VOCABULARIES[entry.vocabulary].source}): ${expected.join(', ')}`,
  ].filter(Boolean).join('\n');
}

/** '' when the site is fine, otherwise the failure to report for it. */
export function checkSite(entry, read = readRepoFile) {
  const { values, error } = siteValues(entry, read);
  return error || compareValues(entry, values);
}
