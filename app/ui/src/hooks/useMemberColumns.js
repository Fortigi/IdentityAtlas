import usePersistedState from './usePersistedState';
import { memberColumnSet, memberColumnCatalog, chosenMemberColumnKeys } from '@ui/components/ContextRelationshipsTab.helpers';
import { toggleColumnKey } from '@ui/components/listColumns.helpers';

// One stored choice for every context's member table, per column set
// ({ Resource: [...], BusinessRole: [...], ... }): a reader who hides
// Description on one role portfolio has it hidden on the next one too. One
// object rather than a storage key per set, because the set is only known once
// the members have loaded (a role portfolio reads as Resource while empty).
export const MEMBER_COLUMNS_STORAGE_KEY = 'iatlas.contextMembers.columns';

const asObject = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

/**
 * The Columns choice for a members table: the picker's catalog, the keys shown
 * now, and toggle / reset, which change only this column set's entry.
 */
export default function useMemberColumns(targetType, members) {
  const set = memberColumnSet(targetType, members);
  const [stored, setStored] = usePersistedState(MEMBER_COLUMNS_STORAGE_KEY, null, { local: true });
  const chosenKeys = chosenMemberColumnKeys(stored, set);
  return {
    catalog: memberColumnCatalog(set),
    chosenKeys,
    onToggle: (key) => setStored(prev => ({ ...asObject(prev), [set]: toggleColumnKey(chosenKeys, key) })),
    onReset: () => setStored(prev => {
      const { [set]: _dropped, ...rest } = asObject(prev);
      return rest;
    }),
  };
}
