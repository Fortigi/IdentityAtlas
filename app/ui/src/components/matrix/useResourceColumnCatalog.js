import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { buildColumnCatalog, columnsToFilterFields } from '@ui/components/listColumns.helpers';

// The resource fields the matrix can show as extra columns: the same catalog
// the Resources page's Columns dialog offers (/api/resource-columns) —
// attributes, extended attributes, the source system, and fields of linked
// objects (Owners › Department, Applications › Accountable › Name).
//
// The name, type and description are fixed matrix columns, and tags are part
// of its Contexts column, so none of them is offered again.
const FIXED_COLUMNS = [{ key: 'displayName' }, { key: 'description' }, { key: 'resourceType' }];
const TAG_FIELD = '__resourceTag';
const COLUMNS_URL = '/api/resource-columns';

export function resourceColumnCatalog(discovered) {
  return buildColumnCatalog(FIXED_COLUMNS, columnsToFilterFields(discovered), TAG_FIELD)
    .filter(c => !c.builtIn);
}

// key → label for every catalog entry ("Owners › Department").
export function catalogLabels(catalog) {
  return new Map((catalog || []).map(c => [c.key, c.label]));
}

// One fetch per page load: the wizard and the grid both ask, and the list does
// not change while a matrix is open. A failed fetch is forgotten so the next
// caller can retry.
let cached = null;
function loadColumns(authFetch) {
  if (!cached) {
    cached = authFetch(COLUMNS_URL)
      .then(r => (r.ok ? r.json() : []))
      .then(body => (Array.isArray(body) ? body : []))
      .catch(() => { cached = null; return []; });
  }
  return cached;
}
export function resetResourceColumnCatalog() { cached = null; }

// { catalog, labels, loading }. `enabled: false` fetches nothing (a matrix
// without extra columns never needs the list).
export function useResourceColumnCatalog({ enabled = true } = {}) {
  const { authFetch } = useAuth();
  const [discovered, setDiscovered] = useState(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    loadColumns(authFetch).then(cols => { if (!cancelled) setDiscovered(cols); });
    return () => { cancelled = true; };
  }, [enabled, authFetch]);
  return useMemo(() => {
    const catalog = discovered ? resourceColumnCatalog(discovered) : [];
    return { catalog, labels: catalogLabels(catalog), loading: enabled && discovered === null };
  }, [discovered, enabled]);
}
