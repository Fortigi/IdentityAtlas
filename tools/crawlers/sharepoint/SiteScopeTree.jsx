import { useState } from 'react';
import { siteScopeState, siteMark, toggleSiteMark, filterSites, unlistedUrls } from './wizardLogic.js';

// The discovered site collections with their subsites, each with Include / Exclude.
// All logic is in wizardLogic.js; this only draws it.

const STATE = {
  read: { text: 'read', cls: 'text-success' },
  path: { text: 'permissions only', cls: 'text-warning' },
  skip: { text: 'left out', cls: 'text-text-muted' },
};
const markBtn = (on, onCls) => `px-2 py-0.5 text-xs rounded border ${on ? onCls : 'border-border text-text-muted'}`;
const INCLUDE_ON = 'border-primary bg-info/10 text-info';
const EXCLUDE_ON = 'border-danger/30 bg-danger/10 text-danger';

function SiteRow({ site, scope, onChange }) {
  const mark = siteMark(site.url, scope.include, scope.exclude);
  const state = STATE[siteScopeState(site.url, scope.include, scope.exclude)];
  return (
    <div className="flex items-center gap-2 py-1 text-sm" style={{ paddingLeft: `${site.depth * 1.25}rem` }}>
      <div className="flex-1 min-w-0">
        <span className="text-text">{site.title}</span>
        <span className="ml-2 text-xs text-text-muted font-mono truncate">{site.url}</span>
        {site.error && <div className="text-xs text-warning">{site.error}</div>}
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
      <p className="text-xs text-text-muted">
        Nothing included = every site collection. Including a site also reads the subsites below it; exclude a subsite to leave it
        (and what is below it) out. Include only a subsite to read just that part of its site collection.
      </p>
      <input type="search" aria-label="Filter sites" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by title or URL"
        className="w-full border border-border rounded px-3 py-1.5 text-sm bg-surface" />
      <div className="max-h-80 overflow-y-auto border border-border rounded px-2 divide-y divide-border">
        {shown.map((s) => <SiteRow key={s.url} site={s} scope={scope} onChange={onChange} />)}
        {shown.length === 0 && <p className="py-2 text-xs text-text-muted">No site matches.</p>}
      </div>
      {truncated && <p className="text-xs text-warning">Listing subsites took too long, so not every subsite is shown. You can still type more URLs by hand.</p>}
      {unlisted.length > 0 && (
        <p className="text-xs text-text-muted">Also configured, not in the list above: <span className="font-mono">{unlisted.join(', ')}</span></p>
      )}
    </div>
  );
}
