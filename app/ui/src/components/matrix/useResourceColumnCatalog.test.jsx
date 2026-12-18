// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { createElement as h } from 'react';
import { AuthContext } from '@ui/auth/AuthGate';
import { makeAuthFetch, jsonResponse } from '@ui/test-utils/renderWithProviders';
import {
  useResourceColumnCatalog, resourceColumnCatalog, catalogLabels, resetResourceColumnCatalog,
} from './useResourceColumnCatalog';

const DISCOVERED = [
  { column: 'displayName', values: ['A'] },
  { column: 'description', values: ['d'] },
  { column: 'resourceType', values: ['Group'] },
  { column: 'visibility', values: ['Private'], label: 'Visibility' },
  { column: 'ext.costCenter', values: ['CC1'] },
  { column: 'manyValues', values: Array.from({ length: 501 }, (_, i) => `v${i}`) },
  { column: '__resourceTag', values: ['Hot'] },
  { column: 'rel.owners', values: ['1'], label: 'Owners', fields: [{ key: 'rel.owners.department', label: 'Department' }] },
];

const wrapperFor = (authFetch) => ({ children }) => h(AuthContext.Provider, { value: { authFetch } }, children);

beforeEach(() => resetResourceColumnCatalog());

describe('resourceColumnCatalog', () => {
  it('is the list pages\' catalog without the fixed matrix columns or the tags', () => {
    const catalog = resourceColumnCatalog(DISCOVERED);
    expect(catalog.map(c => c.key)).toEqual(['visibility', 'ext.costCenter', 'rel.owners', 'rel.owners.department']);
    expect(catalogLabels(catalog).get('rel.owners.department')).toBe('Owners › Department');
    expect(catalogLabels(undefined).size).toBe(0);
  });
});

describe('useResourceColumnCatalog', () => {
  it('fetches the catalog once for every caller on the page', async () => {
    const authFetch = makeAuthFetch({ '/api/resource-columns': DISCOVERED });
    const a = renderHook(() => useResourceColumnCatalog(), { wrapper: wrapperFor(authFetch) });
    expect(a.result.current.loading).toBe(true);
    await waitFor(() => expect(a.result.current.catalog).toHaveLength(4));
    const b = renderHook(() => useResourceColumnCatalog(), { wrapper: wrapperFor(authFetch) });
    await waitFor(() => expect(b.result.current.labels.get('visibility')).toBe('Visibility'));
    expect(authFetch).toHaveBeenCalledTimes(1);
  });

  it('fetches nothing when not enabled', () => {
    const authFetch = makeAuthFetch({ '/api/resource-columns': DISCOVERED });
    const { result } = renderHook(() => useResourceColumnCatalog({ enabled: false }), { wrapper: wrapperFor(authFetch) });
    expect(authFetch).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ catalog: [], loading: false });
  });

  it('an error answer is an empty catalog, and the next page load asks again', async () => {
    const failing = makeAuthFetch({ '/api/resource-columns': jsonResponse({}, { ok: false, status: 500 }) });
    const { result } = renderHook(() => useResourceColumnCatalog(), { wrapper: wrapperFor(failing) });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.catalog).toEqual([]);

    const throwing = makeAuthFetch(() => { throw new Error('offline'); });
    resetResourceColumnCatalog();
    const t = renderHook(() => useResourceColumnCatalog(), { wrapper: wrapperFor(throwing) });
    await waitFor(() => expect(t.result.current.loading).toBe(false));
    const ok = makeAuthFetch({ '/api/resource-columns': DISCOVERED });
    const again = renderHook(() => useResourceColumnCatalog(), { wrapper: wrapperFor(ok) });
    await waitFor(() => expect(again.result.current.catalog).toHaveLength(4));
  });
});
