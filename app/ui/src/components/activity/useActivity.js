// Loads one Activity tab's data. `null` while loading; the given empty answer when
// the request fails or is refused (a tab that cannot load shows "nothing recorded",
// never an error page).

import { useEffect, useState } from 'react';

export default function useActivity(authFetch, url, empty) {
  // The answer is kept with the url it belongs to, so an answer for the previous
  // url reads as "still loading" without a state reset inside the effect.
  const [loaded, setLoaded] = useState(null);

  useEffect(() => {
    if (!url) return undefined;
    let cancelled = false;
    const keep = (data) => { if (!cancelled) setLoaded({ url, data: data || empty }); };
    authFetch(url)
      .then(r => (r.ok ? r.json() : null))
      .then(keep)
      .catch(() => keep(null));
    return () => { cancelled = true; };
    // `empty` is a module constant of the caller, never a new object per render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authFetch, url]);

  if (!url) return empty;
  return loaded && loaded.url === url ? loaded.data : null;
}
