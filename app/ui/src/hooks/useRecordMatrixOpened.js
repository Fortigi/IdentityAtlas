// Tell the API that a saved matrix has just become the one on screen, so the
// "Open a matrix" table can say when each was last opened and by whom.
//
// One place rather than a call at every door: a saved matrix reaches the screen
// from the open list, the name menu, the wizard's loader, the org default and a
// bookmarked link, and all of them end as a matrix filter tagged with the saved
// matrix it came from. Watching that tag catches every one of them, including
// the next door somebody adds.
//
// Counted once per arrival: adjusting the matrix keeps the tag and records
// nothing; leaving it for an unsaved one and coming back is a second open.

import { useEffect, useRef } from 'react';
import { useAuth } from '@ui/auth/AuthGate';

export function useRecordMatrixOpened(savedFilterId) {
  const { authFetch } = useAuth();
  const recorded = useRef(null);

  useEffect(() => {
    if (!savedFilterId) { recorded.current = null; return; }
    if (recorded.current === savedFilterId) return;
    recorded.current = savedFilterId;
    // Best effort: a failed stamp must never get in the way of the matrix.
    Promise.resolve()
      .then(() => authFetch(`/api/matrix/saved-filters/${savedFilterId}/opened`, { method: 'POST' }))
      .catch(() => {});
  }, [savedFilterId, authFetch]);
}
