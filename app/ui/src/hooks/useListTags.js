import { useState, useEffect, useCallback } from 'react';
import { useDialog } from '@ui/components/dialogContext';
import { deleteTagMessage } from '@ui/components/tags/tagOverview';
import { TARGET_TEXT } from '@ui/components/tags/tagConversion';
import { NEW_TAG_COLOR } from '@ui/utils/colors';

/**
 * The tags of a list page: the tag list, the "+ New Tag" form, and tagging or
 * untagging the selected rows. Shared by the entity lists (useEntityPage) and
 * the Business roles list, so both tag the same way.
 *
 * @param {object} o
 * @param {Function} o.authFetch
 * @param {string}   o.entityType     - the /api/tags entity type ('user', 'resource', …)
 * @param {string}   [o.resourceType] - only the tags of this kind of resource (and tags on
 *                                      nothing yet), e.g. 'BusinessRole' on the Business roles page
 * @param {Set}      o.selected       - ids of the selected rows
 * @param {Function} o.onTagGone      - (tag) => void: a tag was deleted or converted; drop a filter on it
 * @param {Function} o.refresh        - reloads what shows tags (rows, filter values); may return a promise
 */
export default function useListTags({ authFetch, entityType, resourceType, selected, onTagGone, refresh }) {
  const dialog = useDialog();
  const [tags, setTags] = useState([]);
  const [showCreateTag, setShowCreateTag] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState(NEW_TAG_COLOR);
  const [actionTag, setActionTag] = useState('');
  const [busy, setBusy] = useState(false);

  const fetchTags = useCallback(() => {
    const kind = resourceType ? `&resourceType=${encodeURIComponent(resourceType)}` : '';
    return authFetch(`/api/tags?entityType=${entityType}${kind}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (data) setTags(data); })
      .catch((err) => console.error('Failed to fetch tags:', err));
  }, [authFetch, entityType, resourceType]);

  useEffect(() => { fetchTags(); }, [fetchTags]);

  const reloadAll = () => Promise.all([refresh(), fetchTags()]);

  // Runs `work` with the page marked busy, so its buttons cannot fire twice.
  const whileBusy = async (work) => {
    setBusy(true);
    try { await work(); } finally { setBusy(false); }
  };

  const postJson = (url, body) => authFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const createTag = async () => {
    if (!newTagName.trim()) return;
    await whileBusy(async () => {
      const res = await postJson('/api/tags', { name: newTagName.trim(), color: newTagColor, entityType });
      if (res.ok) {
        setNewTagName('');
        setShowCreateTag(false);
        await fetchTags();
      } else {
        const err = await res.json().catch(() => ({}));
        dialog.alert(err.error || 'Failed to create tag');
      }
    });
  };

  // Tags (assign) or untags (unassign) the selected rows with the chosen tag.
  const changeSelected = (action) => async () => {
    if (!actionTag || selected.size === 0) return;
    await whileBusy(async () => {
      await postJson(`/api/tags/${actionTag}/${action}`, { entityIds: [...selected] });
      setActionTag('');
      await reloadAll();
    });
  };

  const deleteTag = async (tagId) => {
    // Says which saved matrices and report views still filter on the tag.
    const deletedTag = tags.find(t => t.id === tagId);
    if (!(await dialog.confirm({ message: deleteTagMessage(deletedTag), confirmLabel: 'Delete', danger: true }))) return;
    await whileBusy(async () => {
      await authFetch(`/api/tags/${tagId}`, { method: 'DELETE' });
      if (deletedTag) onTagGone(deletedTag);
      await reloadAll();
    });
  };

  // A tag that became a unit or an application is no tag any more: drop a
  // filter on it and reload what showed it.
  const tagConverted = async (tag, result) => {
    onTagGone(tag);
    const tab = TARGET_TEXT[result?.contextCategory]?.tab;
    dialog.toast(`"${result?.displayName || tag.name}" is no longer a tag${tab ? `. You find it under Contexts → ${tab}` : ''}`, { variant: 'success' });
    await reloadAll();
  };

  return {
    tags, fetchTags,
    showCreateTag, setShowCreateTag, newTagName, setNewTagName, newTagColor, setNewTagColor,
    actionTag, setActionTag, busy, whileBusy,
    createTag,
    assignTag: changeSelected('assign'),
    removeTagFromSelected: changeSelected('unassign'),
    deleteTag, tagConverted, reloadAll,
  };
}
