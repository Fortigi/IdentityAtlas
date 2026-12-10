import { typeLabel } from './accessGraphPresentation';

// The lines above the graph: where it is centred (with the way back), what an
// ownership record was shown as, and that a graph was cut short.
export function AccessGraphNotices({ focus, home, atHome, owned, truncated, onBack }) {
  return (
    <>
      {!atHome && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-gray-700 dark:text-gray-300">
          <span>Centred on <b className="text-gray-900 dark:text-gray-100">{focus.label}</b></span>
          <button type="button" onClick={onBack} className="underline text-blue-700 hover:text-blue-900 dark:text-blue-300 dark:hover:text-blue-200">Back to {home.label}</button>
        </div>
      )}
      {owned && (
        <div className="px-3 py-2 rounded-lg text-sm bg-blue-50 text-blue-900 dark:bg-blue-900/30 dark:text-blue-200">
          <b>{focus.label}</b> is the ownership of <b>{owned.label}</b>. The graph is centred on that {typeLabel(owned).toLowerCase()}: its owners are drawn with an Owner line, next to its members and what it gives.
        </div>
      )}
      {truncated && (
        <div className="px-3 py-2 rounded-lg text-sm bg-amber-50 text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
          This graph is too large to draw whole; the first 300 objects are shown. Use fewer steps, or one direction.
        </div>
      )}
    </>
  );
}

// The dotted drawing area: an error, the loading line, or the graph itself.
export function GraphBox({ error, loading, children }) {
  let body = children;
  if (error) body = <p className="p-6 text-sm text-red-700 dark:text-red-300">The access graph could not be loaded: {error.message}</p>;
  else if (loading) body = <p className="p-6 text-sm text-gray-600 dark:text-gray-400">Loading the access graph…</p>;
  return (
    <div className="flex-[999_1_560px] min-w-0 overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] dark:bg-[radial-gradient(#374151_1px,transparent_1px)] bg-[size:20px_20px]">
      {body}
    </div>
  );
}
