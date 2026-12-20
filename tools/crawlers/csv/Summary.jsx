import { delimiterLabel, mappedPairs } from './csvMapping.js';

// The per-file delimiters a config records, as "name (delimiter)" strings. Empty
// when the config has no per-file section — then the single config-level
// delimiter is the whole truth, exactly as it was before mapping existed.
export function perFileDelimiters(cfg) {
  return Object.entries(cfg?.files || {})
    .map(([name, entry]) => `${name} (${delimiterLabel(entry?.delimiter || cfg.delimiter)})`)
    .sort();
}

// How many source columns the config maps onto schema fields, across all files.
export function mappedColumnCount(cfg) {
  return Object.values(cfg?.files || {}).reduce((n, entry) => n + mappedPairs(entry?.columns).length, 0);
}

export default function Summary({ cfg }) {
  const perFile = perFileDelimiters(cfg);
  const mapped = mappedColumnCount(cfg);
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm mb-3">
      <div><span className="text-text-muted">System:</span> <span className="font-medium">{cfg.systemName || '—'}</span></div>
      <div><span className="text-text-muted">Type:</span> <span className="font-mono text-xs">{cfg.systemType || '—'}</span></div>
      <div><span className="text-text-muted">Delimiter:</span> <code className="text-xs">{delimiterLabel(cfg.delimiter)}</code></div>
      {cfg.sourceFormat === 'custom' && (
        <div><span className="text-text-muted">Mapping:</span> <span className="text-xs">{mapped} mapped column{mapped === 1 ? '' : 's'}</span></div>
      )}
      {perFile.length > 0 && (
        <div className="col-span-2 text-xs text-text-muted">Per file: {perFile.join(', ')}</div>
      )}
    </div>
  );
}
