import { useState } from 'react';
import { useFetch } from '@ui/hooks/useFetch';
import EntityLink from '@ui/components/EntityLink';
import { LinksError } from '@ui/components/links/LinksTable';
import LinkStrength from '@ui/components/links/LinkStrength';
import { holdersOf } from '@ui/components/links/linkFormat';
import { departureText, groupByPerson, heldText, reevaluationSummary, truncationNotes } from './reevaluationFormat';

// The "Access to re-evaluate" section of a unit of persons: what people who left
// still hold that belongs to this unit, when no unit they are in now explains it
// (GET /api/contexts/:id/reevaluation). One block per person. A signal for a
// reviewer; nothing here changes access.

const LIMIT = 200;
const NOTE = 'text-sm text-gray-600 dark:text-gray-400';
const SUB = 'text-xs text-gray-600 dark:text-gray-400';

function FlagRow({ flag, onOpenDetail }) {
  return (
    <li className="py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <EntityLink kind="resource" id={flag.resource.id} label={flag.resource.displayName} onOpenDetail={onOpenDetail} />
          <span className={`block ${SUB}`}>
            {[flag.resource.resourceType, flag.resource.system].filter(Boolean).join(' · ')}
            {' · held '}{heldText(flag.accounts)}
            {' · members holding it: '}{holdersOf(flag.link.holders, flag.link.members, flag.link.share)}
          </span>
        </div>
        <LinkStrength strength={flag.link.strength} level={flag.link.level} />
      </div>
      <details className="mt-1">
        <summary className={`cursor-pointer ${SUB} hover:underline`}>Why</summary>
        <p className={`mt-1 ${NOTE}`}>{flag.explanation}</p>
      </details>
    </li>
  );
}

function Person({ person, onOpenDetail }) {
  const id = `reeval-${person.identityId}`;
  return (
    <section className="rounded border border-gray-200 p-3 dark:border-gray-700" aria-labelledby={id}>
      <h3 id={id} className="text-sm font-semibold text-gray-900 dark:text-gray-100">
        <EntityLink kind="identity" id={person.identityId} label={person.displayName} onOpenDetail={onOpenDetail} />
        <span className="ml-2 font-normal text-gray-600 dark:text-gray-400">{person.flags.length} to re-evaluate</span>
      </h3>
      <p className={SUB}>{departureText(person)}</p>
      <ul className="divide-y divide-gray-100 dark:divide-gray-700">
        {person.flags.map(f => <FlagRow key={f.resource.id} flag={f} onOpenDetail={onOpenDetail} />)}
      </ul>
    </section>
  );
}

export default function ContextReevaluation({ contextId, authFetch, onOpenDetail }) {
  const [moderate, setModerate] = useState(false);
  const url = `/api/contexts/${encodeURIComponent(contextId)}/reevaluation?limit=${LIMIT}${moderate ? '&level=moderate' : ''}`;
  const { data, loading, error, reload } = useFetch(url, { authFetch });

  const toggle = (
    <label className={`flex items-center gap-2 ${NOTE}`}>
      <input type="checkbox" checked={moderate} onChange={e => setModerate(e.target.checked)} />
      Include resources that are only moderately linked to this unit
    </label>
  );

  if (loading) return <div className="space-y-3">{toggle}<p className={NOTE}>Working out what to re-evaluate…</p></div>;
  if (error) return <div className="space-y-3">{toggle}<LinksError error={error} reload={reload} /></div>;
  if (!data) return null;

  const people = groupByPerson(data.flags);
  return (
    <div className="space-y-4">
      <p className={NOTE}>
        {reevaluationSummary(data)}
        {' '}A signal for a reviewer: nothing is changed automatically.
      </p>
      {toggle}
      {people.map(p => <Person key={p.identityId} person={p} onOpenDetail={onOpenDetail} />)}
      {truncationNotes(data).map(n => <p key={n} className={SUB}>{n}</p>)}
    </div>
  );
}
