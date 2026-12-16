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

describe("useContextMembers sort", () => {
  const sortOf = (u) => { const p = new URL(u, "http://x").searchParams; return [p.get("sort"), p.get("dir")]; };

  it("reads by name until a column is picked, then sorts on it and turns it round", async () => {
    const { authFetch, hook } = setup();
    await waitFor(() => expect(hook.result.current.members).toHaveLength(1));
    expect(sortOf(urls(authFetch)[0])).toEqual([null, null]);
    expect(hook.result.current.memberSort).toBeNull();

    act(() => hook.result.current.toggleMemberSort("jobTitle"));
    await waitFor(() => expect(authFetch).toHaveBeenCalledTimes(2));
    expect(sortOf(urls(authFetch)[1])).toEqual(["jobTitle", "asc"]);
    act(() => hook.result.current.toggleMemberSort("jobTitle"));
    await waitFor(() => expect(authFetch).toHaveBeenCalledTimes(3));
    expect(sortOf(urls(authFetch)[2])).toEqual(["jobTitle", "desc"]);
    act(() => hook.result.current.toggleMemberSort("jobTitle"));
    await waitFor(() => expect(authFetch).toHaveBeenCalledTimes(4));
    expect(hook.result.current.memberSort).toEqual({ key: "jobTitle", dir: "asc" });
    // Another column starts ascending.
    act(() => hook.result.current.toggleMemberSort("ext.costCenter"));
    await waitFor(() => expect(hook.result.current.memberSort).toEqual({ key: "ext.costCenter", dir: "asc" }));
  });

  it("a new sort starts again at the first page", async () => {
    const { authFetch, hook } = setup();
    act(() => hook.result.current.setMemberPage(2));
    await waitFor(() => expect(urls(authFetch).at(-1)).toContain("offset=100"));
    act(() => hook.result.current.toggleMemberSort("email"));
    await waitFor(() => expect(sortOf(urls(authFetch).at(-1))).toEqual(["email", "asc"]));
    expect(hook.result.current.memberPage).toBe(0);
    expect(urls(authFetch).at(-1)).toContain("offset=0");
  });
});
