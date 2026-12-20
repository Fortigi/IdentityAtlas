// One person's ungoverned permissions, opened from their number in the team
// overview: what they hold that no business role of theirs explains, grouped so
// a manager can read it. Data: GET /api/contexts/:id/team-overview/:memberId/ungoverned.

import { useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import EntityLink from '@ui/components/EntityLink';
import Badge from '@ui/components/ui/Badge';
import Modal from '@ui/components/ui/Modal';
import { inputClass } from '@ui/components/ui/inputStyles';
import { groupUngoverned, HOW_LABEL } from './teamOverview.helpers';

/** A name in the list: plain until the pointer is on it. */
const NAME_LINK = 'text-left text-text hover:text-info hover:underline';

/** Loading, an error, or nothing to show — all centred in the panel's body. */
function Note({ children, role }) {
  return <p role={role} className="py-4 text-center text-sm text-text-muted">{children}</p>;
}

function Row({ item, onOpen }) {
  const tag = HOW_LABEL[item.how];
  return (
    <li className="flex items-center justify-between gap-3 py-1.5 text-sm">
      <EntityLink kind="resource" id={item.id} label={item.displayName} accessible={item.accessible} onOpenDetail={onOpen} className={NAME_LINK} />
      {tag && <Badge className="shrink-0">{tag}</Badge>}
    </li>
  );
}

function Sections({ items, onOpen }) {
  return groupUngoverned(items).map(section => (
    <section key={section.key} aria-label={section.label} className="mt-3">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">{section.label} ({section.items.length})</h4>
      <ul className="divide-y divide-border">
        {section.items.map(item => <Row key={item.id} item={item} onOpen={onOpen} />)}
      </ul>
    </section>
  ));
}

export default function UngovernedPanel({ contextId, person, onClose, onOpenDetail }) {
  const { authFetch } = useAuth();
  const url = `/api/contexts/${encodeURIComponent(contextId)}/team-overview/${encodeURIComponent(person.id)}/ungoverned`;
  const { data, loading, error } = useFetch(url, { authFetch });
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const items = (data?.items || []).filter(i => !term || i.displayName.toLowerCase().includes(term));
  const open = onOpenDetail ? (kind, id, label) => { onClose(); onOpenDetail(kind, id, label); } : undefined;

  let body;
  if (loading) body = <Note>Loading…</Note>;
  else if (error) body = <Note role="alert">The list could not be loaded.</Note>;
  else if (items.length === 0) body = <Note>{term ? 'Nothing matches this search.' : 'Nothing ungoverned.'}</Note>;
  else body = <Sections items={items} onOpen={open} />;

  return (
    <Modal title={`Ungoverned permissions of ${person.displayName}`} subtitle="Access that none of their business roles explains." onClose={onClose} width={620}>
      <input type="search" aria-label="Search these permissions" placeholder="Search…" value={search} onChange={e => setSearch(e.target.value)}
        className={inputClass('lg', 'w-full')} />
      {body}
      {data?.truncated && <Note>Showing the first {data.items.length}.</Note>}
    </Modal>
  );
}
