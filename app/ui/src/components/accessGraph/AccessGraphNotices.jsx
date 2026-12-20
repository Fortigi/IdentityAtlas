import Button from '@ui/components/ui/Button';
import { typeLabel } from './accessGraphPresentation';

// The lines above the graph: where it is centred (with the way back), what an
// ownership record was shown as, and that a graph was cut short.
export function AccessGraphNotices({ focus, home, atHome, owned, truncated, onBack }) {
  return (
    <>
      {!atHome && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-text">
          <span>Centred on <b className="text-text">{focus.label}</b></span>
          <Button variant="link" size="sm" onClick={onBack}>Back to {home.label}</Button>
        </div>
      )}
      {owned && (
        <div className="px-3 py-2 rounded-lg text-sm bg-info/10 text-info">
          <b>{focus.label}</b> is the ownership of <b>{owned.label}</b>. The graph is centred on that {typeLabel(owned).toLowerCase()}: its owners are drawn with an Owner line, next to its members and what it gives.
        </div>
      )}
      {truncated && (
        <div className="px-3 py-2 rounded-lg text-sm bg-warning/10 text-warning">
          This graph is too large to draw whole; the first 300 objects are shown. Use fewer steps.
        </div>
      )}
    </>
  );
}

// The dotted drawing area: an error, the loading line, or the graph itself.
export function GraphBox({ error, loading, children }) {
  let body = children;
  if (error) body = <p className="p-6 text-sm text-danger">The access graph could not be loaded: {error.message}</p>;
  else if (loading) body = <p className="p-6 text-sm text-text-muted">Loading the access graph…</p>;
  return (
    <div className="flex-[999_1_560px] min-w-0 overflow-hidden rounded-lg border border-border bg-surface graph-paper">
      {body}
    </div>
  );
}
