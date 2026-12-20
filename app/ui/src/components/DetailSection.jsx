import Card from './ui/Card';

export function Section({ title, count, children }) {
  return (
    <Card>
      <h3 className="text-sm font-semibold text-text mb-3 flex items-center gap-2">
        {title}
        {count != null && <span className="text-xs font-normal text-text-muted">({count})</span>}
      </h3>
      {children}
    </Card>
  );
}

export function CollapsibleSection({ title, count, countLabel, open, onToggle, loading, children }) {
  return (
    <div>
      <button
        onClick={onToggle}
        className="flex items-center gap-2 text-sm font-semibold text-text mb-2 hover:text-info"
      >
        <span className="text-xs">{open ? '\u25BC' : '\u25B6'}</span>
        {title}
        {count != null && (
          <span className="text-xs font-normal text-text-muted">
            ({count}{countLabel ? ` ${countLabel}` : ''})
          </span>
        )}
        {loading && <span className="text-xs text-text-muted animate-pulse">Loading...</span>}
      </button>
      {open && !loading && (
        <div className="bg-surface border border-border rounded-lg overflow-hidden">
          {children}
        </div>
      )}
    </div>
  );
}
