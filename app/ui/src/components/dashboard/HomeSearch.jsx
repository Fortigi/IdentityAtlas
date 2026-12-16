// "Search anything" — the box at the top of the Home page.
//
// Types → /api/search after a short pause → results grouped by kind under the
// box. A result opens its detail tab, a saved matrix, or a list page already
// filtered ("84 people where department is Finance"). Escape closes the list;
// Enter opens the first result.

import { useState, useRef, useEffect } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import { useDebouncedValue } from '@ui/hooks/useDebouncedValue';
import { presetListState } from '@ui/hooks/useEntityPage';
import { searchSections, resultCount, openAction } from './searchResults';

const MIN_LENGTH = 2;
const SCOPE = ['people', 'accounts', 'resources', 'business roles', 'contexts', 'tags', 'saved matrices', 'reports', 'every attribute'];

function SearchIcon() {
  return (
    <svg aria-hidden="true" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
      <circle cx="11" cy="11" r="7" /><path strokeLinecap="round" d="m20 20-3.5-3.5" />
    </svg>
  );
}

function ResultRow({ row, onOpen }) {
  return (
    <li>
      <button type="button" onClick={() => onOpen(row.action)}
        className="w-full text-left px-4 py-2 flex items-baseline justify-between gap-4 hover:bg-blue-50 focus:bg-blue-50 focus:outline-none dark:hover:bg-gray-700 dark:focus:bg-gray-700">
        <span className="min-w-0">
          <span className="text-sm text-gray-900 dark:text-white">{row.label}</span>
          {row.matched && <span className="block text-xs text-gray-600 dark:text-gray-400">{row.matched}</span>}
        </span>
        {row.meta && <span className="shrink-0 text-xs text-gray-600 dark:text-gray-400">{row.meta}</span>}
      </button>
    </li>
  );
}

function Section({ section, onOpen }) {
  return (
    <div className="py-1 border-t border-gray-100 first:border-t-0 dark:border-gray-700">
      <h3 className="px-4 pt-2 pb-1 text-xs font-semibold text-gray-600 dark:text-gray-400">{section.label}</h3>
      <ul>{section.rows.map(row => <ResultRow key={row.key} row={row} onOpen={onOpen} />)}</ul>
      {section.more && (
        <button type="button" onClick={() => onOpen(section.more.action)}
          className="px-4 py-1.5 text-xs font-medium text-blue-700 hover:underline dark:text-blue-400">
          {section.more.label}
        </button>
      )}
    </div>
  );
}

function ResultsPanel({ term, data, loading, error, onOpen }) {
  const sections = searchSections(data);
  let body;
  if (error) body = <p className="px-4 py-3 text-sm text-red-700 dark:text-red-300">Search failed. Try again in a moment.</p>;
  else if (loading && !data) body = <p className="px-4 py-3 text-sm text-gray-600 dark:text-gray-400">Searching…</p>;
  else if (!sections.length) body = <p className="px-4 py-3 text-sm text-gray-600 dark:text-gray-400">Nothing found for “{term}”.</p>;
  else body = sections.map(s => <Section key={s.key} section={s} onOpen={onOpen} />);
  return (
    <div id="home-search-results"
      className="absolute left-0 right-0 top-full mt-2 z-20 max-h-[70vh] overflow-y-auto rounded-xl border border-gray-200 bg-white py-1 shadow-xl dark:border-gray-700 dark:bg-gray-800">
      {body}
    </div>
  );
}

export default function HomeSearch({ onNavigate, onOpenDetail, onOpenMatrix }) {
  const { authFetch } = useAuth();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const term = useDebouncedValue(text.trim(), 250);
  const enabled = term.length >= MIN_LENGTH;
  const { data, loading, error } = useFetch(`/api/search?q=${encodeURIComponent(term)}`, { authFetch, enabled });
  const current = enabled && data?.q === term ? data : null;

  // A click anywhere outside the box closes the result list.
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const onOpen = (action) => {
    setOpen(false);
    openAction(action, { onNavigate, onOpenDetail, onOpenMatrix, presetList: presetListState });
  };
  const onKeyDown = (e) => {
    if (e.key === 'Escape') setOpen(false);
    if (e.key === 'Enter') {
      const first = searchSections(current)[0]?.rows[0];
      if (first) onOpen(first.action);
    }
  };
  const showPanel = open && enabled;

  return (
    <section aria-label="Search" className="rounded-2xl border border-gray-200 bg-white px-6 py-8 dark:border-gray-700 dark:bg-gray-800">
      <div className="mx-auto flex max-w-3xl flex-col items-center gap-3">
        <label htmlFor="home-search" className="text-xl font-bold text-gray-900 dark:text-white">Search anything</label>
        <div ref={boxRef} className="relative w-full">
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-600 dark:text-gray-400"><SearchIcon /></span>
          <input id="home-search" type="search" autoComplete="off" value={text}
            role="combobox" aria-expanded={showPanel} aria-controls="home-search-results" aria-autocomplete="list"
            onChange={(e) => { setText(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
            placeholder="A name, an attribute value, a matrix, a tag…"
            className="h-14 w-full rounded-xl border-2 border-blue-600 bg-white pl-12 pr-4 text-base text-gray-900 placeholder-gray-500 focus:outline-none focus:ring-4 focus:ring-blue-100 dark:border-blue-500 dark:bg-gray-900 dark:text-white dark:placeholder-gray-500 dark:focus:ring-blue-900/40" />
          {showPanel && <ResultsPanel term={term} data={current} loading={loading} error={error} onOpen={onOpen} />}
        </div>
        <p className="text-center text-xs text-gray-600 dark:text-gray-400">Looks in {SCOPE.join(', ')}.</p>
        <p className="sr-only" role="status">{current ? `${resultCount(current)} results` : ''}</p>
      </div>
    </section>
  );
}
