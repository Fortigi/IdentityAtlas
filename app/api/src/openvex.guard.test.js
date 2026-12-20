// Guard: the OpenVEX document is the only place a vulnerability finding may be
// accepted, and every statement in it carries the assessment that justifies it.
//
// The image scans (docker-publish.yml, image-scan.yml) read
// security/vex/identity-atlas.openvex.json through .grype.yaml: a `not_affected`
// or `fixed` statement removes a finding from the scan. So a statement without a
// justification is an unexplained hole in the scan gate, and it is also the
// vulnerability-handling record the Cyber Resilience Act asks for. This test
// checks every listed document's shape and every statement's assessment fields,
// that .grype.yaml keeps its ignore list empty, and that no VEX document in
// security/vex sits unread by the scans. OpenVEX requires at least one
// statement, so the document is created with the first assessment; until then
// .grype.yaml lists none.
//
// One trap it catches in particular: the web image is built locally as
// `identity-atlas-web` and published as `identity-atlas`. A statement naming only
// the published name would not apply in the scan before publishing.

import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { parse } from 'yaml';
import { repoRoot as findCheckoutRoot } from './lib/repoRoot.js';

const ROOT = findCheckoutRoot();
const VEX_DIR = 'security/vex';

const CONTEXT = 'https://openvex.dev/ns/v0.2.0';
const STATUSES = ['not_affected', 'affected', 'fixed', 'under_investigation'];
const JUSTIFICATIONS = [
  'component_not_present',
  'vulnerable_code_not_present',
  'vulnerable_code_not_in_execute_path',
  'vulnerable_code_cannot_be_controlled_by_adversary',
  'inline_mitigations_already_exist',
];
const PUBLISHED_WEB = 'pkg:oci/identity-atlas';
const LOCAL_WEB = 'pkg:oci/identity-atlas-web';
const IMAGE_PRODUCTS = [
  PUBLISHED_WEB,
  LOCAL_WEB,
  'pkg:oci/identity-atlas-worker',
  'pkg:oci/identity-atlas-report-generator',
];
const VULN_ID = /^(CVE-\d{4}-\d{4,}|GHSA(-[23456789cfghjmpqrvwx]{4}){3})$/;

const nonEmpty = (v) => typeof v === 'string' && v.trim() !== '';

function headerProblems(doc) {
  const problems = [];
  if (doc['@context'] !== CONTEXT) problems.push(`@context must be ${CONTEXT}`);
  for (const key of ['@id', 'author', 'timestamp']) {
    if (!nonEmpty(doc[key])) problems.push(`${key} is missing`);
  }
  if (!Number.isInteger(doc.version) || doc.version < 1) problems.push('version must be a whole number from 1');
  if (!Array.isArray(doc.statements)) problems.push('statements must be a list');
  else if (doc.statements.length === 0) problems.push('statements must hold at least one statement (OpenVEX requires one)');
  return problems;
}

function productProblems(at, products) {
  if (!Array.isArray(products) || products.length === 0) return [`${at}: names no products`];
  const problems = [];
  const ids = products.map((p) => p?.['@id']);
  for (const id of ids) {
    if (!IMAGE_PRODUCTS.includes(id)) problems.push(`${at}: product ${id} is not an IdentityAtlas image without tag`);
  }
  if (ids.includes(PUBLISHED_WEB) && !ids.includes(LOCAL_WEB)) {
    problems.push(`${at}: names ${PUBLISHED_WEB} but not ${LOCAL_WEB}, so the scan before publishing misses it`);
  }
  for (const sub of products.flatMap((p) => p?.subcomponents ?? [])) {
    if (!String(sub?.['@id'] ?? '').startsWith('pkg:')) problems.push(`${at}: subcomponent ${sub?.['@id']} is not a package URL`);
  }
  return problems;
}

function assessmentProblems(at, st) {
  if (!STATUSES.includes(st.status)) return [`${at}: status ${st.status} is not an OpenVEX status`];
  const problems = [];
  if (st.status === 'not_affected') {
    if (!JUSTIFICATIONS.includes(st.justification)) problems.push(`${at}: not_affected needs a justification from the OpenVEX list`);
    if (!nonEmpty(st.impact_statement)) problems.push(`${at}: not_affected needs an impact_statement saying why`);
  }
  if (st.status === 'affected' && !nonEmpty(st.action_statement)) problems.push(`${at}: affected needs an action_statement`);
  return problems;
}

function statementProblems(st, i) {
  const at = `statement ${i} (${st?.vulnerability?.name ?? 'no vulnerability'})`;
  const problems = [];
  if (!VULN_ID.test(st?.vulnerability?.name ?? '')) problems.push(`${at}: vulnerability.name must be a CVE or GHSA id`);
  if (!nonEmpty(st?.timestamp)) problems.push(`${at}: timestamp is missing`);
  return [...problems, ...productProblems(at, st?.products), ...assessmentProblems(at, st ?? {})];
}

/** Every problem with an OpenVEX document, as readable sentences; [] when it is sound. */
function vexProblems(doc) {
  const problems = headerProblems(doc ?? {});
  if (!Array.isArray(doc?.statements)) return problems;
  return [...problems, ...doc.statements.flatMap(statementProblems)];
}

const GOOD_STATEMENT = {
  vulnerability: { name: 'CVE-2026-12345' },
  products: [
    { '@id': PUBLISHED_WEB, subcomponents: [{ '@id': 'pkg:npm/example-lib' }] },
    { '@id': LOCAL_WEB, subcomponents: [{ '@id': 'pkg:npm/example-lib' }] },
  ],
  status: 'not_affected',
  justification: 'vulnerable_code_not_in_execute_path',
  impact_statement: 'IdentityAtlas never calls parseX(), the only function the advisory names.',
  timestamp: '2026-12-15T12:00:00Z',
};
const docWith = (...statements) => ({
  '@context': CONTEXT, '@id': 'https://identityatlas.io/vex/test', author: 'test',
  timestamp: '2026-12-15T12:00:00Z', version: 1, statements,
});

const grypeConfig = () => parse(readFileSync(join(ROOT, '.grype.yaml'), 'utf8'));

describe('OpenVEX record of vulnerability assessments', () => {
  it('.grype.yaml accepts no finding outside an OpenVEX document', () => {
    const config = grypeConfig();
    expect(Array.isArray(config['vex-documents'])).toBe(true);
    expect(config.ignore ?? []).toEqual([]);
  });

  it('every VEX document the scans read exists and is sound', () => {
    for (const path of grypeConfig()['vex-documents']) {
      expect(existsSync(join(ROOT, path)), `${path} is listed in .grype.yaml but missing`).toBe(true);
      const doc = JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
      expect(vexProblems(doc), path).toEqual([]);
    }
  });

  it('every VEX document in security/vex is read by the scans', () => {
    const listed = grypeConfig()['vex-documents'];
    const present = readdirSync(join(ROOT, VEX_DIR)).filter((f) => f.endsWith('.openvex.json'));
    for (const file of present) expect(listed, `${VEX_DIR}/${file} is not in .grype.yaml vex-documents`).toContain(`${VEX_DIR}/${file}`);
  });

  it('rejects a document without statements', () => {
    expect(vexProblems(docWith())).toEqual(['statements must hold at least one statement (OpenVEX requires one)']);
  });

  it('accepts a complete not_affected statement', () => {
    expect(vexProblems(docWith(GOOD_STATEMENT))).toEqual([]);
  });

  it.each([
    ['a not_affected without justification', { justification: undefined }, 'needs a justification'],
    ['a justification outside the OpenVEX list', { justification: 'we_checked' }, 'needs a justification'],
    ['a not_affected without explanation', { impact_statement: '  ' }, 'needs an impact_statement'],
    ['an affected without action', { status: 'affected' }, 'needs an action_statement'],
    ['an unknown status', { status: 'ignored' }, 'is not an OpenVEX status'],
    ['a malformed vulnerability id', { vulnerability: { name: 'CVE-26-1' } }, 'must be a CVE or GHSA id'],
    ['a missing statement timestamp', { timestamp: '' }, 'timestamp is missing'],
    ['no products', { products: [] }, 'names no products'],
    ['a product with a tag', { products: [{ '@id': 'pkg:oci/identity-atlas-worker?tag=latest' }] }, 'is not an IdentityAtlas image'],
    ['the published web name alone', { products: [{ '@id': PUBLISHED_WEB }] }, 'scan before publishing misses it'],
    ['a subcomponent that is not a package URL', { products: [{ '@id': 'pkg:oci/identity-atlas-worker', subcomponents: [{ '@id': 'example-lib' }] }] }, 'is not a package URL'],
  ])('rejects %s', (_label, change, message) => {
    const problems = vexProblems(docWith({ ...GOOD_STATEMENT, ...change }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(message);
  });

  it('rejects a document without the OpenVEX header', () => {
    const problems = vexProblems({ statements: [GOOD_STATEMENT] });
    expect(problems).toEqual([
      `@context must be ${CONTEXT}`,
      '@id is missing',
      'author is missing',
      'timestamp is missing',
      'version must be a whole number from 1',
    ]);
  });
});
