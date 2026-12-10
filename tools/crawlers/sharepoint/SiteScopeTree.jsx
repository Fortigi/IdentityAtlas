import { useState } from 'react';
import { siteScopeState, siteMark, toggleSiteMark, filterSites, unlistedUrls } from './wizardLogic.js';

// The discovered site collections with their subsites, each with Include / Exclude.
// All logic is in wizardLogic.js; this only draws it.

const STATE = {
  read: { text: 'read', cls: 'text-green-700 dark:text-green-400' },
  path: { text: 'permissions only', cls: 'text-amber-700 dark:text-amber-400' },
  skip: { text: 'left out', cls: 'text-gray-600 dark:text-gray-400' },
};
const markBtn = (on, onCls) => `px-2 py-0.5 text-xs rounded border ${on ? onCls : 'border-gray-200 text-gray-500 hover:border-gray-300 dark:border-gray-600 dark:text-gray-400'}`;
const INCLUDE_ON = 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300';
const EXCLUDE_ON = 'border-red-400 bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300';

function SiteRow({ site, scope, onChange }) {
  const mark = siteMark(site.url, scope.include, scope.exclude);
  const state = STATE[siteScopeState(site.url, scope.include, scope.exclude)];
  return (
    <div className="flex items-center gap-2 py-1 text-sm" style={{ paddingLeft: `${site.depth * 1.25}rem` }}>
      <div className="flex-1 min-w-0">
        <span className="text-gray-800 dark:text-gray-200">{site.title}</span>
        <span className="ml-2 text-xs text-gray-600 dark:text-gray-400 font-mono truncate">{site.url}</span>
        {site.error && <div className="text-xs text-amber-600 dark:text-amber-400">{site.error}</div>}
      </div>
      <span className={`text-xs w-28 text-right ${state.cls}`}>{state.text}</span>
      <button type="button" onClick={() => onChange(toggleSiteMark(scope, site.url, 'include'))} aria-pressed={mark === 'include'} aria-label={`Include ${site.title}`} className={markBtn(mark === 'include', INCLUDE_ON)}>Include</button>
      <button type="button" onClick={() => onChange(toggleSiteMark(scope, site.url, 'exclude'))} aria-pressed={mark === 'exclude'} aria-label={`Exclude ${site.title}`} className={markBtn(mark === 'exclude', EXCLUDE_ON)}>Exclude</button>
    </div>
  );
}

export default function SiteScopeTree({ sites, truncated, scope, onChange }) {
  const [filter, setFilter] = useState('');
  const shown = filterSites(sites, filter);
  const unlisted = unlistedUrls(sites, scope);
  return (
    <div className="space-y-2">
      <p className="text-xs text-gray-500 dark:text-gray-400">
        Nothing included = every site collection. Including a site also reads the subsites below it; exclude a subsite to leave it
        (and what is below it) out. Include only a subsite to read just that part of its site collection.
      </p>
      <input type="search" aria-label="Filter sites" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by title or URL"
        className="w-full border border-gray-200 rounded px-3 py-1.5 text-sm bg-white dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200" />
      <div className="max-h-80 overflow-y-auto border border-gray-200 dark:border-gray-700 rounded px-2 divide-y divide-gray-100 dark:divide-gray-700/50">
        {shown.map((s) => <SiteRow key={s.url} site={s} scope={scope} onChange={onChange} />)}
        {shown.length === 0 && <p className="py-2 text-xs text-gray-500 dark:text-gray-400">No site matches.</p>}
      </div>
      {truncated && <p className="text-xs text-amber-600 dark:text-amber-400">Listing subsites took too long, so not every subsite is shown. You can still type more URLs by hand.</p>}
      {unlisted.length > 0 && (
        <p className="text-xs text-gray-500 dark:text-gray-400">Also configured, not in the list above: <span className="font-mono">{unlisted.join(', ')}</span></p>
      )}
    </div>
  );
}
