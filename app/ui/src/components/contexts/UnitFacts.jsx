import { unitFacts } from './ContextDetails.helpers';

// The key facts of a unit of an uploaded list, at the top of its page:
// "Status Active · Start date 5 Jan 2026 · Owning department IT". The columns
// are the ones the upload wizard's "Show on each unit" ticked; nothing shows for
// any other context.

export default function UnitFacts({ attrs }) {
  const facts = unitFacts(attrs);
  if (facts.length === 0) return null;
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs" data-testid="unit-facts">
      {facts.map(f => (
        <div key={f.label} className="flex gap-1">
          <dt className="text-gray-600 dark:text-gray-400">{f.label}</dt>
          <dd className="font-medium text-gray-900 dark:text-gray-100">{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}
