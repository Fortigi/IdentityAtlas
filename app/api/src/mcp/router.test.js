// End-to-end tests of /mcp through the real MCP SDK transport: discovery, every
// way the sign-in gate refuses, and what a permitted caller can list and call.
// Entra is replaced by a mocked verifyEntraAccessToken; the role → permission
// mapping is the real resolver over a test mapping.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import express from 'express';

const state = vi.hoisted(() => ({ authEnabled: true, featureOn: true, mapping: {} }));

vi.mock('../config/authConfig.js', () => ({
  isAuthEnabled: () => state.authEnabled,
  getJwksClient: () => ({}),
  getTenantId: () => 'tenant-1',
  getClientId: () => 'client-1',
  getRequiredRoles: () => null,
  getRolePermissions: () => state.mapping,
}));
vi.mock('../featureFlags.js', () => ({ isFeatureEnabled: async (name) => name === 'mcpServer' && state.featureOn }));
// Context owners: both switches and who answers for what are test state here;
// their real behaviour is covered by contextOwnerSetting.test.js and the
// contract tests.
const ownerState = vi.hoisted(() => ({ mcpSwitch: false, owner: null, fail: false, lookups: 0 }));
vi.mock('../auth/contextOwnerSetting.js', () => ({ isContextOwnerMcpEnabled: async () => ownerState.mcpSwitch }));
vi.mock('../auth/contextOwner.js', () => ({
  resolveContextOwner: async () => {
    ownerState.lookups += 1;
    if (ownerState.fail) throw new Error('db down');
    return ownerState.owner;
  },
  resolveReportContexts: async (_p, wanted) => wanted,
  descendantsInScope: async () => true,
}));
vi.mock('../middleware/auth.js', async (importOriginal) => ({
  ...(await importOriginal()),
  verifyEntraAccessToken: vi.fn(),
}));
vi.mock('../db/connection.js');

import { query, queryOne } from '../db/connection.js';
import { verifyEntraAccessToken } from '../middleware/auth.js';
import { registerReport } from '../reports/registry.js';
import { createMcpRouter } from './router.js';
import { NOT_CONFIGURED_MESSAGE, resetNotConfiguredWarning } from './auth.js';

const app = express();
app.use(express.json());
app.use(createMcpRouter({ version: '9.9.9' }));

const BASE = 'https://atlas.example.com';
const ACCEPT = 'application/json, text/event-stream';

function rpc(method, params, token = 'tok') {
  const req = request(app).post('/mcp').set('Accept', ACCEPT).set('User-Agent', 'Claude-User');
  if (token) req.set('Authorization', `Bearer ${token}`);
  return req.send({ jsonrpc: '2.0', id: 1, method, params });
}

const claims = (roles, scp = 'Mcp.Read') => ({ oid: '11111111-1111-1111-1111-111111111111', preferred_username: 'ada@example.com', roles, scp, tid: 'tenant-1' });

let unregister;
beforeEach(() => {
  process.env.PUBLIC_BASE_URL = BASE;
  state.authEnabled = true;
  state.featureOn = true;
  state.mapping = {
    Admin: ['*'],
    Reader: ['mcp.use', 'data.read'],
    Asker: ['mcp.use', 'data.read', 'data.read.reports'],
    NoMcp: ['data.read', 'data.read.reports'],
  };
  Object.assign(ownerState, { mcpSwitch: false, owner: null, fail: false, lookups: 0 });
  verifyEntraAccessToken.mockReset();
  query.mockReset();
  queryOne.mockReset();
  query.mockResolvedValue({ rows: [] });
  queryOne.mockResolvedValue(null);
  unregister = registerReport({
    name: 'mcp-test-report', displayName: 'MCP test report', description: 'rows for the test', form: 'list',
    columns: [{ key: 'displayName', label: 'Name' }],
    run: async (params) => ({
      rows: Array.from({ length: 7 }, (_, i) => ({ displayName: `${params.prefix ?? 'row'}-${i}`, _entity: { kind: 'user', id: `u${i}` } })),
      notices: [{ severity: 'info', text: 'computed for the test' }],
    }),
  });
});
afterEach(() => {
  unregister();
  delete process.env.PUBLIC_BASE_URL;
});

describe('availability', () => {
  it('404s the endpoint and its metadata while sign-in is off, even with the feature on', async () => {
    state.authEnabled = false;
    await request(app).get('/.well-known/oauth-protected-resource/mcp').expect(404);
    await rpc('tools/list').expect(404);
    expect(verifyEntraAccessToken).not.toHaveBeenCalled();
  });

  it('404s while the feature is off, even with sign-in on', async () => {
    state.featureOn = false;
    await request(app).get('/.well-known/oauth-protected-resource').expect(404);
    await rpc('tools/list').expect(404);
  });

  it('404s while the feature is off even when PUBLIC_BASE_URL is unset: off wins over not configured', async () => {
    state.featureOn = false;
    delete process.env.PUBLIC_BASE_URL;
    await rpc('tools/list').expect(404);
  });

  it('503s the endpoint and its metadata without PUBLIC_BASE_URL, before looking at the token, and says what to set (F-08)', async () => {
    delete process.env.PUBLIC_BASE_URL;
    resetNotConfiguredWarning();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      verifyEntraAccessToken.mockResolvedValue(claims(['Admin']));
      for (const path of ['/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource']) {
        const meta = await request(app).get(path).set('Host', 'atlas.attacker.example').expect(503);
        expect(meta.body).toEqual({ error: NOT_CONFIGURED_MESSAGE });
      }
      const res = await rpc('tools/list').set('Host', 'atlas.attacker.example').expect(503);
      expect(res.body.error).toContain('PUBLIC_BASE_URL');
      expect(res.headers['www-authenticate']).toBeUndefined();
      expect(verifyEntraAccessToken).not.toHaveBeenCalled();
      // Three refusals, one log line: a client that retries must not flood the log.
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain('PUBLIC_BASE_URL');
    } finally {
      warn.mockRestore();
    }
  });

  it.each([
    ['not a URL', 'atlas.example.com'],
    ['another scheme', 'ftp://atlas.example.com'],
    ['credentials', 'https://user:pw@atlas.example.com'],
    ['a query', 'https://atlas.example.com/?x=1'],
    ['a fragment', 'https://atlas.example.com/#x'],
    ['only spaces', '   '],
  ])('503s when PUBLIC_BASE_URL holds %s, rather than guessing an audience', async (_label, value) => {
    process.env.PUBLIC_BASE_URL = value;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      verifyEntraAccessToken.mockResolvedValue(claims(['Admin']));
      await rpc('tools/list').expect(503);
      expect(verifyEntraAccessToken).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});

describe('discovery', () => {
  it('names this tenant as the authorization server and the MCP URL as the resource, at both paths', async () => {
    for (const path of ['/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource']) {
      const res = await request(app).get(path).expect(200);
      expect(res.body).toEqual({
        resource: `${BASE}/mcp`,
        authorization_servers: ['https://login.microsoftonline.com/tenant-1/v2.0'],
        scopes_supported: [`${BASE}/mcp/Mcp.Read`],
        bearer_methods_supported: ['header'],
        resource_name: 'Identity Atlas',
      });
    }
  });

  it('answers a call without a token with 401 and a challenge pointing at the metadata', async () => {
    const res = await rpc('tools/list', {}, null).expect(401);
    expect(res.headers['www-authenticate']).toBe(
      `Bearer resource_metadata="${BASE}/.well-known/oauth-protected-resource/mcp", scope="${BASE}/mcp/Mcp.Read"`,
    );
  });
});

describe('the sign-in gate', () => {
  it('refuses read and crawler API keys without even verifying them', async () => {
    for (const key of ['fgr_abc', 'fgc_abc']) {
      const res = await rpc('tools/list', {}, key).expect(401);
      expect(res.headers['www-authenticate']).toContain('error="invalid_token"');
    }
    expect(verifyEntraAccessToken).not.toHaveBeenCalled();
  });

  it('verifies against the MCP resource URL, the api:// URI and the bare client id — nothing else', async () => {
    verifyEntraAccessToken.mockResolvedValue(claims(['Admin']));
    await rpc('tools/list').expect(200);
    expect(verifyEntraAccessToken).toHaveBeenCalledWith('tok', [`${BASE}/mcp`, 'api://client-1', 'client-1']);
  });

  it('never takes the audience, the metadata or the challenge from the Host or forwarded headers (F-08)', async () => {
    // TRUST_PROXY is the setting that made X-Forwarded-Host count before; it must not here.
    process.env.TRUST_PROXY = 'true';
    try {
      verifyEntraAccessToken.mockResolvedValue(claims(['Admin']));
      const evil = (req) => req.set('Host', 'mcp.attacker.example').set('X-Forwarded-Host', 'fwd.attacker.example');
      await evil(rpc('tools/list')).expect(200);
      expect(verifyEntraAccessToken).toHaveBeenCalledWith('tok', [`${BASE}/mcp`, 'api://client-1', 'client-1']);
      const meta = await evil(request(app).get('/.well-known/oauth-protected-resource/mcp')).expect(200);
      expect(meta.body.resource).toBe(`${BASE}/mcp`);
      const challenge = await evil(rpc('tools/list', {}, null)).expect(401);
      expect(challenge.headers['www-authenticate']).not.toContain('attacker');
    } finally {
      delete process.env.TRUST_PROXY;
    }
  });

  it('trims trailing slashes from PUBLIC_BASE_URL and keeps a path prefix', async () => {
    process.env.PUBLIC_BASE_URL = 'https://intranet.example.com/atlas//';
    verifyEntraAccessToken.mockResolvedValue(claims(['Admin']));
    await rpc('tools/list').expect(200);
    expect(verifyEntraAccessToken.mock.calls[0][1][0]).toBe('https://intranet.example.com/atlas/mcp');
  });

  it('answers an invalid token with 401 invalid_token', async () => {
    verifyEntraAccessToken.mockRejectedValue(new Error('jwt expired'));
    const res = await rpc('tools/list').expect(401);
    expect(res.headers['www-authenticate']).toContain('error="invalid_token"');
  });

  it('refuses a valid token without the Mcp.Read scope (e.g. the web app\'s own token) with 403 insufficient_scope', async () => {
    for (const scp of ['access', null, 'Mcp.ReadAll']) {
      verifyEntraAccessToken.mockResolvedValue(claims(['Admin'], scp));
      const res = await rpc('tools/list').expect(403);
      expect(res.headers['www-authenticate']).toContain('error="insufficient_scope"');
    }
  });

  it('accepts the scope among others', async () => {
    verifyEntraAccessToken.mockResolvedValue(claims(['Admin'], 'access Mcp.Read'));
    await rpc('tools/list').expect(200);
  });

  it('refuses a user whose roles lack mcp.use, whatever else they may read', async () => {
    verifyEntraAccessToken.mockResolvedValue(claims(['NoMcp']));
    const res = await rpc('tools/list').expect(403);
    expect(res.body.required).toEqual(['mcp.use']);
  });
});

describe('tools follow the caller\'s permissions', () => {
  const toolNames = async (role) => {
    verifyEntraAccessToken.mockResolvedValue(claims([role]));
    const res = await rpc('tools/list').expect(200);
    return res.body.result.tools.map(t => t.name).sort();
  };

  it('lists everything for an admin, with server instructions on initialize', async () => {
    expect(await toolNames('Admin')).toEqual(['describe_data_model', 'get_photos', 'list_reports', 'run_query', 'run_report', 'search', 'whoami']);
    const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } }).expect(200);
    expect(init.body.result.serverInfo).toMatchObject({ name: 'identity-atlas', version: '9.9.9' });
    expect(init.body.result.instructions).toContain('read-only');
  });

  it('answers initialize with a string version when the build carries none', async () => {
    // A build without MODULE_VERSION resolves its version to null; a null
    // serverInfo.version makes MCP clients reject the whole connection.
    const versionless = express();
    versionless.use(express.json());
    versionless.use(createMcpRouter({ version: null }));
    verifyEntraAccessToken.mockResolvedValue(claims(['Admin']));
    const init = await request(versionless).post('/mcp').set('Accept', ACCEPT).set('Authorization', 'Bearer tok')
      .send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } })
      .expect(200);
    expect(init.body.result.serverInfo.version).toBe('0.0.0');
  });

  it('hides the query tools from a role that may read but not ask', async () => {
    expect(await toolNames('Reader')).toEqual(['get_photos', 'list_reports', 'run_report', 'search', 'whoami']);
    expect(await toolNames('Asker')).toEqual(['describe_data_model', 'get_photos', 'list_reports', 'run_query', 'run_report', 'search', 'whoami']);
  });

  it('marks every tool read-only', async () => {
    verifyEntraAccessToken.mockResolvedValue(claims(['Admin']));
    const res = await rpc('tools/list').expect(200);
    for (const t of res.body.result.tools) expect(t.annotations.readOnlyHint).toBe(true);
  });

  it('refuses — and logs — a call to a tool the role does not have, without running it', async () => {
    verifyEntraAccessToken.mockResolvedValue(claims(['Reader']));
    const res = await rpc('tools/call', { name: 'run_query', arguments: { definition: { entity: 'user' } } }).expect(200);
    expect(res.body.result.isError).toBe(true);
    const audit = query.mock.calls.find(([sql]) => sql.includes('"McpToolCalls"'));
    expect(audit[1][3]).toBe('run_query');
    expect(audit[1][5]).toBe('refused');
  });
});

describe('run_report end to end', () => {
  it('runs the report with the caller\'s parameters, caps the rows, links them and logs the call', async () => {
    verifyEntraAccessToken.mockResolvedValue(claims(['Reader']));
    const res = await rpc('tools/call', { name: 'run_report', arguments: { name: 'mcp-test-report', parameters: { prefix: 'p' }, maxRows: 3 } }).expect(200);
    const out = res.body.result.structuredContent;
    expect(out.report).toBe('MCP test report');
    expect(out.total).toBe(7);
    expect(out.rowCount).toBe(3);
    expect(out.truncated).toBe(true);
    expect(out.notices).toEqual(['computed for the test']);
    expect(out.rows[0]).toEqual({ id: 'u0', displayName: 'p-0', link: `${BASE}/#user:u0` });
    expect(JSON.parse(res.body.result.content[0].text)).toEqual(out);

    const audit = query.mock.calls.find(([sql]) => sql.includes('"McpToolCalls"'))[1];
    expect(audit.slice(0, 7)).toEqual([
      '11111111-1111-1111-1111-111111111111', 'ada@example.com', 'Claude-User', 'run_report',
      JSON.stringify({ name: 'mcp-test-report', parameters: { prefix: 'p' }, maxRows: 3 }), 'ok', 3,
    ]);
  });
});

describe('a context owner (no Identity Atlas role)', () => {
  const MINE = 'a0000000-0000-4000-8000-000000000001';
  const CARLA = { contexts: [{ id: MINE, displayName: 'CTO (Carla Cash)', role: 'Accountable' }], contextIds: new Set([MINE]) };

  it('is refused while the MCP switch for owners is off, like any roleless caller', async () => {
    ownerState.owner = CARLA;
    verifyEntraAccessToken.mockResolvedValue(claims([]));
    const res = await rpc('tools/list').expect(403);
    expect(res.body.required).toEqual(['mcp.use']);
    expect(ownerState.lookups).toBe(0);
  });

  it('is refused when they answer for no context', async () => {
    ownerState.mcpSwitch = true;
    verifyEntraAccessToken.mockResolvedValue(claims([]));
    await rpc('tools/list').expect(403);
    expect(ownerState.lookups).toBe(1);
  });

  it('with the switch on, gets the owner-scoped tools and instructions that say whom the assistant acts for', async () => {
    ownerState.mcpSwitch = true;
    ownerState.owner = CARLA;
    verifyEntraAccessToken.mockResolvedValue(claims([]));
    const list = await rpc('tools/list').expect(200);
    expect(list.body.result.tools.map(t => t.name).sort()).toEqual(['describe_data_model', 'get_photos', 'list_reports', 'run_query', 'run_report', 'search', 'whoami']);
    const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } }).expect(200);
    expect(init.body.result.instructions).toContain('You are acting for a context owner');
    const me = await rpc('tools/call', { name: 'whoami', arguments: {} }).expect(200);
    expect(me.body.result.structuredContent.scope).toMatchObject({ restricted: true, contexts: [{ id: MINE, name: 'CTO (Carla Cash)' }] });
  });

  it('cannot run a report outside their list, even one the analyst tools would run', async () => {
    ownerState.mcpSwitch = true;
    ownerState.owner = CARLA;
    verifyEntraAccessToken.mockResolvedValue(claims([]));
    const res = await rpc('tools/call', { name: 'run_report', arguments: { name: 'mcp-test-report' } }).expect(200);
    expect(res.body.result.isError).toBe(true);
    expect(res.body.result.content[0].text).toContain('No report with that name');
  });

  it('is never an owner while they hold a real permission: without mcp.use they are refused, unlooked-up', async () => {
    ownerState.mcpSwitch = true;
    ownerState.owner = CARLA;
    verifyEntraAccessToken.mockResolvedValue(claims(['NoMcp']));
    await rpc('tools/list').expect(403);
    expect(ownerState.lookups).toBe(0);
  });

  it('fails closed with 500 when the owner lookup fails', async () => {
    ownerState.mcpSwitch = true;
    ownerState.fail = true;
    verifyEntraAccessToken.mockResolvedValue(claims([]));
    const res = await rpc('tools/list').expect(500);
    expect(res.body.error).toBe('Authentication service error');
  });

  it('an analyst with mcp.use keeps the unscoped tools and the plain instructions', async () => {
    ownerState.mcpSwitch = true;
    ownerState.owner = CARLA;
    verifyEntraAccessToken.mockResolvedValue(claims(['Admin']));
    const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } }).expect(200);
    expect(init.body.result.instructions).not.toContain('context owner');
    expect(ownerState.lookups).toBe(0);
  });
});

describe('methods other than POST', () => {
  it('answers GET and DELETE with 405', async () => {
    await request(app).get('/mcp').expect(405);
    await request(app).delete('/mcp').expect(405);
  });
});
