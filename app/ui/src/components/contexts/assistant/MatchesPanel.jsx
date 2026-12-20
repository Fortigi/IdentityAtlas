// Context builder — the objects the terms find: exclude one, include one a term does not
// find, and see why each is there.

import { useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import Badge from '@ui/components/ui/Badge';
import Button from '@ui/components/ui/Button';
import { buttonClass } from '@ui/components/ui/buttonStyles';
import { inputClass } from '@ui/components/ui/inputStyles';
import { rowAction } from './recipeDraft';

const MAX_ROWS = 300;

const VIEWS = [
  { key: 'in', label: 'In the context', statuses: ['member', 'included'] },
  { key: 'excluded', label: 'Excluded', statuses: ['excluded'] },
  { key: 'candidate', label: 'Found only by dropped terms', statuses: ['candidate'] },
];

// A row's status as the shared status pill: added by hand is a note about the
// row, excluded says it was taken out.
const STATUS_BADGE = {
  included: { text: 'added by hand', variant: 'info' },
  excluded: { text: 'excluded', variant: 'danger' },
};

function HitChips({ hits, fieldLabels }) {
  return hits.map(h => (
    <Badge key={h.term} variant={h.accepted ? 'info' : 'neutral'} className="mr-1"
      title={`in ${h.fields.map(f => fieldLabels[f] || f).join(', ')}`}>
      {h.term}{h.fields.includes('displayName') ? '' : ` (${(fieldLabels[h.fields[0]] || h.fields[0]).toLowerCase()})`}
    </Badge>
  ));
}

function MatchRow({ m, fieldLabels, onChoose, onOpen }) {
  const action = rowAction(m.status);
  const badge = STATUS_BADGE[m.status];
  return (
    <tr className="align-top">
      <td className="px-3 py-1.5">
        <Button variant="link" size="heading" className="text-left" onClick={() => onOpen(m)}>{m.displayName}</Button>
        {badge && <Badge variant={badge.variant} className="ml-2">{badge.text}</Badge>}
        {m.description && <div className="max-w-xl truncate text-xs text-text-muted" title={m.description}>{m.description}</div>}
      </td>
      <td className="px-3 py-1.5 text-xs text-text-muted">{m.resourceType}{m.systemName ? ` · ${m.systemName}` : ''}</td>
      <td className="px-3 py-1.5"><HitChips hits={m.hits} fieldLabels={fieldLabels} /></td>
      <td className="px-3 py-1.5 text-right">
        <Button variant="ghost" size="md" onClick={() => onChoose(m.id, action.choice)}>{action.label}</Button>
      </td>
    </tr>
  );
}

function AddByName({ include, resourceTypes, onChoose }) {
  const { authFetch } = useAuth();
  const [text, setText] = useState('');
  const [found, setFound] = useState(null);

  const search = async (e) => {
    e.preventDefault();
    const res = await authFetch(`/api/context-assistant/lookup?q=${encodeURIComponent(text.trim())}`);
    const body = await res.json().catch(() => ({}));
    // Only kinds of object the context searches: anything else would never show up in it.
    setFound(res.ok ? (body.data || []).filter(f => resourceTypes.includes(f.type)) : []);
  };

  return (
    <div className="space-y-1">
      <form onSubmit={search} className="flex flex-wrap items-center gap-2">
        <label htmlFor="ctx-add-object" className="sr-only">Find an object to include by hand</label>
        <input id="ctx-add-object" value={text} onChange={e => setText(e.target.value)} placeholder="Include by name…"
          className={inputClass('md')} />
        <Button type="submit" variant="secondary" size="toolbar" disabled={text.trim().length < 2}>Find</Button>
      </form>
      {found && found.length === 0 && <p className="text-xs text-text-muted">Nothing found.</p>}
      {found?.map(f => (
        <div key={f.id} className="flex items-center gap-2 text-sm text-text">
          <span>{f.name}</span><span className="text-xs text-text-muted">{f.type}</span>
          {include.includes(f.id)
            ? <span className="text-xs text-text-muted">included</span>
            : <Button variant="link" size="md" onClick={() => onChoose(f.id, 'include')}>Include</Button>}
        </div>
      ))}
    </div>
  );
}

/**
 * @param {object}   props
 * @param {object}   [props.evaluation]  the evaluate answer
 * @param {object}   props.recipe
 * @param {object}   props.fieldLabels
 * @param {Function} props.onChoose      (id, 'include'|'exclude'|'auto')
 * @param {Function} props.onOpenDetail
 */
export default function MatchesPanel({ evaluation, recipe, fieldLabels, onChoose, onOpenDetail }) {
  const [view, setView] = useState('in');
  const matches = evaluation?.matches || [];
  const counts = Object.fromEntries(VIEWS.map(v => [v.key, matches.filter(m => v.statuses.includes(m.status)).length]));
  const shown = matches.filter(m => VIEWS.find(v => v.key === view).statuses.includes(m.status));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2" role="tablist">
        {VIEWS.map(v => (
          <button key={v.key} type="button" role="tab" aria-selected={view === v.key} onClick={() => setView(v.key)}
            className={buttonClass(view === v.key ? 'primary' : 'subtle', 'pill')}>
            {v.label} ({counts[v.key]})
          </button>
        ))}
        {evaluation && <span className="text-xs text-text-muted">of {evaluation.scopeTotal} {recipe.resourceTypes.join(' / ').toLowerCase()} objects in scope</span>}
      </div>
      {evaluation?.truncated && <p className="text-xs text-warning">More objects matched than can be shown; narrow the terms.</p>}
      {shown.length === 0 ? (
        <p className="text-xs text-text-muted">Nothing here.</p>
      ) : (
        <div className="overflow-x-auto rounded border border-border">
          <table className="min-w-full divide-y divide-border text-sm">
            <thead className="bg-surface-raised text-left text-xs text-text-muted">
              <tr><th className="px-3 py-1.5">Name</th><th className="px-3 py-1.5">Type</th><th className="px-3 py-1.5">Found by</th><th className="px-3 py-1.5" /></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {shown.slice(0, MAX_ROWS).map(m => (
                <MatchRow key={m.id} m={m} fieldLabels={fieldLabels} onChoose={onChoose}
                  onOpen={row => onOpenDetail?.('resource', row.id, row.displayName)} />
              ))}
            </tbody>
          </table>
          {shown.length > MAX_ROWS && <p className="px-3 py-2 text-xs text-text-muted">Showing the first {MAX_ROWS} of {shown.length}.</p>}
        </div>
      )}
      <AddByName include={recipe.include} resourceTypes={recipe.resourceTypes} onChoose={onChoose} />
    </div>
  );
}
