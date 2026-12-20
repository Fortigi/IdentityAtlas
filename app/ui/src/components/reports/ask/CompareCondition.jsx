// PROTOTYPE — editor row for a "compare with a reference" condition.
//
// Reads as a sentence: has [exactly the same] [members] as [resource] "[name]".
// The name box suggests matching records from GET /api/nl-reports/lookup; typing
// a new name drops the previously resolved id, so the server resolves it again.

import { useId } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import { inputClass } from '@ui/components/ui/inputStyles';
import { referenceEntities } from './CompareCondition.helpers';

export default function CompareCondition({ entity, condition, catalog, onChange, onRemove, RemoveButton }) {
  const { authFetch } = useAuth();
  const listId = useId();
  const { reference } = condition;
  const relations = catalog.entities[entity].compareRelations;
  const refEntities = referenceEntities(catalog, entity, condition.relation);
  const q = (reference.name || '').trim();

  const { data: suggestions } = useFetch(
    q.length >= 2 ? `/api/nl-reports/lookup?entity=${encodeURIComponent(reference.entity)}&q=${encodeURIComponent(q)}` : null,
    { authFetch, enabled: q.length >= 2, initialData: [], transform: d => d.data || [] },
  );

  const setReference = (patch) => {
    const next = { ...reference, ...patch };
    delete next.id; // any edit means the name must be resolved again
    delete next.type;
    onChange({ ...condition, reference: next });
  };

  const setRelation = (relation) => {
    const valid = referenceEntities(catalog, entity, relation);
    const refEntity = valid.includes(reference.entity) ? reference.entity : valid[0];
    onChange({ ...condition, relation, reference: { entity: refEntity, name: reference.name } });
  };

  const setMeasure = (measure) => {
    const next = { ...condition, measure };
    if (measure === 'similar') next.minSimilarity = condition.minSimilarity ?? 80;
    else delete next.minSimilarity;
    onChange(next);
  };

  const relLabel = (name) => catalog.entities[entity].relations.find(r => r.name === name)?.label || name;

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-text">
      <span>has</span>
      <select aria-label="Comparison" className={inputClass('md')} value={condition.measure} onChange={e => setMeasure(e.target.value)}>
        {Object.entries(catalog.compareMeasures).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </select>
      {condition.measure === 'similar' && (
        <input aria-label="Minimum similarity percentage" type="number" min="1" max="100" className={inputClass('md', 'w-20')}
          value={condition.minSimilarity ?? 80} onChange={e => onChange({ ...condition, minSimilarity: Number(e.target.value) })} />
      )}
      <select aria-label="Compared relation" className={inputClass('md')} value={condition.relation} onChange={e => setRelation(e.target.value)}>
        {relations.map(r => <option key={r} value={r}>{relLabel(r)}</option>)}
      </select>
      <span>as</span>
      <select aria-label="Reference type" className={inputClass('md')} value={reference.entity} onChange={e => setReference({ entity: e.target.value })}>
        {refEntities.map(n => <option key={n} value={n}>{catalog.entities[n].label.toLowerCase()}</option>)}
      </select>
      <input aria-label="Reference name" list={listId} className={inputClass('md', 'w-64')} value={reference.name}
        placeholder="name, e.g. Fortigi - Algemeen - Maten" onChange={e => setReference({ name: e.target.value })} />
      <datalist id={listId}>
        {suggestions.map(s => <option key={s.id} value={s.name}>{s.type}</option>)}
      </datalist>
      {reference.id && <span className="text-xs text-success" title={reference.type}>✓ found</span>}
      <RemoveButton onRemove={onRemove} />
    </div>
  );
}
