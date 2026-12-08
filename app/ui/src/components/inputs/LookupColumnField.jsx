// A list-of-fields parameter picked with the column dialog (ColumnField /
// ColumnPicker) instead of a type-ahead: the schema marks it `x-columnPicker`
// beside its `x-lookup`. The lookup source is a closed list (it declares
// `maxLimit` on the server), so it is fetched whole once per dependency value
// and grouped by the `group` each option carries — the Entitlement Pivot
// report's "Entitlement owner ›", "Context ›" and attribute groups.

import { useEffect, useReducer } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import ColumnField from '@ui/components/ColumnField';
import { catalogFromLookup } from '@ui/components/ColumnField.helpers';
import { dependencyQuery } from './EntityLookup.helpers';

// The server caps this per source; the access-review fields allow 1000.
const ALL = 1000;

export default function LookupColumnField({ source, value = [], onChange, defaultValue = [], dependsOn, title }) {
  const { authFetch } = useAuth();
  const extra = dependencyQuery(dependsOn);
  const [options, setOptions] = useReducer((_, v) => v, []);
  const [known, addKnown] = useReducer((prev, list) => ({ ...prev, ...Object.fromEntries(list.map(o => [o.value, o.label])) }), {});

  useEffect(() => {
    let cancelled = false;
    authFetch(`/api/lookups/${encodeURIComponent(source)}?q=&limit=${ALL}${extra}`)
      .then(r => (r.ok ? r.json() : { data: [] }))
      .then(body => { if (!cancelled) setOptions(Array.isArray(body?.data) ? body.data : []); })
      .catch(() => { if (!cancelled) setOptions([]); });
    return () => { cancelled = true; };
  }, [authFetch, source, extra]);

  // A chosen field the list no longer holds (an attribute the picked contexts
  // stopped carrying) is named by the source, so its chip reads as a name.
  const offered = new Set(options.map(o => o.value));
  const unresolved = value.filter(v => !offered.has(v) && !known[v]).join(',');
  useEffect(() => {
    if (!unresolved) return undefined;
    let cancelled = false;
    authFetch(`/api/lookups/${encodeURIComponent(source)}?ids=${encodeURIComponent(unresolved)}${extra}`)
      .then(r => (r.ok ? r.json() : { data: [] }))
      .then(body => { if (!cancelled) addKnown(Array.isArray(body?.data) ? body.data : []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [authFetch, source, unresolved, extra]);

  return (
    <ColumnField
      catalog={catalogFromLookup(options)}
      chosenKeys={value}
      knownLabels={known}
      onChange={onChange}
      onReset={() => onChange(defaultValue)}
      buttonLabel="Choose…"
      title={title || 'Columns'}
      subtitle="Pick the fields to show. Open a linked item (Entitlement owner, Context) to show any of its fields and attributes."
    />
  );
}
