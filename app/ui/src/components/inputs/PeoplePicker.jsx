// Controlled multi-select for picking people out of the directory (#1166).
//
// Search + chips, the same shape as ContextFilterControl's context chips, but
// over `/api/users` instead of the context tree. Deliberately generic — it
// owns no submit and knows nothing about shares — so the next "pick some
// people" surface uses this rather than growing a third typeahead.
//
// A person is selectable only if they have a sign-in name (UPN / e-mail):
// that string is the key any downstream match is made on, and a row without
// one could never be matched to a signed-in user. Such rows are shown, and
// disabled with the reason, rather than silently filtered away — otherwise a
// search for a colleague you can see in the app returns "no matches" with no
// explanation.

import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useDebouncedValue } from '@ui/hooks/useDebouncedValue';
import { toPerson } from './PeoplePicker.helpers';
import Button from '@ui/components/ui/Button';
import Chip from '@ui/components/ui/Chip';
import { inputClass } from '@ui/components/ui/inputStyles';

const RESULT_LIMIT = 10;

// `toItem` turns a /api/users row into a value entry ({ userKey, displayName,
// subtitle? }); a row whose userKey is empty can't be picked. The default keys
// on the sign-in name; a caller that picks accounts by id passes its own.
// `max` caps how many can be picked.
export default function PeoplePicker({
  value = [], onChange, label = 'Search people', help, inputId = 'people-picker', toItem = toPerson, max,
}) {
  const { authFetch } = useAuth();
  const [query, setQuery] = useState('');
  const debounced = useDebouncedValue(query, 250);
  const term = debounced.trim();
  // Results are TAGGED with the term they were fetched for, rather than kept in
  // a separate `results` + `loading` pair. A term the picker has not searched
  // yet is "still searching", not "no matches": with two independent states the
  // render between the debounce settling and the request starting has an empty
  // result list and a not-yet-true loading flag, and the dropdown flashes
  // "No people match" for a term it never looked up.
  // Value-set only; a reducer dispatch keeps the search effect clear of
  // react-hooks/set-state-in-effect.
  const [found, setFound] = useReducer((_, v) => v, { term: '', rows: [] });
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);

  const settled = found.term === term;
  const selectedKeys = useMemo(() => new Set(value.map(p => p.userKey)), [value]);
  const full = max != null && value.length >= max;

  useEffect(() => {
    if (!term) { setFound({ term: '', rows: [] }); return; }
    let cancelled = false;
    authFetch(`/api/users?search=${encodeURIComponent(term)}&limit=${RESULT_LIMIT}`)
      .then(r => (r.ok ? r.json() : { data: [] }))
      .then(body => { if (!cancelled) setFound({ term, rows: Array.isArray(body?.data) ? body.data : [] }); })
      .catch(() => { if (!cancelled) setFound({ term, rows: [] }); });
    return () => { cancelled = true; };
  }, [authFetch, term]);

  // Clicking outside closes the result list without clearing the selection.
  useEffect(() => {
    const onClick = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  function add(row) {
    const person = toItem(row);
    if (full || !person.userKey || selectedKeys.has(person.userKey)) return;
    onChange([...value, person]);
    setQuery('');
    setFound({ term: '', rows: [] });
    setOpen(false);
  }

  function remove(userKey) {
    onChange(value.filter(p => p.userKey !== userKey));
  }

  return (
    <div ref={boxRef} className="relative">
      <label htmlFor={inputId} className="block text-xs font-medium text-text">{label}</label>
      <input
        id={inputId}
        type="text"
        value={query}
        onChange={e => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        disabled={full}
        placeholder={full ? `At most ${max}` : 'Search by name or e-mail…'}
        className={inputClass('md', 'mt-1 w-full')}
      />
      {help && <p className="mt-0.5 text-2xs text-text-muted">{help}</p>}

      {open && term && !full && (
        <div
          role="group"
          aria-label="Search results"
          className="absolute left-0 right-0 z-20 mt-1 max-h-56 overflow-auto rounded border border-border bg-surface shadow-lg"
        >
          {!settled && <p className="px-3 py-2 text-xs text-text-muted">Searching…</p>}
          {settled && found.rows.length === 0 && (
            <p className="px-3 py-2 text-xs text-text-muted">No people match “{term}”.</p>
          )}
          {settled && found.rows.map(row => {
            const person = toItem(row);
            const already = selectedKeys.has(person.userKey);
            const unusable = !person.userKey;
            return (
              <button
                key={row.id}
                type="button"
                disabled={already || unusable}
                onClick={() => add(row)}
                className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-sm hover:bg-surface-raised disabled:opacity-50"
              >
                <span className="min-w-0">
                  <span className="block truncate text-text">{row.displayName || person.userKey}</span>
                  <span className="block truncate text-2xs text-text-muted">{person.subtitle ?? (person.userKey || 'no sign-in name')}</span>
                </span>
                <span className="shrink-0 text-2xs text-text-muted">
                  {unusable ? 'cannot sign in' : already ? 'already added' : 'add'}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {value.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Selected people">
          {value.map(p => (
            <li key={p.userKey}>
              <Chip variant="info" size="md" className="max-w-full">
                <span className="max-w-[16rem] truncate" title={p.subtitle || p.userKey}>{p.displayName || p.userKey}</span>
                <Button
                  variant="quietDanger"
                  size="glyph"
                  onClick={() => remove(p.userKey)}
                  ariaLabel={`Remove ${p.displayName || p.userKey}`}
                >✕</Button>
              </Chip>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
