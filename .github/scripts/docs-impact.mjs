// Pass changed paths as a NUL-delimited stream. Never execute PR text.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const rules = [
  ['Context trees', /^app\/ui\/src\/components\/(contexts\/|Context\w*Page\.)/, ['ui/contexts']],
  ['List columns', /^app\/ui\/src\/components\/(ColumnPicker|listColumns)/, ['ui/overview']],
  ['Access graph', /^app\/ui\/src\/components\/accessGraph\//, ['ui/detail-pages', 'reference/experimental-features']],
  ['Matrix', /^app\/(ui\/src\/components\/(matrix\/|SharedMatrixPage\.)|api\/src\/routes\/matrix\/)/,
    ['ui/build-a-matrix', 'ui/reading-the-matrix', 'ui/sharing-a-matrix']],
];

function missing(paths) {
  const product = paths.filter(p => !/(\.(test|spec)\.|\/(__tests__|fixtures)\/)/.test(p));
  const affected = rules.filter(([, pattern]) => product.some(p => pattern.test(p)));
  for (const type of new Set(product.map(p => /^tools\/crawlers\/([^/]+)\/.*\.(ps1|psm1|js|jsx|json)$/.exec(p)?.[1]).filter(Boolean))) {
    const guide = new Map([['demo','quickstart'], ['csv','sync/csv-import'], ['odata','sync/overview']]).get(type);
    affected.push(['Crawler ' + type, null, [guide || 'sync/' + type]]);
  }
  return affected.flatMap(([area,, guides]) => {
    const pages = guides.map(g => 'docs/' + g + '.md');
    return pages.some(p => paths.includes(p)) ? [] : [area + ' -> ' + pages.join(' or ')];
  });
}

function exemption(body) {
  return /^Docs-Impact: none [-–—] (.+)$/im.exec(body)?.[1].trim().length >= 15;
}

const component = 'app/ui/src/components/';
const context = component + 'contexts/upload.jsx';
assert.deepEqual(missing([context, 'docs/ui/contexts.md']), []);
assert.equal(missing([context, 'docs/architecture/context-upload.md']).length, 1);
assert.equal(missing([context, component + 'matrix/grid.jsx', 'docs/ui/contexts.md']).length, 1);
assert.deepEqual(missing([component + 'ColumnPicker.mount.test.jsx']), []);
assert.deepEqual(missing(['tools/crawlers/csv/load.ps1', 'docs/sync/csv-import.md']), []);
assert.equal(exemption('Docs-Impact: none - '), false);
assert.equal(exemption('Docs-Impact: none - Extract helper without changing the user interface'), true);

const paths = readFileSync(0, 'utf8').split('\0');
const gaps = missing(paths);
if (gaps.length) {
  console.log('Documentation review needed for these areas:');
  for (const gap of gaps) console.log('  ' + gap);
  if (exemption(process.env.PR_BODY || '')) {
    console.log('PR description supplies a reason. Reviewers should verify it.');
  } else {
    console.error('Update a listed page per area or explain on a separate PR description line: Docs-Impact: none - <specific reason of at least 15 characters>');
    process.exitCode = 1;
  }
}
