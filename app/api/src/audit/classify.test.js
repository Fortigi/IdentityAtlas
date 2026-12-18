import { describe, it, expect } from 'vitest';
import { actorOf, areaOf, detailsOf, isMachinePath, kindOf, KINDS, pathOf, redact, REDACTED } from './classify.js';

// Every POST that only asks a question — one path per pattern in READ_POSTS.
const ASKING_POSTS = [
  '/api/matrix/preview', '/api/matrix/hierarchy-paths', '/api/matrix/inheritance-path', '/api/matrix/data',
  '/api/matrix/scope-stats', '/api/matrix/scope-timeseries', '/api/matrix/scope-breakdown',
  '/api/matrix/saved-filters/check', '/api/matrix/shares/resolve',
  '/api/nl-reports/warm', '/api/nl-reports/interpret', '/api/nl-reports/resolve', '/api/nl-reports/run',
  '/api/context-assistant/warm', '/api/context-assistant/interpret', '/api/context-assistant/suggest',
  '/api/context-assistant/evaluate', '/api/context-assistant/related',
  '/api/context-plugins/manager-hierarchy/dry-run',
  '/api/contexts/uploads/analyze', '/api/contexts/uploads/preview',
  '/api/business-roles/owners/import/preview',
  '/api/group/g-1/nested-groups',
  '/api/admin/llm/test', '/api/admin/llm/models',
  '/api/admin/crawlers/entra-id/discover',
];

describe('pathOf', () => {
  it('drops the query string and survives a request without a url', () => {
    expect(pathOf({ originalUrl: '/api/users?search=jan&limit=5' })).toBe('/api/users');
    expect(pathOf({})).toBe('');
  });
});

describe('isMachinePath', () => {
  it('is true for crawler and ingest traffic, whatever the casing', () => {
    expect(isMachinePath('/api/ingest/principals')).toBe(true);
    expect(isMachinePath('/API/Crawlers/whoami')).toBe(true);
  });
  it('is false for what people call, including the admin crawler pages', () => {
    expect(isMachinePath('/api/admin/crawlers')).toBe(false);
    expect(isMachinePath('/api/ingestion')).toBe(false);
  });
});

describe('KINDS', () => {
  it('are the three the table allows', () => {
    expect(KINDS).toEqual(['signin', 'read', 'write']);
  });
});

describe('kindOf', () => {
  it.each(ASKING_POSTS)('a POST to %s only asks', (path) => {
    expect(kindOf('POST', path)).toBe('read');
  });

  it.each(ASKING_POSTS)('a POST to %s with something before or after it is a change', (path) => {
    expect(kindOf('POST', `/x${path}`)).toBe('write');
    expect(kindOf('POST', `${path}/x`)).toBe('write');
  });

  it('the save twins of the asking POSTs are changes', () => {
    expect(kindOf('POST', '/api/contexts/uploads/apply')).toBe('write');
    expect(kindOf('POST', '/api/business-roles/owners/import/apply')).toBe('write');
    expect(kindOf('POST', '/api/context-assistant/save')).toBe('write');
    expect(kindOf('POST', '/api/context-plugins/x/run')).toBe('write');
    expect(kindOf('POST', '/api/group//nested-groups')).toBe('write');
    expect(kindOf('POST', '/api/admin/crawlers//discover')).toBe('write');
    expect(kindOf('POST', '/api/admin/crawlers/a/b/discover')).toBe('write');
  });

  it('reads: GET, HEAD, OPTIONS and a POST that only asks', () => {
    expect(kindOf('GET', '/api/tags')).toBe('read');
    expect(kindOf('HEAD', '/api/tags')).toBe('read');
    expect(kindOf('OPTIONS', '/api/tags')).toBe('read');
    expect(kindOf('get', '/api/tags')).toBe('read');
    expect(kindOf('POST', '/api/matrix/data')).toBe('read');
    expect(kindOf('POST', '/api/Matrix/Preview')).toBe('read');
    expect(kindOf('POST', '/api/nl-reports/run')).toBe('read');
    expect(kindOf('POST', '/api/context-plugins/manager-hierarchy/dry-run')).toBe('read');
    expect(kindOf('POST', '/api/group/abc-1/nested-groups')).toBe('read');
  });
  it('writes: every other method, and a POST that saves', () => {
    expect(kindOf('POST', '/api/tags')).toBe('write');
    expect(kindOf('POST', '/api/matrix/saved-filters')).toBe('write');
    expect(kindOf('POST', '/api/nl-reports/saved')).toBe('write');
    expect(kindOf('POST', '/api/context-plugins/manager-hierarchy/run')).toBe('write');
    expect(kindOf('PUT', '/api/matrix/data')).toBe('write');
    expect(kindOf('DELETE', '/api/tags/1')).toBe('write');
    expect(kindOf('PATCH', '/api/contexts/1')).toBe('write');
    expect(kindOf(undefined, '/api/tags')).toBe('write');
  });
  it('does not take a longer path for one of the asking POSTs', () => {
    expect(kindOf('POST', '/api/matrix/data/export')).toBe('write');
    expect(kindOf('POST', '/api/x/api/matrix/data')).toBe('write');
  });
});

describe('areaOf', () => {
  it('names the first segment, and the second one under admin', () => {
    expect(areaOf('/api/tags/12/assign')).toBe('tags');
    expect(areaOf('/api/admin/crawler-configs/3')).toBe('admin/crawler-configs');
    expect(areaOf('/api/admin')).toBe('admin');
  });
  it('is null outside the API', () => {
    expect(areaOf('/mcp')).toBeNull();
    expect(areaOf('/assets/app.js')).toBeNull();
    expect(areaOf('/api')).toBeNull();
  });
});

describe('actorOf', () => {
  it('names a signed-in user by e-mail first, then UPN, username, name, oid', () => {
    expect(actorOf({ user: { oid: 'o1', email: 'a@x.nl', upn: 'b@x.nl' } }))
      .toEqual({ actorType: 'user', userOid: 'o1', userName: 'a@x.nl' });
    expect(actorOf({ user: { upn: 'b@x.nl', preferred_username: 'c@x.nl' } }).userName).toBe('b@x.nl');
    expect(actorOf({ user: { preferred_username: 'c@x.nl', name: 'C' } }).userName).toBe('c@x.nl');
    expect(actorOf({ user: { name: 'C', oid: 'o2' } }).userName).toBe('C');
    expect(actorOf({ user: { oid: 'o2' } })).toEqual({ actorType: 'user', userOid: 'o2', userName: 'o2' });
    expect(actorOf({ user: {} })).toEqual({ actorType: 'user', userOid: null, userName: 'unknown' });
  });
  it('names a read API key by its name', () => {
    expect(actorOf({ readToken: { id: 4, name: 'Power BI' } }))
      .toEqual({ actorType: 'readToken', userOid: null, userName: 'API key: Power BI' });
  });
  it('is anonymous when sign-in is off', () => {
    expect(actorOf({})).toEqual({ actorType: 'anonymous', userOid: null, userName: 'anonymous' });
  });
});

describe('redact', () => {
  it('blanks credential-named fields at any depth and leaves the rest', () => {
    const input = {
      name: 'Entra',
      config: { clientSecret: 's3cr3t', tenantId: 't-1', nested: [{ apiKey: 'k', api_key: 'k2', label: 'x' }] },
      Password: 'p', authorization: 'Bearer x', cookieString: 'c', privateKey: 'pk', refreshToken: 'r',
      'private-key': 'pk', private_key: 'pk', passwd: 'p', credentials: 'c', API_KEY: 'k', 'api-key': 'k',
    };
    expect(redact(input)).toEqual({
      name: 'Entra',
      config: { clientSecret: REDACTED, tenantId: 't-1', nested: [{ apiKey: REDACTED, api_key: REDACTED, label: 'x' }] },
      Password: REDACTED, authorization: REDACTED, cookieString: REDACTED, privateKey: REDACTED, refreshToken: REDACTED,
      'private-key': REDACTED, private_key: REDACTED, passwd: REDACTED, credentials: REDACTED, API_KEY: REDACTED, 'api-key': REDACTED,
    });
    expect(redact({ privateXkey: 'v', keyName: 'v', apiXXkey: 'v' })).toEqual({ privateXkey: 'v', keyName: 'v', apiXXkey: 'v' });
    expect(input.config.clientSecret).toBe('s3cr3t'); // a copy, not the request body itself
  });
  it('keeps an empty credential field empty, so the log shows nothing was sent', () => {
    expect(redact({ password: '', token: null })).toEqual({ password: '', token: null });
  });
  it('keeps a __proto__ key as a plain key instead of changing the prototype', () => {
    const out = redact(JSON.parse('{"__proto__":{"polluted":true},"a":1}'));
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(out.polluted).toBeUndefined();
    expect(Object.keys(out)).toEqual(['__proto__', 'a']);
  });

  it('passes scalars through', () => {
    expect(redact('x')).toBe('x');
    expect(redact(null)).toBeNull();
  });

  it('keeps eight levels of nesting and cuts off the ninth', () => {
    const nest = (levels, leaf) => { let v = leaf; for (let i = 0; i < levels; i++) v = { d: v }; return v; };
    expect(redact(nest(8, 'leaf'))).toEqual(nest(8, 'leaf'));
    expect(redact(nest(9, 'leaf'))).toEqual(nest(8, '[nested too deep]'));
    const list = (levels, leaf) => { let v = leaf; for (let i = 0; i < levels; i++) v = [v]; return v; };
    expect(redact(list(9, 'leaf'))).toEqual(list(8, '[nested too deep]'));
  });
});

describe('detailsOf', () => {
  it('keeps params, query and body, with credentials blanked', () => {
    expect(detailsOf({ params: { id: '7' }, query: { search: 'jan' }, body: { name: 'VIP', password: 'x' } }))
      .toEqual({ params: { id: '7' }, query: { search: 'jan' }, body: { name: 'VIP', password: REDACTED } });
  });
  it('leaves out what is empty, and is null when nothing was sent', () => {
    expect(detailsOf({ params: {}, query: { a: '1' }, body: undefined })).toEqual({ query: { a: '1' } });
    expect(detailsOf({ params: {}, query: {}, body: {} })).toBeNull();
    expect(detailsOf({})).toBeNull();
    expect(detailsOf({ params: null, query: null, body: null })).toBeNull();
  });
  it('caps a very large body instead of storing it whole', () => {
    const details = detailsOf({ body: { filter: 'x'.repeat(10000) } });
    expect(details.truncated).toBe(true);
    expect(details.start.length).toBe(4000);
  });
});
