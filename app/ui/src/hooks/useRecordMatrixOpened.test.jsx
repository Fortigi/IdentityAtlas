// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { useRecordMatrixOpened } from './useRecordMatrixOpened';
import { makeWrapper, renderHook, waitFor } from '@ui/test-utils/renderWithProviders';

function mount(initialId, authFetch = vi.fn(async () => ({ ok: true, status: 204 }))) {
  const { wrapper } = makeWrapper({ auth: { authFetch } });
  const hook = renderHook(({ id }) => useRecordMatrixOpened(id), { wrapper, initialProps: { id: initialId } });
  return { ...hook, authFetch };
}
const urls = authFetch => authFetch.mock.calls.map(([url, opts]) => `${opts.method} ${url}`);

describe('useRecordMatrixOpened', () => {
  it('records nothing while no saved matrix is on screen', async () => {
    const { authFetch, rerender } = mount(null);
    rerender({ id: undefined });
    await Promise.resolve();
    expect(authFetch).not.toHaveBeenCalled();
  });

  it('records a saved matrix once when it arrives, not again on re-render', async () => {
    const { authFetch, rerender } = mount('sf-1');
    await waitFor(() => expect(authFetch).toHaveBeenCalledTimes(1));
    rerender({ id: 'sf-1' });
    rerender({ id: 'sf-1' });
    await Promise.resolve();
    expect(urls(authFetch)).toEqual(['POST /api/matrix/saved-filters/sf-1/opened']);
  });

  it('records each matrix it moves to', async () => {
    const { authFetch, rerender } = mount('sf-1');
    rerender({ id: 'sf-2' });
    await waitFor(() => expect(authFetch).toHaveBeenCalledTimes(2));
    expect(urls(authFetch)).toEqual([
      'POST /api/matrix/saved-filters/sf-1/opened',
      'POST /api/matrix/saved-filters/sf-2/opened',
    ]);
  });

  it('counts coming back to the same matrix after an unsaved one as a second open', async () => {
    const { authFetch, rerender } = mount('sf-1');
    rerender({ id: null });
    rerender({ id: 'sf-1' });
    await waitFor(() => expect(authFetch).toHaveBeenCalledTimes(2));
    expect(urls(authFetch)[1]).toBe('POST /api/matrix/saved-filters/sf-1/opened');
  });

  it('swallows a failed stamp, whether the request rejects or throws outright', async () => {
    const rejecting = mount('sf-1', vi.fn(() => Promise.reject(new Error('offline'))));
    await waitFor(() => expect(rejecting.authFetch).toHaveBeenCalledTimes(1));
    const throwing = mount('sf-2', vi.fn(() => { throw new Error('not signed in'); }));
    await waitFor(() => expect(throwing.authFetch).toHaveBeenCalledTimes(1));
    // Reaching here without an unhandled rejection is the assertion; the hook
    // must also stay usable afterwards.
    throwing.rerender({ id: 'sf-3' });
    await waitFor(() => expect(throwing.authFetch).toHaveBeenCalledTimes(2));
  });
});
