import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { main } from './cli.js';

function capture() {
  const out = { log: [], error: [] };
  return { io: { log: m => out.log.push(m), error: m => out.error.push(m) }, out };
}

const decl = name => JSON.stringify({
  vitest: { configFile: `vitest.stryker.${name}.config.js` },
  mutate: ['src/a.js'],
  tests: ['src/a.test.js'],
});

describe('mutation-scopes CLI', () => {
  let root;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'mscope-cli-'));
    mkdirSync(join(root, 'app', 'api'), { recursive: true });
    writeFileSync(join(root, 'app', 'api', 'stryker.a.config.json'), decl('a'));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('check validates the declarations only: a missing generated file is not a finding', () => {
    const { io, out } = capture();
    expect(main(['check'], io, root)).toBe(0);
    expect(out).toEqual({ log: ['All 1 mutation scope declarations are valid.'], error: [] });
  });

  it('check fails on a malformed declaration and names it', () => {
    writeFileSync(join(root, 'app', 'api', 'stryker.b.config.json'), JSON.stringify({ vitest: { configFile: 'vitest.stryker.b.config.js' } }));
    const { io, out } = capture();
    expect(main(['check'], io, root)).toBe(1);
    expect(out.error).toEqual([
      'Mutation scope check failed — 1 finding(s):\n' +
        '  app/api/stryker.b.config.json: `tests` must be a non-empty list of test files or globs',
    ]);
  });

  it('generate writes it, after which generate has nothing to do', () => {
    const gen = capture();
    expect(main(['generate'], gen.io, root)).toBe(0);
    expect(gen.out.log).toEqual(['updated app/api/vitest.stryker.a.config.js', 'Generated 1 file(s) for 1 scope(s).']);
    expect(readFileSync(join(root, 'app/api/vitest.stryker.a.config.js'), 'utf8')).toContain("      'src/a.test.js',");

    const again = capture();
    expect(main(['generate'], again.io, root)).toBe(0);
    expect(again.out.log).toEqual(['All 1 mutation scopes are up to date.']);
  });

  it('generate still fails on a malformed declaration, writing what it can', () => {
    writeFileSync(join(root, 'app', 'api', 'stryker.b.config.json'), JSON.stringify({ vitest: { configFile: 'vitest.stryker.b.config.js' } }));
    const { io, out } = capture();
    expect(main(['generate'], io, root)).toBe(1);
    expect(out.log).toEqual(['updated app/api/vitest.stryker.a.config.js']);
    expect(out.error).toEqual([
      'Mutation scope check failed — 1 finding(s):\n' +
        '  app/api/stryker.b.config.json: `tests` must be a non-empty list of test files or globs',
    ]);
  });

  it('prints usage and exits 2 for an unknown or missing command', () => {
    for (const argv of [['frobnicate'], []]) {
      const { io, out } = capture();
      expect(main(argv, io, root)).toBe(2);
      expect(out.error).toEqual(['usage: node src/mutationScopes/cli.js <check|generate>']);
    }
  });

  it('checks the real checkout by default, whose declarations are valid', () => {
    const { io, out } = capture();
    expect(main(['check'], io)).toBe(0);
    expect(out.log[0]).toMatch(/^All \d+ mutation scope declarations are valid\.$/);
  });
});
