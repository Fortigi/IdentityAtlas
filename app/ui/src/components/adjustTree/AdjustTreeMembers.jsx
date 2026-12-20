import { useDraggable } from '@dnd-kit/core';
import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import { memberDetail, memberWord } from './adjustTree.helpers';

// The members directly in one expanded unit, listed under its row when "Show
// people" is on. Read when the list first shows (the page remounts it after a
// change, so it reads again). In an editable tree each member can be dragged
// onto another unit; the drop is handled by the tree's one DndContext.

const MEMBER_LIMIT = 200;

export default function AdjustTreeMembers({ unitId, targetType, indent, editable }) {
  const { authFetch } = useAuth();
  const { data, loading, error } = useFetch(
    `/api/contexts/${encodeURIComponent(unitId)}/members?limit=${MEMBER_LIMIT}`,
    { authFetch, initialData: { data: [], total: 0 } },
  );
  const word = memberWord(targetType);
  const style = { paddingLeft: `${indent}px` };
  if (loading) return <div style={style} className="py-0.5 text-xs text-text-muted">Loading {word}…</div>;
  if (error) return <div style={style} className="py-0.5 text-xs text-danger">Could not load the {word}: {error.message}</div>;
  const rows = data?.data || [];
  if (rows.length === 0) return <div style={style} className="py-0.5 text-xs text-text-muted">No {word} directly in this unit.</div>;
  const more = (data.total || 0) - rows.length;
  return (
    <ul style={style} aria-label={`${word} in this unit`}>
      {rows.map(m => (
        <li key={m.id}>
          {editable ? <DraggableMember member={m} unitId={unitId} /> : <MemberLine member={m} />}
        </li>
      ))}
      {more > 0 && <li className="px-2 py-0.5 text-xs text-text-muted">+{more} more — select the unit to see all</li>}
    </ul>
  );
}

// One member's row. `drag` is the dnd-kit binding of an editable tree; without
// it the row is a plain line, which is why both shapes are one component and
// the row's classes are written once.
function MemberLine({ member, drag }) {
  return (
    <div
      ref={drag?.setNodeRef}
      {...(drag?.listeners || {})}
      title={drag ? `${member.displayName} — drag onto another unit to move` : undefined}
      style={drag ? { opacity: drag.isDragging ? 0.4 : 1 } : undefined}
      className={`flex items-center gap-2 rounded px-2 py-0.5 text-xs text-text whitespace-nowrap${
        drag ? ' cursor-grab active:cursor-grabbing hover:bg-surface-raised' : ''}`}
    >
      <span className="text-text">{member.displayName}</span>
      <span className="text-text-muted">{memberDetail(member)}</span>
    </div>
  );
}

// Pointer drag only (no keyboard sensor), so the drag's ARIA attributes are not
// spread — the panel's "Move under…" is the keyboard way to move a unit.
function DraggableMember({ member, unitId }) {
  const drag = useDraggable({
    id: `m:${unitId}:${member.id}`,
    data: { type: 'member', memberId: member.id, fromUnitId: unitId, name: member.displayName },
  });
  return <MemberLine member={member} drag={drag} />;
}
