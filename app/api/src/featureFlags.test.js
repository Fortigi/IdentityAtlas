// Tests for the feature-flag resolver shared by /api/features, the admin
// toggle endpoint and the server-side guards.
//
// Every case is chosen to DISCRIMINATE: the stored-override tests set the env
// var to the OPPOSITE value, so a resolver that ignored WorkerConfig (or
// ignored the env var) would fail rather than accidentally agree.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('./db/connection.js');
import { queryOne } from './db/connection.js';

const { FEATURE_FLAGS, workerConfigKey, getFeatureOverride, isFeatureEnabled, readFeatures, requireFeature, orgKnowledgeEnabled, riskScoringEnabled } =
  await import('./featureFlags.js');

// Stage WorkerConfig rows by key, e.g. { FEATURE_RISK_SCORING: 'true' }.
function stageRows(rows) {
  queryOne.mockImplementation(async (_sql, [key]) =>
    key in rows ? { configValue: rows[key] } : undefined);
}

const ENV_KEYS = [
  'USE_SQL', 'FEATURE_RISK_SCORING', 'FEATURE_ACCOUNT_LINKING',
  'FEATURE_ACCOUNT_CORRELATION', 'FEATURE_EXPERIMENTAL_CRAWLERS', 'FEATURE_MATRIX_SHARING',
  'FEATURE_SOURCE_OWNER_ACCOUNTABLES', 'FEATURE_SOURCE_OWNER_NAME_MATCH', 'FEATURE_ORG_KNOWLEDGE',
];
let saved;

beforeEach(() => {
  saved = Object.fromEntries(ENV_KEYS.map(k => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.USE_SQL = 'true';
  queryOne.mockReset();
  stageRows({});
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
  }
});

describe('workerConfigKey', () => {
  it('maps a flag name to its FEATURE_-prefixed WorkerConfig key', () => {
    expect(workerConfigKey('experimentalCrawlers')).toBe('FEATURE_EXPERIMENTAL_CRAWLERS');
    expect(workerConfigKey('riskScoring')).toBe('FEATURE_RISK_SCORING');
  });
  it('returns null for a name that is not a flag — this is what makes the toggle endpoint 400', () => {
    expect(workerConfigKey('nope')).toBeNull();
    expect(workerConfigKey(undefined)).toBeNull();
  });
});

describe('env-var defaults (no stored override)', () => {
  it('matrixSharing is OFF unless the env var says exactly "true"', async () => {
    expect(workerConfigKey('matrixSharing')).toBe('FEATURE_MATRIX_SHARING');
    expect(await isFeatureEnabled('matrixSharing')).toBe(false);
    process.env.FEATURE_MATRIX_SHARING = 'TRUE';   // not exactly "true"
    expect(await isFeatureEnabled('matrixSharing')).toBe(false);
    process.env.FEATURE_MATRIX_SHARING = 'true';
    expect(await isFeatureEnabled('matrixSharing')).toBe(true);
  });

  it('a stored "true" turns matrixSharing on, and a stored "false" beats an enabling env var', async () => {
    stageRows({ FEATURE_MATRIX_SHARING: 'true' });
    expect(await isFeatureEnabled('matrixSharing')).toBe(true);
    process.env.FEATURE_MATRIX_SHARING = 'true';
    stageRows({ FEATURE_MATRIX_SHARING: 'false' });
    expect(await isFeatureEnabled('matrixSharing')).toBe(false);
  });

  it('experimentalCrawlers is OFF unless the env var says exactly "true"', async () => {
    expect(await isFeatureEnabled('experimentalCrawlers')).toBe(false);
    process.env.FEATURE_EXPERIMENTAL_CRAWLERS = 'yes';   // not "true"
    expect(await isFeatureEnabled('experimentalCrawlers')).toBe(false);
    process.env.FEATURE_EXPERIMENTAL_CRAWLERS = 'true';
    expect(await isFeatureEnabled('experimentalCrawlers')).toBe(true);
  });

  it('riskScoring is OFF on a fresh install and ON only for the exact string "true"', async () => {
    expect(await isFeatureEnabled('riskScoring')).toBe(false);
    process.env.FEATURE_RISK_SCORING = '1';
    expect(await isFeatureEnabled('riskScoring')).toBe(false);
    process.env.FEATURE_RISK_SCORING = 'true';
    expect(await isFeatureEnabled('riskScoring')).toBe(true);
  });

  it('an install that switched riskScoring on keeps it on — the stored choice beats the env default', async () => {
    // Moving the switch to Admin → Experimental did not rename the stored key.
    expect(workerConfigKey('riskScoring')).toBe('FEATURE_RISK_SCORING');
    expect(await riskScoringEnabled()).toBe(false);
    stageRows({ FEATURE_RISK_SCORING: 'true' });
    expect(await riskScoringEnabled()).toBe(true);
    process.env.FEATURE_RISK_SCORING = 'true';
    stageRows({ FEATURE_RISK_SCORING: 'false' });
    expect(await riskScoringEnabled()).toBe(false);
  });

  it('sourceOwnerAccountables is ON unless the env var says exactly "false"', async () => {
    expect(workerConfigKey('sourceOwnerAccountables')).toBe('FEATURE_SOURCE_OWNER_ACCOUNTABLES');
    expect(await isFeatureEnabled('sourceOwnerAccountables')).toBe(true);
    process.env.FEATURE_SOURCE_OWNER_ACCOUNTABLES = 'no';   // not exactly "false"
    expect(await isFeatureEnabled('sourceOwnerAccountables')).toBe(true);
    process.env.FEATURE_SOURCE_OWNER_ACCOUNTABLES = 'false';
    expect(await isFeatureEnabled('sourceOwnerAccountables')).toBe(false);
    stageRows({ FEATURE_SOURCE_OWNER_ACCOUNTABLES: 'true' });   // a stored choice beats the env var
    expect(await isFeatureEnabled('sourceOwnerAccountables')).toBe(true);
  });

  it('sourceOwnerNameMatch is OFF unless the env var says exactly "true"', async () => {
    expect(workerConfigKey('sourceOwnerNameMatch')).toBe('FEATURE_SOURCE_OWNER_NAME_MATCH');
    expect(await isFeatureEnabled('sourceOwnerNameMatch')).toBe(false);
    process.env.FEATURE_SOURCE_OWNER_NAME_MATCH = 'yes';   // not exactly "true"
    expect(await isFeatureEnabled('sourceOwnerNameMatch')).toBe(false);
    process.env.FEATURE_SOURCE_OWNER_NAME_MATCH = 'true';
    expect(await isFeatureEnabled('sourceOwnerNameMatch')).toBe(true);
  });

  it('orgKnowledge is OFF unless the env var says exactly "true", and a stored choice wins', async () => {
    expect(workerConfigKey('orgKnowledge')).toBe('FEATURE_ORG_KNOWLEDGE');
    expect(await isFeatureEnabled('orgKnowledge')).toBe(false);
    expect(await orgKnowledgeEnabled()).toBe(false);
    process.env.FEATURE_ORG_KNOWLEDGE = 'true';
    expect(await orgKnowledgeEnabled()).toBe(true);
    stageRows({ FEATURE_ORG_KNOWLEDGE: 'false' });
    expect(await orgKnowledgeEnabled()).toBe(false);
  });

  it('accountLinking is ON unless explicitly disabled — including via the legacy env var', async () => {
    expect(await isFeatureEnabled('accountLinking')).toBe(true);
    process.env.FEATURE_ACCOUNT_CORRELATION = 'false';
    expect(await isFeatureEnabled('accountLinking')).toBe(false);
    process.env.FEATURE_ACCOUNT_LINKING = 'true';        // new var wins over legacy
    expect(await isFeatureEnabled('accountLinking')).toBe(true);
  });
});

describe('stored overrides beat env vars', () => {
  it('a stored "false" turns experimentalCrawlers off even when the env var enables it', async () => {
    process.env.FEATURE_EXPERIMENTAL_CRAWLERS = 'true';
    stageRows({ FEATURE_EXPERIMENTAL_CRAWLERS: 'false' });
    expect(await isFeatureEnabled('experimentalCrawlers')).toBe(false);
  });

  it('a stored "true" turns experimentalCrawlers on with no env var set', async () => {
    stageRows({ FEATURE_EXPERIMENTAL_CRAWLERS: 'true' });
    expect(await isFeatureEnabled('experimentalCrawlers')).toBe(true);
  });

  it('falls back to the legacy accountLinking key when only that row exists', async () => {
    stageRows({ FEATURE_ACCOUNT_CORRELATION: 'false' });
    expect(await isFeatureEnabled('accountLinking')).toBe(false);
  });

  it('prefers the current accountLinking key over the legacy one when both exist', async () => {
    stageRows({ FEATURE_ACCOUNT_LINKING: 'true', FEATURE_ACCOUNT_CORRELATION: 'false' });
    expect(await isFeatureEnabled('accountLinking')).toBe(true);
  });

  it('ignores a garbage configValue and uses the env default instead', async () => {
    process.env.FEATURE_EXPERIMENTAL_CRAWLERS = 'true';
    stageRows({ FEATURE_EXPERIMENTAL_CRAWLERS: 'maybe' });
    expect(await isFeatureEnabled('experimentalCrawlers')).toBe(true);
  });
});

describe('getFeatureOverride', () => {
  it('looks the flag up by its FEATURE_-prefixed key in WorkerConfig', async () => {
    await getFeatureOverride('EXPERIMENTAL_CRAWLERS');
    const [sql, params] = queryOne.mock.calls[0];
    expect(sql).toContain('FROM "WorkerConfig"');
    expect(sql).toContain('"configKey" = $1');
    expect(params).toEqual(['FEATURE_EXPERIMENTAL_CRAWLERS']);
  });

  it('reads a flag with no legacy key exactly once — no speculative extra lookups', async () => {
    await isFeatureEnabled('experimentalCrawlers');
    expect(queryOne).toHaveBeenCalledTimes(1);
  });

  it('says nothing on the console when the flag simply has no stored row', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await getFeatureOverride('EXPERIMENTAL_CRAWLERS')).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('does not touch the database when SQL is not configured', async () => {
    process.env.USE_SQL = 'false';
    stageRows({ FEATURE_EXPERIMENTAL_CRAWLERS: 'true' });
    expect(await getFeatureOverride('EXPERIMENTAL_CRAWLERS')).toBeNull();
    expect(queryOne).not.toHaveBeenCalled();
  });

  it('survives a database error and reports "no override" rather than throwing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    queryOne.mockRejectedValue(new Error('relation "WorkerConfig" does not exist'));
    expect(await getFeatureOverride('EXPERIMENTAL_CRAWLERS')).toBeNull();
    // The warning has to name the flag and the cause, or it is useless to an operator.
    expect(warn.mock.calls[0][0]).toContain('EXPERIMENTAL_CRAWLERS');
    expect(warn.mock.calls[0][0]).toContain('relation "WorkerConfig" does not exist');
    process.env.FEATURE_EXPERIMENTAL_CRAWLERS = 'true';
    expect(await isFeatureEnabled('experimentalCrawlers')).toBe(true);   // env default still applies
    warn.mockRestore();
  });
});

describe('readFeatures', () => {
  it('answers with exactly the declared flags — this is the /api/features payload', async () => {
    process.env.FEATURE_EXPERIMENTAL_CRAWLERS = 'true';
    const payload = await readFeatures();
    expect(Object.keys(payload).sort()).toEqual(Object.keys(FEATURE_FLAGS).sort());
    expect(payload).toEqual({
      riskScoring: false, accountLinking: true, experimentalCrawlers: true, matrixSharing: false,
      customReports: false, contextAssistant: false, mcpServer: false, sourceOwnerAccountables: true, sourceOwnerNameMatch: false, orgKnowledge: false, analytics: false, accessGraph: false, compositionReview: false,
    });
  });

  it('switches analytics on only for the exact string "true" in FEATURE_ANALYTICS', async () => {
    process.env.FEATURE_ANALYTICS = 'yes';
    expect(await isFeatureEnabled('analytics')).toBe(false);
    process.env.FEATURE_ANALYTICS = 'true';
    expect(await isFeatureEnabled('analytics')).toBe(true);
    delete process.env.FEATURE_ANALYTICS;
  });
});

describe('requireFeature', () => {
  function run(name) {
    const res = { status: vi.fn(() => res), json: vi.fn(() => res) };
    const next = vi.fn();
    return requireFeature(name)({}, res, next).then(() => ({ res, next }));
  }

  it('lets the request through when the flag is on', async () => {
    stageRows({ FEATURE_MATRIX_SHARING: 'true' });
    const { res, next } = await run('matrixSharing');
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });

  it('answers 404 and stops when the flag is off', async () => {
    // The env var says on; the stored override says off — the override must win here too.
    process.env.FEATURE_MATRIX_SHARING = 'true';
    stageRows({ FEATURE_MATRIX_SHARING: 'false' });
    const { res, next } = await run('matrixSharing');
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'This feature is not enabled' });
  });

  it('treats an unknown flag as off', async () => {
    const { res, next } = await run('noSuchFlag');
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(404);
  });
});

describe('isFeatureEnabled on an unknown flag', () => {
  it('is false — an unrecognised name must never read as "enabled"', async () => {
    expect(await isFeatureEnabled('somethingElse')).toBe(false);
    expect(queryOne).not.toHaveBeenCalled();
  });
});

describe('inherited property names are not flags (SEC-2026-09 L-15)', () => {
  for (const name of ['constructor', '__proto__', 'toString']) {
    it(`workerConfigKey(${name}) is null and the flag resolves off`, async () => {
      expect(workerConfigKey(name)).toBeNull();
      await expect(isFeatureEnabled(name)).resolves.toBe(false);
    });
  }
});

// One row per flag, so a new flag cannot ship without stating its default: the
// first test fails until it is added here. Per-flag hand-written cases (above)
// are how customReports and contextAssistant shipped with no test of their env
// default at all — the weekly mutation run caught it, three weeks in a row.
//   opt-in  = OFF unless the env var is exactly "true"
//   opt-out = ON unless the env var is exactly "false"
const ENV_DEFAULTS = {
  riskScoring:             ['FEATURE_RISK_SCORING', 'opt-in'],
  accountLinking:          ['FEATURE_ACCOUNT_LINKING', 'opt-out'],
  experimentalCrawlers:    ['FEATURE_EXPERIMENTAL_CRAWLERS', 'opt-in'],
  matrixSharing:           ['FEATURE_MATRIX_SHARING', 'opt-in'],
  customReports:           ['FEATURE_CUSTOM_REPORTS', 'opt-in'],
  contextAssistant:        ['FEATURE_CONTEXT_ASSISTANT', 'opt-in'],
  mcpServer:               ['FEATURE_MCP_SERVER', 'opt-in'],
  sourceOwnerAccountables: ['FEATURE_SOURCE_OWNER_ACCOUNTABLES', 'opt-out'],
  sourceOwnerNameMatch:    ['FEATURE_SOURCE_OWNER_NAME_MATCH', 'opt-in'],
  orgKnowledge:            ['FEATURE_ORG_KNOWLEDGE', 'opt-in'],
  analytics:               ['FEATURE_ANALYTICS', 'opt-in'],
  accessGraph:             ['FEATURE_ACCESS_GRAPH', 'opt-in'],
  compositionReview:       ['FEATURE_COMPOSITION_REVIEW', 'opt-in'],
};

describe('every flag: env default and stored override', () => {
  it('declares a default for exactly the flags that exist', () => {
    expect(Object.keys(ENV_DEFAULTS).sort()).toEqual(Object.keys(FEATURE_FLAGS).sort());
  });

  for (const [name, [envVar, kind]] of Object.entries(ENV_DEFAULTS)) {
    const fallback = kind === 'opt-out';           // the value with no env var and no row
    const flipWord = fallback ? 'false' : 'true';  // the only word that flips it
    const nearMiss = flipWord.toUpperCase();       // close, but not that word

    it(`${name}: ${envVar} is ${kind}, and a stored choice beats it`, async () => {
      const before = process.env[envVar];
      try {
        delete process.env[envVar];
        expect(workerConfigKey(name)).toBe(envVar);
        expect(await isFeatureEnabled(name)).toBe(fallback);
        process.env[envVar] = nearMiss;
        expect(await isFeatureEnabled(name)).toBe(fallback);
        process.env[envVar] = flipWord;
        expect(await isFeatureEnabled(name)).toBe(!fallback);
        // The env var now says !fallback; a stored row saying fallback must win.
        stageRows({ [envVar]: String(fallback) });
        expect(await isFeatureEnabled(name)).toBe(fallback);
      } finally {
        if (before === undefined) delete process.env[envVar]; else process.env[envVar] = before;
      }
    });
  }
});
