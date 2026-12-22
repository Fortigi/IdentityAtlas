/**
 * Transitional inventory of hand-kept copies of the closed vocabularies (#1695).
 *
 * Slice 1a moved every closed value list into one editable JSON file under
 * tools/crawlers/shared/vocabularies/. It did not convert the copies that were
 * already scattered through the crawlers, the API, the UI and the fixtures.
 * Until slices #1887 and #1888 convert them, this file lists every one of
 * them so a value added to a vocabulary produces one CI failure per copy that
 * still disagrees, each naming the file to change. (Slice #1889 converted the
 * hand-kept context-type maps outright — a registry read by both the API and
 * the UI, guarded against the vocabulary and the ontology — so it left no entry
 * behind here.)
 *
 * It guards; it converts nothing. Each entry names the slice that deletes it;
 * the converting slice removes its own entries, and the slice that removes the
 * last one deletes this file and its two guard tests (an empty inventory fails).
 *
 * Classifications (D4):
 *   equality          — a full copy: it must hold exactly the vocabulary.
 *   subset            — a deliberately narrower list: it must be contained in
 *                       the vocabulary, never equal to it.
 *   guarded-elsewhere — already guarded by a test outside this inventory; the
 *                       entry pins the pointer so it cannot rot silently.
 *   no-vocabulary     — a documented list with nothing to compare against yet;
 *                       visible here instead of silently skipped.
 *
 * A site the extractors cannot read is NEVER skipped: siteValues() throws,
 * naming the file. Rewriting a literal into a shape the anchor misses therefore
 * fails loudly rather than quietly dropping the site out of the guard net.
 */

import { readFileSync } from 'fs';
import { join } from 'path';
import { repoRoot } from '../lib/repoRoot.js';

export const CLASSIFICATIONS = ['equality', 'subset', 'guarded-elsewhere', 'no-vocabulary'];

/** Single-quoted or double-quoted tokens inside a captured list body. */
function quotedIn(body) {
  return [...body.matchAll(/'([^']*)'|"([^"]*)"/g)].map(m => m[1] ?? m[2]).filter(Boolean);
}

/** The property names of a captured object-literal body (`{ Direct: 0, … }`). */
function keysIn(body) {
  return [...body.matchAll(/([A-Za-z][A-Za-z0-9_]*)\s*:/g)].map(m => m[1]);
}

/** The backticked tokens of a captured prose fragment (`` `User`, `ServicePrincipal` ``). */
function backtickedIn(body) {
  return [...body.matchAll(/`([^`]+)`/g)].map(m => m[1]);
}

/**
 * The first-cell value of every data row of the FIRST Markdown table in a
 * captured fragment. The anchor captures everything after the heading (one
 * greedy quantifier, so no backtracking); the table's own extent is found here
 * instead: it starts at the first `|` line and ends at the first line that is
 * not one, which is also what keeps a later table in the same file out.
 */
function tableRowsIn(body) {
  const values = [];
  let started = false;
  for (const row of body.split('\n')) {
    if (!row.startsWith('|')) {
      if (started) break;
      continue;
    }
    started = true;
    const cell = /^\|\s*`([^`]+)`/.exec(row);
    if (cell) values.push(cell[1]);
  }
  return values;
}

const TOKEN_READERS = { quoted: quotedIn, keys: keysIn, backticked: backtickedIn, tableRows: tableRowsIn };

const lineOf = (text, index) => text.slice(0, index).split('\n').length;

/**
 * The values one site currently holds, with the line they sit on.
 * Throws — naming the file — when the file cannot be read, the anchor matches
 * nothing, or the match holds no values.
 */
export function siteValues(site, read = readFileSync) {
  let text;
  try {
    text = read(join(repoRoot(), site.file), 'utf8');
  } catch (e) {
    throw new Error(`${site.file}: could not parse — the file could not be read (${e.message}). It was moved or renamed; update its entry in src/ontology/vocabularyCopies.js.`, { cause: e });
  }
  const m = site.anchor.exec(text);
  if (!m) {
    throw new Error(`${site.file}: could not parse — ${site.what} no longer matches the inventory's anchor. The literal was rewritten or moved; update its entry in src/ontology/vocabularyCopies.js so the copy stays guarded.`);
  }
  const values = TOKEN_READERS[site.tokens ?? 'quoted'](m[1]);
  if (values.length === 0) {
    throw new Error(`${site.file}:${lineOf(text, m.index)}: could not parse — ${site.what} matched the anchor but holds no readable values. Update its entry in src/ontology/vocabularyCopies.js.`);
  }
  return { values, line: lineOf(text, m.index) };
}

/**
 * The drift of one site against its vocabulary, as a message naming the file —
 * or null when it agrees. `equality` must hold exactly the vocabulary;
 * `subset` must only be contained in it (D4).
 */
export function driftOf(site, found, vocabularyValues) {
  const extra = found.values.filter(v => !vocabularyValues.includes(v));
  const at = `${site.file}:${found.line}`;
  const fix = `Fix the copy (converted by ${site.convertingSlice}).`;
  if (site.classification === 'subset') {
    return extra.length === 0 ? null
      : `${at} — ${site.what} holds [${extra.join(', ')}], which "${site.vocabulary}" does not list. A deliberate subset must stay contained in the vocabulary. ${fix}`;
  }
  const missing = vocabularyValues.filter(v => !found.values.includes(v));
  if (missing.length === 0 && extra.length === 0) return null;
  const parts = [missing.length ? `missing [${missing.join(', ')}]` : '', extra.length ? `holds unknown [${extra.join(', ')}]` : ''].filter(Boolean);
  return `${at} — ${site.what} is a full copy of "${site.vocabulary}" and ${parts.join(' and ')}. ${fix}`;
}

// ── principalType ───────────────────────────────────────────────────────────
const PRINCIPAL_COPIES = [
  {
    file: 'tools/crawlers/mssql/SqlCrawler.Functions.ps1',
    what: '$script:SqlPrincipalTypes',
    anchor: /\$script:SqlPrincipalTypes\s*=\s*@\(([^)]*)\)/,
    classification: 'equality',
    convertingSlice: '#1888',
  },
  {
    file: 'tools/crawlers/mssql/wizardLogic.js',
    what: 'PRINCIPAL_TYPES',
    anchor: /export const PRINCIPAL_TYPES\s*=\s*\[([^\]]*)\]/,
    classification: 'equality',
    convertingSlice: '#1887',
  },
  {
    file: 'tools/crawlers/midpoint/ConfigWizard.jsx',
    what: 'PRINCIPAL_TYPE_OPTIONS',
    anchor: /const PRINCIPAL_TYPE_OPTIONS\s*=\s*\[([^\]]*)\]/,
    classification: 'equality',
    convertingSlice: '#1887',
  },
  {
    file: 'tools/crawlers/scim/ConfigWizard.jsx',
    what: 'PRINCIPAL_TYPE_OPTIONS',
    anchor: /const PRINCIPAL_TYPE_OPTIONS\s*=\s*\[([^\]]*)\]/,
    classification: 'equality',
    convertingSlice: '#1887',
  },
  {
    // Guard-only (P10): nothing under tools/crawlers/csv/ is changed by #1695's
    // slices, so a new principal type fails CI naming this file rather than
    // slipping past it. No slice converts it yet.
    file: 'tools/crawlers/csv/CSVCrawler.Transform.ps1',
    what: '$validTypes',
    anchor: /\$validTypes\s*=\s*@\(([^)]*)\)/,
    classification: 'equality',
    convertingSlice: 'deferred: CSV work',
  },
  {
    // Known defect: this list lacks WorkloadIdentity, so a federated-credential
    // identity is never reported as an orphan. Containment keeps it green — the
    // gap closes in #1887, where membership derives from a semantic flag on the
    // vocabulary rather than from a hand-kept list.
    file: 'app/api/src/accountlinking/orphanQuery.js',
    what: 'NON_HUMAN_PRINCIPAL_TYPES',
    anchor: /export const NON_HUMAN_PRINCIPAL_TYPES\s*=\s*\[([^\]]*)\]/,
    classification: 'subset',
    convertingSlice: '#1887',
  },
  {
    // The mirror image of the gap above: this twin has WorkloadIdentity and
    // lacks MachineAccount (which it handles with its own chip instead).
    file: 'app/ui/src/components/accessGraph/accessGraphPresentation.js',
    what: 'NON_HUMAN',
    anchor: /const NON_HUMAN\s*=\s*new Set\(\[([^\]]*)\]\)/,
    classification: 'subset',
    convertingSlice: '#1887',
  },
  {
    file: 'tools/crawlers/azure-rm/AzureRMCrawler.Phases.ps1',
    what: 'the principal types a role assignment stubs an account for',
    anchor: /\$pType\s+-in\s+@\(([^)]*)\)/,
    classification: 'subset',
    convertingSlice: '#1888',
  },
  {
    file: 'tools/crawlers/omada/OmadaCrawler.Functions.ps1',
    what: '$BuiltIn',
    anchor: /\$BuiltIn\s*=\s*@\(([^)]*)\)/,
    classification: 'subset',
    convertingSlice: '#1888',
  },
  {
    file: 'tools/crawlers/scim/ScimCrawler.Phases.ps1',
    what: 'the default $Buckets',
    anchor: /\[string\[\]\]\$Buckets\s*=\s*@\(([^)]*)\)/,
    classification: 'subset',
    convertingSlice: '#1888',
  },
].map(site => ({ ...site, vocabulary: 'principal-types' }));

// ── assignmentType ──────────────────────────────────────────────────────────
const ASSIGNMENT_COPIES = [
  {
    // A standalone literal (P8): it imports nothing from the live export, so it
    // drifts silently. The pin tests that `toEqual` the export do not.
    file: 'app/api/src/ingest/assignmentTypes.guard.test.js',
    what: 'ALLOWED',
    anchor: /^const ALLOWED\s*=\s*\[([^\]]*)\]/m,
    classification: 'equality',
    convertingSlice: '#1887',
  },
  {
    file: 'app/api/src/auth/ownerAccess/tiers.js',
    what: 'the LIVE assignment predicate',
    anchor: /"assignmentType" IN \(([^)]*)\)/,
    classification: 'equality',
    convertingSlice: '#1887',
  },
  {
    file: 'app/api/src/contexts/teamOverview.js',
    what: 'LIVE_ASSIGNMENT',
    anchor: /"assignmentType" IN \(([^)]*)\)/,
    classification: 'equality',
    convertingSlice: '#1887',
  },
  {
    file: 'app/api/src/contexts/unitAccess.js',
    what: "holdsOf()'s assignmentType filter",
    anchor: /"assignmentType" IN \(([^)]*)\)/,
    classification: 'equality',
    convertingSlice: '#1887',
  },
  {
    // Compared on its KEYS. A fourth assignment type makes STRENGTH[…]
    // undefined, every comparison in strongest() false, and whichever row
    // arrived first wins regardless of real strength — silently mis-ranked.
    file: 'app/api/src/contexts/unitAccess.js',
    what: 'the keys of STRENGTH',
    anchor: /const STRENGTH\s*=\s*\{([^}]*)\}/,
    tokens: 'keys',
    classification: 'equality',
    convertingSlice: '#1887',
  },
  {
    file: 'app/api/src/contexts/workbench/investigationDraft.js',
    what: 'ACCESS_TYPES',
    anchor: /export const ACCESS_TYPES\s*=\s*Object\.freeze\(\[([^\]]*)\]\)/,
    classification: 'equality',
    convertingSlice: '#1887',
  },
  {
    file: 'app/api/src/routes/identities/detail.js',
    what: "the identity-assignments filter's ALLOWED",
    anchor: /const ALLOWED\s*=\s*\[([^\]]*)\]/,
    classification: 'equality',
    convertingSlice: '#1887',
  },
  {
    file: 'app/api/src/nlreports/catalog.js',
    what: "the assignmentType value source",
    anchor: /assignmentType: `SELECT unnest\(ARRAY\[([^\]]*)\]\)/,
    classification: 'equality',
    convertingSlice: '#1887',
  },
  {
    file: 'app/ui/src/components/workbench/workbench.save.js',
    what: 'ACCESS_TYPES',
    anchor: /const ACCESS_TYPES\s*=\s*new Set\(\[([^\]]*)\]\)/,
    classification: 'equality',
    convertingSlice: '#1887',
  },
  {
    file: 'test/demo-dataset/parts/DemoRealismAccess.ps1',
    what: "Add-DemoAssignment's ValidateSet",
    anchor: /ValidateSet\(([^)]*)\)\]\[string\]\$AssignmentType/,
    classification: 'equality',
    convertingSlice: '#1888',
  },
  {
    file: 'test/demo-dataset/parts/DemoState.ps1',
    what: "the demo state's assignment ValidateSet",
    anchor: /ValidateSet\(([^)]*)\)\]\[string\]\$AssignmentType/,
    classification: 'equality',
    convertingSlice: '#1888',
  },
  {
    file: 'test/load-test/Generate-LoadTestData.ps1',
    what: '$assignmentTypes',
    anchor: /\$assignmentTypes\s*=\s*@\(([^)]*)\)/,
    classification: 'equality',
    convertingSlice: '#1888',
  },
  {
    // P10: #1703 shipped this copy WITH its own cross-language guard, so the
    // inventory points at that guard instead of comparing the list a second
    // time — one drift must produce one CI failure, not two. The pointer itself
    // is pinned (see guardPointerDrift) so it cannot rot silently.
    file: 'tools/crawlers/csv/CSVCrawler.Transform.ps1',
    what: '$script:CsvAssignmentTypes',
    classification: 'guarded-elsewhere',
    guard: { file: 'test/unit/CSVCrawlerTransform.Tests.ps1', contains: "Describe 'The assignment vocabulary'" },
    convertingSlice: 'deferred: CSV work',
  },
].map(site => ({ ...site, vocabulary: 'assignment-types' }));

/**
 * Every remaining hand-kept copy of a closed vocabulary in the repository.
 * Delete an entry when its converting slice makes the site read the vocabulary.
 */
export const COPY_SITES = [...PRINCIPAL_COPIES, ...ASSIGNMENT_COPIES];

/**
 * The hand-written documentation lists of the same vocabularies (D10). A doc
 * table that disagrees with the JSON teaches a crawler author the wrong values,
 * which is how MachineAccount went missing from the root guide for months.
 */
export const DOC_SITES = [
  {
    file: 'tools/crawlers/CLAUDE.md',
    what: 'the Principals.principalType table',
    anchor: /\*\*`Principals\.principalType`\*\*([\s\S]*)/,
    tokens: 'tableRows',
    vocabulary: 'principal-types',
    classification: 'equality',
    convertingSlice: '#1695 (the doc table is hand-written by design, D10)',
  },
  {
    file: 'CLAUDE.md',
    what: 'the Principals bullet of the data model',
    anchor: /- \*\*Principals\*\* — Accounts from any system with `principalType` \(([^)]*)\)/,
    tokens: 'backticked',
    vocabulary: 'principal-types',
    classification: 'equality',
    convertingSlice: '#1695 (the doc line is hand-written by design, D10)',
  },
  {
    file: 'CLAUDE.md',
    what: 'the PrincipalRelationships bullet of the data model',
    anchor: /- \*\*PrincipalRelationships\*\* —[^\n]*?`relationshipType` ∈ \{([^}]*)\}/,
    tokens: 'backticked',
    vocabulary: 'principal-relationship-types',
    classification: 'equality',
    convertingSlice: '#1695 (the doc line is hand-written by design, D10)',
  },
  {
    // P1: the column, the JSON file and the ia: term do not exist yet, so there
    // is nothing to compare this table against. Listed rather than skipped, and
    // the guard test fails the moment a vocabulary appears, so the entry gets
    // reclassified instead of staying a blind spot.
    file: 'tools/crawlers/CLAUDE.md',
    what: 'the Identities.identityType table',
    anchor: /\*\*`Identities\.identityType`\*\*([\s\S]*)/,
    tokens: 'tableRows',
    vocabulary: 'identity-types',
    classification: 'no-vocabulary',
    convertingSlice: 'when the identityType column and its vocabulary ship',
  },
];

/**
 * The drift of a `guarded-elsewhere` entry's pointer: a message when the named
 * guard no longer exists or no longer holds its marker, null when it is intact.
 */
export function guardPointerDrift(site, read = readFileSync) {
  let text;
  try {
    text = read(join(repoRoot(), site.guard.file), 'utf8');
  } catch {
    return `${site.guard.file} is gone, but it is what guards ${site.file} (${site.what}). Restore it, or guard the copy from src/ontology/vocabularyCopies.js instead.`;
  }
  if (!text.includes(site.guard.contains)) {
    return `${site.guard.file} no longer contains "${site.guard.contains}", the guard that keeps ${site.file} (${site.what}) in step with "${site.vocabulary}". Restore it, or guard the copy from src/ontology/vocabularyCopies.js instead.`;
  }
  return null;
}
