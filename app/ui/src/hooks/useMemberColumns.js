import { useEffect, useState } from 'react';
import usePersistedState from './usePersistedState';
import {
  memberColumnSet, memberColumnCatalog, chosenMemberColumnKeys, extraMemberColumnKeys, MEMBER_FIELD_SOURCES,
} from '@ui/components/ContextRelationshipsTab.helpers';
import { toggleColumnKey, filterFieldsFromColumns } from '@ui/components/listColumns.helpers';

// One stored choice for every context's member table, per column set
// ({ Resource: [...], BusinessRole: [...], ... }): a reader who hides
// Description on one role portfolio has it hidden on the next one too. One
// object rather than a storage key per set, because the set is only known once
// the members have loaded (a role portfolio reads as Resource while empty).
export const MEMBER_COLUMNS_STORAGE_KEY = 'iatlas.contextMembers.columns';

const asObject = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

// The fields and linked items the entity list of this kind of member offers,
// read from its columns endpoint once members are on the page. A reader who may
// not read it (a context owner: 403) or a failed read gets no extra fields —
// the table's own columns still work.
function useMemberFields(authFetch, source) {
  const [loaded, setLoaded] = useState({ source: null, fields: [] });
  useEffect(() => {
    if (!source || !authFetch) return undefined;
    let live = true;
    Promise.resolve()
      .then(() => authFetch(source))
      .then(res => (res?.ok ? res.json() : []))
      .catch(() => [])
      .then(columns => { if (live) setLoaded({ source, fields: filterFieldsFromColumns(Array.isArray(columns) ? columns : []) }); });
    return () => { live = false; };
  }, [authFetch, source]);
  return loaded.source === source ? loaded.fields : [];
}

/**
 * The Columns choice for a members table: the picker's catalog (own columns,
 * then fields and linked items), the keys shown now, the extra keys the API
 * must supply, and toggle / reset, which change only this column set's entry.
 */
export default function useMemberColumns(targetType, members, authFetch) {
  const set = memberColumnSet(targetType, members);
  const [stored, setStored] = usePersistedState(MEMBER_COLUMNS_STORAGE_KEY, null, { local: true });
  const fields = useMemberFields(authFetch, members.length > 0 ? MEMBER_FIELD_SOURCES[set] : null);
  const chosenKeys = chosenMemberColumnKeys(stored, set);
  return {
    catalog: memberColumnCatalog(set, fields),
    chosenKeys,
    extraKeys: extraMemberColumnKeys(set, chosenKeys),
    onToggle: (key) => setStored(prev => ({ ...asObject(prev), [set]: toggleColumnKey(chosenKeys, key) })),
    onReset: () => setStored(prev => {
      const { [set]: _dropped, ...rest } = asObject(prev);
      return rest;
    }),
  };
}
