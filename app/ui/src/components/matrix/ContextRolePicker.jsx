import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import { rolePickerOptions } from './contextRolePicker.helpers';

// "as Project manager": on a context condition of the matrix wizard, keep only
// the members who have that role in the context (ContextMembers.roleNames, from
// an uploaded list's role columns). Lists the role names the context — and with
// "incl. descendants" its whole subtree — holds, most used first. Not shown for
// a context whose members have no role names.

const SELECT = 'border rounded px-1 py-0 text-[10px] bg-white dark:bg-gray-800 dark:text-gray-200 dark:border-gray-600 max-w-[10rem]';

export default function ContextRolePicker({ contextId, includeChildren, value, onChange }) {
  const { authFetch } = useAuth();
  const { data } = useFetch(`/api/contexts/${contextId}/role-names?includeChildren=${!!includeChildren}`, {
    authFetch, transform: (d) => d?.data ?? [], initialData: [],
  });
  const options = rolePickerOptions(data, value);
  if (options.length === 0) return null;
  const chosen = Array.isArray(value) && value.length ? value[0] : '';
  return (
    <label className="inline-flex items-center gap-1 text-slate-500 dark:text-gray-400 text-[10px]">
      <span>as</span>
      <select aria-label="As role" value={chosen} className={SELECT} onChange={e => onChange(e.target.value ? [e.target.value] : [])}>
        <option value="">any role</option>
        {options.map(o => <option key={o.name} value={o.name}>{o.label}</option>)}
      </select>
    </label>
  );
}
