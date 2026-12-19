import { useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import { useDebouncedValue } from '@ui/hooks/useDebouncedValue';
import Stepper from '@ui/components/Stepper';
import Button from '@ui/components/ui/Button';
import ErrorBox from '@ui/components/ui/ErrorBox';
import Modal from '@ui/components/ui/Modal';
import Notice from '@ui/components/ui/Notice';
import { inputClass } from '@ui/components/ui/inputStyles';
import { usedInSummary } from './tagOverview';
import { TARGET_TEXT, kindNoun, blockedReason, conversionBody, canLeaveStep } from './tagConversion';

const STEPS = [{ n: 1, label: 'What it becomes' }, { n: 2, label: 'Where it goes' }, { n: 3, label: 'Confirm' }];
// One pickable card of step 1. Its two states are the `selected` and
// `secondary` button recipes, so a chosen card and a pressed toggle anywhere
// else in the app are the same tint.
const CARD = 'block w-full text-left p-3 rounded-lg border';
const CARD_ON = 'border-info/40 bg-info/10';
const CARD_OFF = 'border-border hover:bg-surface-raised';

// Step 1 — organisation unit or application. An option the tag's members do
// not fit stays visible, greyed out, with the reason.
function StepWhat({ info, to, onPick }) {
  return (
    <div className="space-y-2" role="radiogroup" aria-label="What the tag becomes">
      {info.options.map(o => {
        const text = TARGET_TEXT[o.to];
        const blocked = blockedReason(o, info);
        return (
          <button
            key={o.to}
            role="radio"
            aria-checked={to === o.to}
            disabled={Boolean(blocked)}
            onClick={() => onPick(o.to)}
            className={`${CARD} ${to === o.to ? CARD_ON : CARD_OFF} disabled:opacity-60 disabled:cursor-not-allowed`}
          >
            <span className="block text-sm font-medium text-text">{text.label}</span>
            <span className="block text-xs mt-0.5 text-text-muted">{text.what}</span>
            {blocked && <span className="block text-xs mt-1 text-warning">{blocked}</span>}
          </button>
        );
      })}
    </div>
  );
}

// Step 2 — a tree of its own, or under an existing unit of the same kind.
function StepWhere({ info, to, placement, parent, onPlacement, onParent }) {
  const { authFetch } = useAuth();
  const [search, setSearch] = useState('');
  const debounced = useDebouncedValue(search, 300);
  const qs = new URLSearchParams({ contextCategory: to, targetType: info.targetType });
  if (debounced.trim()) qs.set('search', debounced.trim());
  const { data, loading, error } = useFetch(`/api/contexts?${qs}`, {
    authFetch,
    enabled: placement === 'under',
    transform: (d) => (d.data || []).filter(c => c.id !== info.id),
    initialData: [],
  });
  const text = TARGET_TEXT[to];

  return (
    <div className="space-y-3 text-sm text-text">
      <label className="flex items-start gap-2">
        <input type="radio" name="placement" checked={placement === 'top'} onChange={() => onPlacement('top')} className="mt-1" />
        <span>
          <span className="font-medium">On its own, at the top level</span>
          <span className="block text-xs text-text-muted">It shows under Contexts → {text.tab} as a tree of its own. You can still move it later.</span>
        </span>
      </label>
      <label className="flex items-start gap-2">
        <input type="radio" name="placement" checked={placement === 'under'} onChange={() => onPlacement('under')} className="mt-1" />
        <span>
          <span className="font-medium">Under an existing {text.label.toLowerCase()}</span>
          <span className="block text-xs text-text-muted">Only ones that also group {kindNoun(info.targetType)} are offered.</span>
        </span>
      </label>

      {placement === 'under' && (
        <div className="ml-6">
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            aria-label="Search for the parent"
            placeholder="Search by name to look inside trees..."
            className={inputClass('sm', 'w-full')}
          />
          <ErrorBox message={error && `Couldn't load: ${error.message}`} />
          <ul className="mt-2 max-h-56 overflow-auto border border-border rounded divide-y divide-border" aria-label="Possible parents">
            {data.slice(0, 100).map(c => (
              <li key={c.id}>
                <button
                  onClick={() => onParent({ id: c.id, displayName: c.displayName })}
                  aria-pressed={parent?.id === c.id}
                  className={`w-full text-left px-2 py-1.5 text-xs ${parent?.id === c.id ? 'bg-info/10 font-medium' : 'hover:bg-surface-raised'}`}
                >
                  {c.displayName}
                  <span className="ml-2 text-text-muted">{c.contextType} · {c.totalMemberCount ?? 0} members</span>
                </button>
              </li>
            ))}
            {!loading && data.length === 0 && (
              <li className="px-2 py-2 text-xs text-text-muted">
                {debounced.trim() ? 'Nothing matches.' : `There is no ${text.label.toLowerCase()} for ${kindNoun(info.targetType)} yet.`}
              </li>
            )}
          </ul>
          {data.length > 100 && <p className="text-xs mt-1 text-text-muted">Showing the first 100; search to narrow down.</p>}
        </div>
      )}
    </div>
  );
}

// Step 3 — the name, and in plain words what is about to happen.
function StepConfirm({ info, to, placement, parent, name, onName }) {
  const text = TARGET_TEXT[to];
  const summary = usedInSummary(info.usedIn);
  return (
    <div className="space-y-3 text-sm text-text">
      <div>
        <label htmlFor="convert-tag-name" className="block text-xs font-medium text-text">Name</label>
        <input
          id="convert-tag-name"
          type="text"
          value={name}
          onChange={e => onName(e.target.value)}
          className={inputClass('md', 'mt-0.5 w-full')}
        />
      </div>
      <ul className="list-disc ml-5 space-y-1 text-xs">
        <li>&quot;{info.name}&quot; becomes {text.a}{placement === 'under' && parent ? `, under "${parent.displayName}"` : ', at the top level'}.</li>
        <li>Its {info.memberCount} {kindNoun(info.targetType)} stay in it.</li>
        <li>It leaves the tag row and the tag filter of the lists, and loses its colour. You find it under Contexts → {text.tab}.</li>
        <li>
          {summary
            ? `It is used in ${summary} (${info.usedIn.map(r => r.name).join(', ')}). They keep working: they refer to it by id, not by being a tag.`
            : 'No saved matrix or report view uses it.'}
        </li>
      </ul>
      <Notice variant="warning">
        This cannot be undone here: {text.a} cannot be turned back into a tag.
      </Notice>
    </div>
  );
}

/**
 * Step by step: turn a tag into an organisation unit or an application.
 * Props: tag ({ id, name }), onClose(), onConverted(result).
 */
export default function ConvertTagWizard({ tag, onClose, onConverted }) {
  const { authFetch } = useAuth();
  const { data: info, loading, error: loadError } = useFetch(`/api/tags/${tag.id}/conversion`, { authFetch });
  const [step, setStep] = useState(1);
  const [to, setTo] = useState(null);
  const [placement, setPlacement] = useState('top');
  const [parent, setParent] = useState(null);
  const [name, setName] = useState(tag.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  // Another target has other possible parents: a chosen one no longer applies.
  const pickTarget = (next) => { if (next !== to) { setTo(next); setParent(null); setPlacement('top'); } };

  const convert = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch(`/api/tags/${tag.id}/convert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(conversionBody({ to, placement, parent, name, originalName: tag.name })),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setError(body.error || `Converting failed (${res.status})`); return; }
      onConverted(body);
    } catch (err) {
      setError(err.message || 'Converting failed');
    } finally {
      setBusy(false);
    }
  };

  const state = { to, placement, parent, name };
  return (
    <Modal title={`Convert tag "${tag.name}"`} subtitle="Turn a tag that is really a unit or an application into one." onClose={onClose} width={640} dismissOnBackdrop={false}>
      {loading && <p className="text-sm py-6 text-center text-text-muted">Loading...</p>}
      <ErrorBox message={loadError && `Couldn't load this tag: ${loadError.message}`} />
      {info && (
        <>
          <div className="mb-4"><Stepper steps={STEPS} current={step} onStepClick={setStep} /></div>
          {step === 1 && <StepWhat info={info} to={to} onPick={pickTarget} />}
          {step === 2 && <StepWhere info={info} to={to} placement={placement} parent={parent} onPlacement={setPlacement} onParent={setParent} />}
          {step === 3 && <StepConfirm info={info} to={to} placement={placement} parent={parent} name={name} onName={setName} />}
          <ErrorBox message={error} />
          <div className="flex justify-between mt-4">
            <Button variant="secondary" onClick={step === 1 ? onClose : () => setStep(step - 1)} disabled={busy}>{step === 1 ? 'Cancel' : 'Back'}</Button>
            {step < 3
              ? <Button onClick={() => setStep(step + 1)} disabled={!canLeaveStep(step, state)}>Next</Button>
              : <Button onClick={convert} disabled={busy || !canLeaveStep(3, state)}>{busy ? 'Converting...' : 'Convert'}</Button>}
          </div>
        </>
      )}
    </Modal>
  );
}
