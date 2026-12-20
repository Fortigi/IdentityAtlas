// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import {
  renderHook, act, waitFor, makeWrapper, makeAuthFetch, jsonResponse, screen, userEvent,
} from '@ui/test-utils/renderWithProviders';
import useListTags from '@ui/hooks/useListTags';

const TAGS = [
  { id: 't1', name: 'VIP', color: '#112233', assignmentCount: 2, mine: true },
  { id: 't2', name: 'SOX', color: '#445566', assignmentCount: 0, mine: true },
];

function setup({ handler, selected = new Set(['a', 'b']), resourceType } = {}) {
  const af = makeAuthFetch(handler || { '/api/tags': TAGS });
  const refresh = vi.fn(async () => {});
  const onTagGone = vi.fn();
  const { wrapper } = makeWrapper({ auth: { authFetch: af } });
  const { result } = renderHook(
    () => useListTags({ authFetch: af, entityType: 'resource', resourceType, selected, onTagGone, refresh }),
    { wrapper },
  );
  return { result, af, refresh, onTagGone };
}

const postsTo = (af, url) => af.mock.calls.filter(([u, o]) => u === url && o?.method === 'POST');

describe('useListTags', () => {
  it('loads the tags of its entity type', async () => {
    const { result, af } = setup();
    await waitFor(() => expect(result.current.tags).toEqual(TAGS));
    expect(af).toHaveBeenCalledWith('/api/tags?entityType=resource');
  });

  it('asks for one kind of resource tags when given one', async () => {
    const { result, af } = setup({ resourceType: 'Business Role' });
    await waitFor(() => expect(result.current.tags).toEqual(TAGS));
    expect(af).toHaveBeenCalledWith('/api/tags?entityType=resource&resourceType=Business%20Role');
  });

  it('keeps no tags when the tag list cannot be loaded', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = setup({ handler: () => { throw new Error('offline'); } });
    await waitFor(() => expect(err).toHaveBeenCalledWith('Failed to fetch tags:', expect.any(Error)));
    expect(result.current.tags).toEqual([]);
    err.mockRestore();
  });

  it('creates a tag with the chosen name and colour, then closes the form', async () => {
    const { result, af } = setup();
    await waitFor(() => expect(result.current.tags).toHaveLength(2));
    act(() => {
      result.current.setShowCreateTag(true);
      result.current.setNewTagName('  Finance  ');
      result.current.setNewTagColor('#ff0000');
    });
    await act(() => result.current.createTag());
    expect(JSON.parse(postsTo(af, '/api/tags')[0][1].body)).toEqual({ name: 'Finance', color: '#ff0000', entityType: 'resource' });
    expect(result.current.showCreateTag).toBe(false);
    expect(result.current.newTagName).toBe('');
    expect(result.current.busy).toBe(false);
  });

  it('sends nothing for a blank name', async () => {
    const { result, af } = setup();
    act(() => result.current.setNewTagName('   '));
    await act(() => result.current.createTag());
    expect(postsTo(af, '/api/tags')).toEqual([]);
  });

  it('says why a tag could not be created and keeps the form open', async () => {
    const { result } = setup({
      handler: (url, o) => (o?.method === 'POST'
        ? jsonResponse({ error: 'A tag with this name already exists for this entity type' }, { ok: false, status: 409 })
        : TAGS),
    });
    act(() => { result.current.setShowCreateTag(true); result.current.setNewTagName('VIP'); });
    await act(() => result.current.createTag());
    expect(await screen.findByText('A tag with this name already exists for this entity type')).toBeInTheDocument();
    expect(result.current.showCreateTag).toBe(true);
    expect(result.current.newTagName).toBe('VIP');
  });

  it('tags and untags the selected rows, then reloads the list and the tags', async () => {
    const { result, af, refresh } = setup();
    act(() => result.current.setActionTag('t1'));
    await act(() => result.current.assignTag());
    expect(postsTo(af, '/api/tags/t1/assign')[0][1].body).toBe(JSON.stringify({ entityIds: ['a', 'b'] }));
    expect(result.current.actionTag).toBe('');
    expect(refresh).toHaveBeenCalledTimes(1);

    act(() => result.current.setActionTag('t2'));
    await act(() => result.current.removeTagFromSelected());
    expect(postsTo(af, '/api/tags/t2/unassign')[0][1].body).toBe(JSON.stringify({ entityIds: ['a', 'b'] }));
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('does nothing without a chosen tag or without a selection', async () => {
    const none = setup();
    await act(() => none.result.current.assignTag());
    expect(none.refresh).not.toHaveBeenCalled();

    const empty = setup({ selected: new Set() });
    act(() => empty.result.current.setActionTag('t1'));
    await act(() => empty.result.current.removeTagFromSelected());
    expect(postsTo(empty.af, '/api/tags/t1/unassign')).toEqual([]);
    expect(empty.refresh).not.toHaveBeenCalled();
  });

  it('deletes a tag after confirmation and reports it gone', async () => {
    const { result, af, onTagGone, refresh } = setup();
    await waitFor(() => expect(result.current.tags).toHaveLength(2));
    let done;
    act(() => { done = result.current.deleteTag('t2'); });
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Delete' }));
    await act(() => done);
    expect(af).toHaveBeenCalledWith('/api/tags/t2', { method: 'DELETE' });
    expect(onTagGone).toHaveBeenCalledWith(TAGS[1]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('deletes nothing when the confirmation is cancelled', async () => {
    const { result, af, onTagGone } = setup();
    await waitFor(() => expect(result.current.tags).toHaveLength(2));
    let done;
    act(() => { done = result.current.deleteTag('t1'); });
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Cancel' }));
    await act(() => done);
    expect(af).not.toHaveBeenCalledWith('/api/tags/t1', expect.anything());
    expect(onTagGone).not.toHaveBeenCalled();
  });

  it('says where a converted tag went and reports it gone', async () => {
    const { result, onTagGone, refresh } = setup();
    await act(() => result.current.tagConverted(TAGS[0], { displayName: 'VIP app', contextCategory: 'LogicalApplication' }));
    expect(onTagGone).toHaveBeenCalledWith(TAGS[0]);
    expect(await screen.findByText(/"VIP app" is no longer a tag\. You find it under Contexts → Applications/)).toBeInTheDocument();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('names the tag itself when the conversion result has no name or known kind', async () => {
    const { result } = setup();
    await act(() => result.current.tagConverted(TAGS[1], null));
    expect(await screen.findByText('"SOX" is no longer a tag')).toBeInTheDocument();
  });
});
