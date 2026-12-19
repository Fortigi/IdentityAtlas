// The team at a glance, for the person who answers for a unit: business roles
// down with their type and last review (as on the Business Roles list; the type
// belongs to the role, not to a holder), the members of the unit across with a tick
// where someone holds a role, what no role covers per person (click for the
// list), and who joined, left or changed role lately. The grid leaves out what is inside a role;
// a role's name opens its own page, which shows that.
// Data: GET /api/contexts/:id/team-overview (app/api/src/contexts/teamOverview.js).

import { Fragment, useState } from 'react';
import EntityLink from '@ui/components/EntityLink';
import Button from '@ui/components/ui/Button';
import Card from '@ui/components/ui/Card';
import { formatDateOnly } from '@ui/utils/formatters';
import HeldTick from '@ui/components/HeldTick';
import RoleTypeCell from '@ui/components/businessRoles/RoleTypeCell';
import ComplianceStatusCell from '@ui/components/accessPackages/ComplianceStatusCell';
import UngovernedPanel from './UngovernedPanel';
import {
  changeSentence, changeTone, groupChanges, nameSeparator, ungovernedLabel, roleMarkLabel,
} from './teamOverview.helpers';

// The row header column stays put while the people scroll sideways, so it
// carries the card's own surface to cover what slides under it.
const STICKY = 'sticky left-0 z-10 bg-surface';
const COLUMN_HEAD = 'py-2 pr-4 text-left align-bottom text-xs font-medium text-text-muted';

// A person's name read bottom to top, as the roles on an application's page, so
// a whole team fits side by side.
const VERTICAL = 'inline-block max-h-40 rotate-180 truncate whitespace-nowrap [writing-mode:vertical-rl]';

const TONES = {
  added: 'bg-success/10 text-success',
  removed: 'bg-danger/10 text-danger',
};

/** A name in the grid: plain until the pointer is on it, so the grid reads as data. */
const NAME_LINK = 'font-medium text-text hover:text-info hover:underline';

/** The line under a card's heading, and anything else the card says in passing. */
function Note({ children, className = '' }) {
  return <p className={`text-sm text-text-muted ${className}`.trim()}>{children}</p>;
}

function CardHeading({ children }) {
  return <h2 className="text-base font-semibold text-text">{children}</h2>;
}

function HeldMark({ held, role, person }) {
  if (!held) return <span className="sr-only">{person} does not hold {role}</span>;
  return <HeldTick label={roleMarkLabel(person, role, held)} />;
}

function UngovernedCount({ person, onOpen }) {
  const label = ungovernedLabel(person);
  if (person.ungoverned === 0) {
    return <span aria-label={label} title={label} className="inline-block min-w-8 px-1.5 py-0.5 text-sm font-semibold tabular-nums text-text-muted">0</span>;
  }
  return (
    <Button variant="warning" size="sm" onClick={() => onOpen(person)} ariaLabel={`${label}. Show them`}
      title="Show which permissions"
      className="min-w-8 text-sm tabular-nums underline decoration-dotted underline-offset-2">
      {person.ungoverned}
    </Button>
  );
}

function RoleMatrix({ people, roles, onOpenDetail, onOpenUngoverned }) {
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">Business roles per team member</caption>
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className={`${STICKY} min-w-56 py-2 pr-4 text-left align-bottom text-xs font-medium text-text-muted`}>Business role</th>
            <th scope="col" className={COLUMN_HEAD}>Type</th>
            <th scope="col" className={COLUMN_HEAD}>Review status</th>
            {people.map(p => (
              <th key={p.id} scope="col" className="w-10 px-1 py-2 text-center align-bottom text-xs font-medium">
                <span title={p.displayName} className={VERTICAL}>
                  <EntityLink kind={p.kind} id={p.id} label={p.displayName} accessible={p.accessible} onOpenDetail={onOpenDetail} className={NAME_LINK} />
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {roles.map(role => (
            <tr key={role.id} className="border-b border-border">
              <th scope="row" className={`${STICKY} py-2 pr-4 text-left font-normal text-text`}>
                <EntityLink kind="access-package" id={role.id} label={role.displayName} accessible={role.accessible} onOpenDetail={onOpenDetail} className="text-left text-info hover:underline" />
              </th>
              <td className="py-1.5 pr-4"><RoleTypeCell accessModel={role.accessModel} /></td>
              <td className="py-1.5 pr-4 text-xs"><ComplianceStatusCell ap={role.review || {}} /></td>
              {people.map(p => (
                <td key={p.id} className="px-1 py-1.5 text-center">
                  <HeldMark held={role.holders.includes(p.id) ? (role.origins?.[p.id] || {}) : null} role={role.displayName} person={p.displayName} />
                </td>
              ))}
            </tr>
          ))}
          {roles.length === 0 && (
            <tr><td colSpan={people.length + 3} className="py-3 text-sm text-text-muted">Nobody in this team holds a business role yet.</td></tr>
          )}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-border">
            <th scope="row" className={`${STICKY} py-2.5 pr-4 text-left font-medium text-text`}>
              Ungoverned permissions
              <span className="block text-xs font-normal text-text-muted">Access no business role explains. Click a number to see it.</span>
            </th>
            <td colSpan={2} />
            {people.map(p => <td key={p.id} className="px-1 py-2.5 text-center"><UngovernedCount person={p} onOpen={onOpenUngoverned} /></td>)}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function ChangeRow({ change, onOpenDetail }) {
  const tone = changeTone(change);
  return (
    <li className="flex items-center gap-3 py-2">
      <span aria-hidden="true" className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${TONES[tone]}`}>
        {tone === 'added' ? '+' : '−'}
      </span>
      <span className="min-w-0 flex-1 text-sm text-text">
        {change.people.map((p, i) => (
          <Fragment key={p.id}>
            <EntityLink kind={p.kind} id={p.id} label={p.name} accessible={p.accessible} onOpenDetail={onOpenDetail} className={NAME_LINK} />
            {nameSeparator(i, change.people.length)}
          </Fragment>
        ))}
        {changeSentence(change, change.people.length)}
      </span>
      <time dateTime={change.at} className="shrink-0 text-xs text-text-muted">{formatDateOnly(change.at)}</time>
    </li>
  );
}

export default function TeamOverview({ contextId, overview, onOpenDetail }) {
  const { people, roles, changes, sinceDays, totalPeople, truncated } = overview;
  const [ungovernedOf, setUngovernedOf] = useState(null);
  return (
    <>
      <Card ariaLabel="Team" padding="lg">
        <CardHeading>Team <span className="ml-1 text-sm font-normal text-text-muted">{totalPeople} {totalPeople === 1 ? 'person' : 'people'}</span></CardHeading>
        <Note>Which business roles the members of this unit hold, what kind of role each is, and how its last review went.</Note>
        {people.length === 0
          ? <Note className="mt-4">Nobody is in this team right now.</Note>
          : <RoleMatrix people={people} roles={roles} onOpenDetail={onOpenDetail} onOpenUngoverned={setUngovernedOf} />}
      </Card>
      <Card ariaLabel="Recent changes" padding="lg">
        <CardHeading>Recent changes <span className="ml-1 text-sm font-normal text-text-muted">last {sinceDays} days</span></CardHeading>
        {changes.length === 0
          ? <Note className="mt-2">Nobody joined or left, and no business roles changed.</Note>
          : (
            <ul className="mt-2 divide-y divide-border">
              {groupChanges(changes).map(c => <ChangeRow key={c.key} change={c} onOpenDetail={onOpenDetail} />)}
            </ul>
          )}
        {truncated && <Note className="mt-2">This overview is partial: the team or its history is larger than can be shown here.</Note>}
      </Card>
      {ungovernedOf && (
        <UngovernedPanel contextId={contextId} person={ungovernedOf} onClose={() => setUngovernedOf(null)} onOpenDetail={onOpenDetail} />
      )}
    </>
  );
}
