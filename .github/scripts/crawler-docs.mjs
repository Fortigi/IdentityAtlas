// Run from the repository root with node .github/scripts/crawler-docs.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

function check({ type, displayName, experimental }, read) {
  const overview = read('docs/sync/overview.md');
  // Generic OData is an implementation shared with Omada, documented inline.
  if (type === 'odata') {
    return overview.includes('**Generic OData**') ? [] : ['restore the inline Generic OData guide'];
  }
  const page = type === 'demo' ? 'quickstart.md' : 'sync/' + (type === 'csv' ? 'csv-import' : type) + '.md';
  const guide = read('docs/' + page);
  const errors = [];
  if (!guide.trim()) errors.push('missing docs/' + page);
  if (!read('mkdocs.yml').split('\n').some(line => line.trim().endsWith(': ' + page))) errors.push('missing navigation for ' + page);
  const rows = overview.split('\n').filter(line => line.startsWith('| '));
  const name = '**' + displayName + '**';
  const link = '(' + (page.startsWith('sync/') ? page.slice(5) : '../' + page) + ')';
  if (!rows.some(row => row.split('|')[2]?.includes(name) && row.includes(link))) errors.push('add picker row linking ' + page);
  if (!rows.some(row => row.startsWith('| ' + name + ' |') && row.split('|').length === 8)) errors.push('add comparison row');
  if (Boolean(experimental) !== /^!!! warning "Experimental"/m.test(guide)) errors.push('align the Experimental warning with crawler.json');
  return errors;
}

const read = path => {
  try { return readFileSync(path, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
};
const files = execFileSync('git', ['ls-files', 'tools/crawlers/*/crawler.json'], { encoding: 'utf8' }).trim().split('\n');
assert.ok(files[0], 'No crawler manifests found');
assert.match(read('README.md'), /\]\(docs\/sync\/overview\.md\)/, 'Link README to the complete source inventory');
for (const path of files) {
  const manifest = JSON.parse(read(path));
  const errors = check(manifest, read);
  for (const error of errors) console.error(manifest.type + ': ' + error);
  if (errors.length) process.exitCode = 1;
}

// Regression fixtures: one row cannot stand in for both tables.
const sample = { type: 'sample', displayName: 'Sample' };
const fixture = { 'docs/sync/overview.md': '| System | **Sample** | [Help](sample.md) |', 'docs/sync/sample.md': '# Sample', 'mkdocs.yml': '- Sample: sync/sample.md' };
const lookup = path => fixture[path];
assert.deepEqual(check(sample, lookup), ['add comparison row']);
fixture['docs/sync/overview.md'] += '\n| **Sample** | A | B | C | D | E |';
assert.deepEqual(check(sample, lookup), []);
assert.equal(check({ ...sample, experimental: true }, lookup).length, 1);
console.log('Checked ' + files.length + ' crawler manifests.');
