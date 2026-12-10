// The people part of a project or programme (a work unit, unitFamily 'work'):
// the project's people down with their role in it, the project's own resources
// (its resource half, linked by "Same unit") across, a tick where someone holds
// one, and per resource how many people outside the project hold it too. The
// full People list (role, status, source, access per person) sits folded under it.
// A project without a resource half, or whose overview cannot be loaded, gets
// `fallback` instead (the team overview), so nobody is left without the team.
// Data: GET /api/contexts/:id/unit-access (app/api/src/contexts/unitAccess.js).

import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import EntityLink from '@ui/components/EntityLink';
import HeldTick from '@ui/components/HeldTick';
import FoldSection from '@ui/components/contexts/FoldSection';
import {
  holdingLabel, holdingOf, rolesLine, othersLabel, sizeLine, resourceContextsLine, unheldLine, noResourcesLine,
} from './projectAccess.helpers';

const CARD = 'bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-6';
const NOTE = 'text-sm text-gray-600 dark:text-gray-400';
const STICKY = 'sticky left-0 z-10 bg-white dark:bg-gray-800';
const LINK = 'text-left font-medium text-gray-900 hover:text-blue-700 hover:underline dark:text-gray-100 dark:hover:text-blue-300';
const VERTICAL = 'inline-block max-h-40 rotate-180 truncate whitespace-nowrap [writing-mode:vertical-rl]';

function Mark({ holding, person, resource }) {
  if (!holding) return <span className="sr-only">{person} does not hold {resource}</span>;
  const label = holdingLabel(person, resource, holding);
  if (holding.how === 'Eligible') {
    return <span role="img" aria-label={label} title={label} className="inline-block h-5 w-5 rounded-full border-2 border-dashed border-blue-400 dark:border-blue-500" />;
  }
  return <HeldTick label={label} />;
}

function Matrix({ people, resources, holdings, others, onOpenDetail }) {
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">The project&apos;s resources per person in the project</caption>
        <thead>
          <tr className="border-b border-gray-200 dark:border-gray-700">
            <th scope="col" className={`${STICKY} min-w-48 py-2 pr-4 text-left align-bottom text-xs font-medium text-gray-600 dark:text-gray-400`}>Person</th>
            <th scope="col" className="min-w-32 py-2 pr-4 text-left align-bottom text-xs font-medium text-gray-600 dark:text-gray-400">Role in the project</th>
            {resources.map(r => (
              <th key={r.id} scope="col" className="w-10 px-1 py-2 text-center align-bottom text-xs font-medium">
                <span title={r.system ? `${r.displayName} · ${r.system}` : r.displayName} className={VERTICAL}>
                  <EntityLink kind="resource" id={r.id} label={r.displayName} accessible={r.accessible} onOpenDetail={onOpenDetail} className={LINK} />
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {people.map(p => (
            <tr key={p.id} className="border-b border-gray-100 dark:border-gray-700/60">
              <th scope="row" className={`${STICKY} py-2 pr-4 text-left font-normal`}>
                <EntityLink kind={p.kind} id={p.id} label={p.displayName} accessible={p.accessible} onOpenDetail={onOpenDetail} className={LINK} />
              </th>
              <td className={`py-2 pr-4 ${p.roleNames.length ? 'text-gray-800 dark:text-gray-200' : 'text-gray-500 dark:text-gray-400'}`}>{rolesLine(p.roleNames)}</td>
              {resources.map(r => (
                <td key={r.id} className="px-1 py-1.5 text-center">
                  <Mark holding={holdingOf(holdings, p.id, r.id)} person={p.displayName} resource={r.displayName} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-gray-200 dark:border-gray-600">
            <th scope="row" colSpan={2} className={`${STICKY} py-2.5 pr-4 text-left font-medium text-gray-900 dark:text-gray-100`}>
              Outside the project
              <span className="block text-xs font-normal text-gray-600 dark:text-gray-400">People who are not in the project but hold the resource too.</span>
            </th>
            {resources.map(r => {
              const n = others[r.id] || 0;
              const label = othersLabel(n, r.displayName);
              return (
                <td key={r.id} className="px-1 py-2.5 text-center">
                  <span aria-label={label} title={label}
                    className={`inline-block min-w-8 rounded px-1.5 py-0.5 text-sm font-semibold tabular-nums ${n ? 'bg-amber-50 text-amber-900 dark:bg-amber-900/30 dark:text-amber-100' : 'text-gray-600 dark:text-gray-400'}`}>
                    {n}
                  </span>
                </td>
              );
            })}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Body({ data, onOpenDetail }) {
  const { people, resources } = data;
  if (!people.length) return <p className={`${NOTE} mt-4`}>Nobody is in this project right now.</p>;
  if (!resources.length) return <p className={`${NOTE} mt-4`}>{noResourcesLine(data.unheld)}</p>;
  return <Matrix {...data} onOpenDetail={onOpenDetail} />;
}

export default function ProjectAccess({ contextId, onOpenDetail, open, onOpenChange, fallback, children }) {
  const { authFetch } = useAuth();
  const { data, loading, error } = useFetch(`/api/contexts/${encodeURIComponent(contextId)}/unit-access`, { authFetch });
  if (loading) return <p className="py-6 text-center text-sm text-gray-600 dark:text-gray-400">Loading the project…</p>;
  if (error || !data?.resourceContexts?.length) return fallback;
  return (
    <>
      <section aria-label="Project access" className={CARD}>
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">
          Project access <span className="ml-1 text-sm font-normal text-gray-600 dark:text-gray-400">{sizeLine(data.people, data.resources)}</span>
        </h2>
        <p className={NOTE}>Who in the project holds which of its resources ({resourceContextsLine(data.resourceContexts)}), and how many people outside the project hold them too.</p>
        <Body data={data} onOpenDetail={onOpenDetail} />
        {data.resources.length > 0 && unheldLine(data.unheld) && <p className={`${NOTE} mt-2`}>{unheldLine(data.unheld)}</p>}
        {data.truncated && <p className={`${NOTE} mt-2`}>This overview is partial: the project has more people or resources than can be shown here.</p>}
      </section>
      <FoldSection title="People details" summary="Role, status, source and access per person" testId="people-details" open={open} onOpenChange={onOpenChange}>
        {children}
      </FoldSection>
    </>
  );
}
