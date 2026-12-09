import { useState } from 'react';
import { useDialog } from '@ui/components/dialogContext';
import { deleteListMessage } from './deleteList.helpers';

// Delete an uploaded list from its tree's ⋯ menu: read what the list holds,
// say so in a confirmation, then delete it. A list is its trees of every kind
// (people, accounts, resources) and its system — all go together, so the
// confirmation counts them rather than the one tree the menu was opened on.

async function answerOf(response) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`);
  return body;
}

export function useDeleteUploadedList({ authFetch, onDeleted }) {
  const dialog = useDialog();
  const [error, setError] = useState(null);

  async function deleteList(root) {
    const url = `/api/contexts/uploads/${root.scopeSystemId}`;
    setError(null);
    try {
      const list = await answerOf(await authFetch(`${url}/contents`));
      const ok = await dialog.confirm({
        title: 'Delete this list',
        message: deleteListMessage(list.displayName, list.contents),
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!ok) return;
      await answerOf(await authFetch(url, { method: 'DELETE' }));
      dialog.toast(`Deleted "${list.displayName}"`, { variant: 'success' });
      onDeleted?.(root);
    } catch (e) {
      setError(e.message || 'Delete failed');
    }
  }

  return { deleteList, error };
}
