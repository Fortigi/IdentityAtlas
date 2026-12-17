import { useEffect, useMemo, useState } from 'react';
import usePersistedState from '@ui/hooks/usePersistedState';
import {
  buildColumnCatalog, defaultColumnKeys, visibleColumns, extraColumnKeys, toggleColumnKey, filterFieldsFromColumns,
} from '@ui/components/listColumns.helpers';
import { BUSINESS_ROLE_TABLE_COLUMNS } from './businessRoleTableColumns';

export const BUSINESS_ROLE_COLUMNS_KEY = 'iatlas.list.businessRole.columns';

// Labels for Resources columns that read better than the column name made readable.
const FIELD_LABELS = { description: 'Description', externalId: 'External ID', __system: 'System' };

// The Business roles page's column choice, as on the other list pages: what
// the picker offers (the page's own columns plus the fields business roles
// carry), what is shown, and the added keys the list fetch must ask for. The
// choice is kept in localStorage; null means the page's defaults.
export default function useBusinessRoleColumns(authFetch) {
  const [available, setAvailable] = useState([]);
  useEffect(() => {
    let live = true;
    authFetch('/api/access-package-columns')
      .then(res => (res.ok ? res.json() : []))
      .then(data => { if (live && Array.isArray(data)) setAvailable(data); })
      .catch(err => console.error('Failed to fetch business role columns:', err));
    return () => { live = false; };
  }, [authFetch]);

  const [stored, setStored] = usePersistedState(BUSINESS_ROLE_COLUMNS_KEY, null, { local: true });
  const chosenKeys = Array.isArray(stored) ? stored : defaultColumnKeys(BUSINESS_ROLE_TABLE_COLUMNS);
  const catalog = useMemo(
    () => buildColumnCatalog(BUSINESS_ROLE_TABLE_COLUMNS, filterFieldsFromColumns(available, FIELD_LABELS), null),
    [available],
  );

  return {
    catalog,
    chosenKeys,
    shownColumns: visibleColumns(catalog, chosenKeys),
    extraKeys: extraColumnKeys(chosenKeys, BUSINESS_ROLE_TABLE_COLUMNS),
    toggle: (key) => setStored(toggleColumnKey(chosenKeys, key)),
    reset: () => setStored(null),
  };
}
