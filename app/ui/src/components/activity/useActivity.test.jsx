// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@ui/test-utils/renderWithProviders';
import useActivity from './useActivity';

const EMPTY = { rows: [] };
const ok = (body) => ({ ok: true, json: async () => body });

describe('useActivity', () => {
  it('is null while loading and then the answer', async () => {
    const authFetch = vi.fn(async () => ok({ rows: [1] }));
    const { result } = renderHook(() => useActivity(authFetch, '/api/x', EMPTY));
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toEqual({ rows: [1] }));
    expect(authFetch).toHaveBeenCalledWith('/api/x');
  });

  it('gives the empty answer for a refusal, a thrown request and an empty body', async () => {
    for (const authFetch of [
      async () => ({ ok: false, json: async () => ({ rows: [9] }) }),
      async () => { throw new Error('offline'); },
      async () => ok(null),
    ]) {
      const { result } = renderHook(() => useActivity(authFetch, '/api/x', EMPTY));
      await waitFor(() => expect(result.current).toBe(EMPTY));
    }
  });

  it('asks nothing without a url', async () => {
    const authFetch = vi.fn();
    const { result } = renderHook(() => useActivity(authFetch, null, EMPTY));
    await waitFor(() => expect(result.current).toBe(EMPTY));
    expect(authFetch).not.toHaveBeenCalled();
  });

  it('drops a late answer for a url it no longer shows', async () => {
    let releaseFirst;
    const authFetch = vi.fn((url) => (url === '/api/a'
      ? new Promise(resolve => { releaseFirst = () => resolve(ok({ rows: ['a'] })); })
      : Promise.resolve(ok({ rows: ['b'] }))));
    const { result, rerender } = renderHook(({ url }) => useActivity(authFetch, url, EMPTY), { initialProps: { url: '/api/a' } });
    rerender({ url: '/api/b' });
    await waitFor(() => expect(result.current).toEqual({ rows: ['b'] }));
    releaseFirst();
    await new Promise(r => setTimeout(r, 10));
    expect(result.current).toEqual({ rows: ['b'] });
  });
});
