import { describe, it, expect } from 'vitest';
import { routeTargetOf, routesUrl, routesHeading, routeTags, cardPosition, explainerForCell } from './accessRoutes.helpers';

describe('routeTargetOf', () => {
  it('splits a plain cell key into resource and principal', () => {
    expect(routeTargetOf('res-1|user-9')).toEqual({ resourceId: 'res-1', principalId: 'user-9' });
  });

  it('takes the last link of a nested group row as the resource', () => {
    expect(routeTargetOf('gOuter__nested__gMid__nested__gInner|u1')).toEqual({ resourceId: 'gInner', principalId: 'u1' });
  });

  it('splits on the last bar', () => {
    expect(routeTargetOf('a|b|u1')).toEqual({ resourceId: 'a|b', principalId: 'u1' });
  });

  it.each([undefined, null, 42, '', 'no-bar', '|u1', 'r1|', 'gA__nested__|u1'])('rejects %p', (key) => {
    expect(routeTargetOf(key)).toBeNull();
  });
});

describe('routesUrl', () => {
  it('encodes both ids', () => {
    expect(routesUrl({ resourceId: 'a/b', principalId: 'c&d' })).toBe('/api/resources/a%2Fb/access-routes?principalId=c%26d');
  });
});

describe('routesHeading', () => {
  it.each([[undefined, 'No route found'], [[], 'No route found'], [[{}], 'Via 1 route'], [[{}, {}], 'Via 2 routes']])(
    '%p → %s', (routes, text) => expect(routesHeading(routes)).toBe(text),
  );
});

describe('routeTags', () => {
  it('lists governed before eligible', () => {
    expect(routeTags({ governed: true, eligible: true })).toEqual(['governed', 'eligible']);
  });
  it('is empty for a plain route', () => {
    expect(routeTags({ kind: 'direct', governed: false })).toEqual([]);
  });
});

describe('cardPosition', () => {
  const viewport = { width: 1000, height: 800 };
  const size = { width: 300, height: 200 };

  it('sits below-left-aligned when it fits', () => {
    expect(cardPosition({ left: 100, right: 116, top: 50, bottom: 66 }, size, viewport)).toEqual({ left: 100, top: 72 });
  });

  it('flips left when it would run off the right edge', () => {
    expect(cardPosition({ left: 900, right: 916, top: 50, bottom: 66 }, size, viewport)).toEqual({ left: 616, top: 72 });
  });

  it('flips above when it would run off the bottom', () => {
    expect(cardPosition({ left: 100, right: 116, top: 700, bottom: 716 }, size, viewport)).toEqual({ left: 100, top: 494 });
  });

  it('never leaves the top-left edge', () => {
    expect(cardPosition({ left: -40, right: 10, top: 20, bottom: 36 }, size, { width: 200, height: 150 })).toEqual({ left: 6, top: 6 });
  });
});

describe('explainerForCell', () => {
  const handler = () => {};

  it('gives every cell the handler when nothing says which cells can be explained', () => {
    expect(explainerForCell('g1|u1', handler, undefined)).toBe(handler);
  });

  it('gives the handler only to a cell that can be explained', () => {
    const canExplain = (key) => key === 'g1|u1';
    expect(explainerForCell('g1|u1', handler, canExplain)).toBe(handler);
    expect(explainerForCell('g1|u2', handler, canExplain)).toBeUndefined();
  });

  it('asks about the cell it is rendering', () => {
    const seen = [];
    explainerForCell('g7|u3', handler, (key) => { seen.push(key); return true; });
    expect(seen).toEqual(['g7|u3']);
  });

  it('has nothing to give without a handler', () => {
    expect(explainerForCell('g1|u1', undefined, () => true)).toBeUndefined();
  });
});
