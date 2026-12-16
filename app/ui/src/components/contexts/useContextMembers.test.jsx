// @vitest-environment jsdom
//
// The members read of a context page: the fields and linked items the reader
// picked go along as ?columns=, and the same keys again do not read again.

import { describe, it, expect } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { makeAuthFetch } from '@ui/test-utils/renderWithProviders';
import { useContextMembers } from './useContextMembers';

const CTX = 'c1';
const urls = (authFetch) => authFetch.mock.calls.map(([u]) => u);

function setup() {
  const authFetch = makeAuthFetch({ '/members?': { data: [{ id: 'm1', displayName: 'Ada' }], total: 1 } });
  const hook = renderHook(() => useContextMembers(authFetch, CTX, 0));
  return { authFetch, hook };
}

describe('useContextMembers extra columns', () => {
  it('reads without ?columns= until something is picked, then with it', async () => {
    const { authFetch, hook } = setup();
    await waitFor(() => expect(hook.result.current.members).toHaveLength(1));
    expect(urls(authFetch)[0]).not.toContain('columns=');

    act(() => hook.result.current.setExtraColumns(['riskLevel', 'rel.owners']));
    await waitFor(() => expect(authFetch).toHaveBeenCalledTimes(2));
    const asked = new URL(urls(authFetch)[1], 'http://x').searchParams.get('columns');
    expect(JSON.parse(asked)).toEqual(['riskLevel', 'rel.owners']);
    expect(hook.result.current.extraColumns).toEqual(['riskLevel', 'rel.owners']);
  });

  it('does not read again for the same keys, and drops ?columns= once none are picked', async () => {
    const { authFetch, hook } = setup();
    act(() => hook.result.current.setExtraColumns(['riskLevel']));
    await waitFor(() => expect(authFetch).toHaveBeenCalledTimes(2));
    const before = hook.result.current.extraColumns;
    act(() => hook.result.current.setExtraColumns(['riskLevel']));
    expect(hook.result.current.extraColumns).toBe(before);
    act(() => hook.result.current.setExtraColumns([]));
    await waitFor(() => expect(authFetch).toHaveBeenCalledTimes(3));
    expect(urls(authFetch)[2]).not.toContain('columns=');
  });
});
