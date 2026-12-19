import { useRef, useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import Button from '@ui/components/ui/Button';
import ErrorBox from '@ui/components/ui/ErrorBox';
import Field from '@ui/components/ui/Field';
import Modal from '@ui/components/ui/Modal';
import { inputClass } from '@ui/components/ui/inputStyles';
import { KIND_LABELS, RELATION_LABELS, MEMBERSHIP_LABELS, PERSON_KINDS, manualClaimBody, manualClaimReady, sourceLabel } from './claims.helpers';

// ─── Add a claim by hand ─────────────────────────────────────────────────
// The way to record what an interview says without a model (and next to one).
// The transcript is shown read-only; select the words a claim rests on and
// "Use the selection as quote" copies them (the API checks the quote is a
// verbatim part of the transcript). POST /api/contexts/:id/interviews/:iv/claims;
// the claim is proposed, and then reviewed like any other.

const INPUT = inputClass('md', 'mt-1 w-full');
const EMPTY = { kind: 'description', value: '', subject: '', relation: 'owner', membership: 'left', attribute: '', periodText: '', quote: '' };

export default function ManualClaimForm({ contextId, interview, onAdded, onClose }) {
  const { authFetch } = useAuth();
  const { data } = useFetch(`/api/contexts/${contextId}/interviews/${interview.id}`, { authFetch });
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const transcriptRef = useRef(null);
  const set = (key) => (e) => setForm(f => ({ ...f, [key]: e.target.value }));

  function takeSelection() {
    const el = transcriptRef.current;
    if (!el) return;
    const picked = el.value.slice(el.selectionStart, el.selectionEnd).trim();
    if (picked) setForm(f => ({ ...f, quote: picked }));
  }

  async function submit() {
    setBusy(true); setError(null);
    try {
      const r = await authFetch(`/api/contexts/${contextId}/interviews/${interview.id}/claims`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(manualClaimBody(form)),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
      onAdded();
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Add a claim" subtitle={`From the ${sourceLabel(interview)}`} onClose={onClose} width={620} dismissOnBackdrop={false}>
      <div className="space-y-2">
        <label htmlFor="manual-claim-transcript" className="block text-xs font-medium text-text">Transcript</label>
        <textarea id="manual-claim-transcript" ref={transcriptRef} readOnly rows={8} value={data?.transcript ?? 'Loading…'}
          className="w-full rounded border border-border bg-canvas px-2 py-1 font-mono text-xs text-text" />
        <Button variant="secondary" onClick={takeSelection}>Use the selection as quote</Button>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Kind">
            <select aria-label="Kind" className={INPUT} value={form.kind} onChange={set('kind')}>
              {Object.entries(KIND_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          {PERSON_KINDS.has(form.kind) && (
            <Field label="Person"><input aria-label="Person" className={INPUT} value={form.subject} onChange={set('subject')} /></Field>
          )}
          {form.kind === 'property' && (
            <Field label="Attribute"><input aria-label="Attribute" className={INPUT} value={form.attribute} onChange={set('attribute')} /></Field>
          )}
        </div>
        {form.kind === 'role' && (
          <Field label="What they are to it">
            <select aria-label="What they are to it" className={INPUT} value={form.relation} onChange={set('relation')}>
              {Object.entries(RELATION_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
        )}
        {form.kind === 'membership' && (
          <Field label="In it now?">
            <select aria-label="In it now?" className={INPUT} value={form.membership} onChange={set('membership')}>
              {Object.entries(MEMBERSHIP_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
        )}
        <Field label="What it says"><input aria-label="What it says" className={INPUT} value={form.value} onChange={set('value')} /></Field>
        <Field label="Period, as said"><input aria-label="Period, as said" className={INPUT} value={form.periodText} onChange={set('periodText')} /></Field>
        <Field label="Quote"><textarea aria-label="Quote" rows={2} className={INPUT} value={form.quote} onChange={set('quote')} /></Field>
      </div>
      <ErrorBox message={error} />
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button onClick={submit} disabled={busy || !manualClaimReady(form)}>Add claim</Button>
      </div>
    </Modal>
  );
}
