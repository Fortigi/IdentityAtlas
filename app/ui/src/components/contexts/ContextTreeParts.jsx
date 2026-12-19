import { useState } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { buttonClass } from '@ui/components/ui/buttonStyles';
import { rowCount, kindCounts, editedTitle } from './treePanel.helpers';
import MemberKindIcon from './MemberKindIcon';

// The small presentational pieces of ContextTreeView: member ovals, the pills
// shown under the cursor while dragging, the row's one count, the row's chip
// and the inline rename field. Kept apart so the tree file holds only the tree
// logic. No colour per classification: blue is the selection (and a drop
// target while dragging), everything else is neutral.

// A member oval is the shared `secondary` button at the rounded `pill` step —
// one of several things listed, not the action of the panel.
const OVAL_CLASS = buttonClass('secondary', 'pill', 'flex items-center gap-1.5 text-left max-w-[220px] hover:shadow-sm');
const OVAL_DOT = <span className="w-2 h-2 rounded-full bg-text-muted shrink-0" aria-hidden="true" />;

// A member shown as a small oval nested inside its unit. Click opens it.
export function MemberOval({ member, onOpen }) {
  return (
    <button onClick={onOpen} title={member.displayName} className={OVAL_CLASS}>
      {OVAL_DOT}
      <span className="text-text truncate">{member.displayName}</span>
    </button>
  );
}

// In an editable Manager-Hierarchy tree the member ovals are draggable: drop one
// onto another team to change who this person reports to (a 6px activation
// distance keeps a plain click opening the detail). The drag carries the member
// + its current unit so the drop handler can move it. Only the pointer drags
// (there is no keyboard sensor), so the drag's ARIA attributes are not spread:
// they would announce a keyboard drag that does not exist, and mark the button
// aria-disabled when dragging is off.
export function DraggableMemberOval({ member, fromContextId, onOpen }) {
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: `m:${fromContextId}:${member.id}`,
    data: { type: 'member', memberId: member.id, fromContextId, displayName: member.displayName },
  });
  return (
    <button
      ref={setNodeRef}
      {...listeners}
      onClick={onOpen}
      title={`${member.displayName} — drag onto another team to move`}
      style={{ opacity: isDragging ? 0.4 : 1 }}
      className={`${OVAL_CLASS} cursor-grab active:cursor-grabbing`}
    >
      {OVAL_DOT}
      <span className="text-text truncate">{member.displayName}</span>
    </button>
  );
}

// The member oval rendered under the cursor while dragging it to a new team.
export function MemberDragPill({ displayName }) {
  return (
    <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full border border-info bg-surface text-xs shadow-lg cursor-grabbing">
      {OVAL_DOT}
      <span className="text-text truncate max-w-[200px]">{displayName}</span>
    </div>
  );
}

// Inline text editor reused for rename and add-child. Commits on Enter / blur,
// cancels on Escape.
export function RenameInput({ initial, placeholder, onCommit, onCancel }) {
  const [value, setValue] = useState(initial || '');
  return (
    <input
      autoFocus
      value={value}
      placeholder={placeholder}
      aria-label={placeholder || 'Unit name'}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onCommit(value.trim());
        else if (e.key === 'Escape') onCancel();
      }}
      onBlur={() => onCommit(value.trim())}
      className="w-full min-w-[200px] max-w-[480px] px-2 py-1 text-sm border border-info rounded bg-surface focus:outline-none focus:ring-1 focus:ring-focus-ring"
    />
  );
}

// The pill rendered under the cursor while dragging a unit.
export function DragPill({ node }) {
  return (
    <div className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-info bg-surface shadow-lg cursor-grabbing">
      <span className="font-medium text-text truncate max-w-[220px]">{node.displayName}</span>
    </div>
  );
}

// The row's one count — everyone in the unit including its sub-units — with a
// title that splits it ("37 accounts (12 directly in this unit)"). A unit held
// as several kinds of member counts each, behind its kind's icon: a project's
// people and its resources.
export function MemberCount({ node }) {
  const kinds = kindCounts(node);
  if (kinds) {
    return (
      <span className="flex items-center gap-1.5 text-xs text-text-muted whitespace-nowrap shrink-0" data-testid="kind-counts">
        {kinds.map(k => (
          <span key={k.kind} className="flex items-center gap-0.5" title={k.title}>
            <MemberKindIcon kind={k.kind} />
            <span className="sr-only">, {k.title}</span>
            <span aria-hidden="true">{k.value}</span>
          </span>
        ))}
      </span>
    );
  }
  const count = rowCount(node);
  if (!count) return null;
  return (
    <span className="text-xs text-text-muted whitespace-nowrap shrink-0" title={count.title}>
      <span className="sr-only">, {count.title}</span>
      <span aria-hidden="true">{count.value}</span>
    </span>
  );
}

function chipClass({ canDrag, isValidDropTarget, isForbiddenTarget, selected }) {
  let state = 'border-border';
  if (isValidDropTarget) state = 'border-info ring-2 ring-info bg-info/10';
  else if (selected) state = 'border-info ring-1 ring-info';
  return [
    'flex items-center gap-2 min-w-0 px-3 py-1.5 rounded-full border text-left shrink max-w-full transition-shadow',
    selected ? 'bg-info/10' : 'bg-surface hover:bg-surface-raised',
    'hover:border-border hover:shadow-sm',
    canDrag ? 'cursor-grab active:cursor-grabbing' : '',
    state,
    isForbiddenTarget ? 'opacity-50' : '',
  ].join(' ');
}

function chipTitle(editable, canDrag) {
  if (!editable) return undefined;
  return canDrag
    ? 'Double-click to rename · drag onto another unit to move it there'
    : 'Double-click to rename';
}

// The unit's own pill: an inline rename field while renaming, else the label
// button with its name (plus the kind as a word where the tab mixes kinds),
// an "edited" word on a derived unit changed here, and the one count. The
// drag listeners (pointer only) sit on it in an editable tree; the drag's ARIA
// attributes do not (see DraggableMemberOval).
export function NodeChip({ node, nodeLabel, suffix, renaming, setRenaming, onRename, dragRef, listeners, handleClick, handleDoubleClick, editable, canDrag, isValidDropTarget, isForbiddenTarget, selected }) {
  const edited = editedTitle(node);
  if (renaming) {
    return (
      <RenameInput
        initial={node.displayName}
        onCommit={(name) => { setRenaming(false); if (name && name !== node.displayName) onRename?.(node.id, name); }}
        onCancel={() => setRenaming(false)}
      />
    );
  }
  return (
    <button
      ref={dragRef}
      {...(canDrag ? listeners : {})}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      aria-current={selected ? 'true' : undefined}
      title={chipTitle(editable, canDrag)}
      className={chipClass({ canDrag, isValidDropTarget, isForbiddenTarget, selected })}
    >
      <span className="font-medium text-text truncate" title={nodeLabel !== node.displayName ? node.displayName : undefined}>
        {nodeLabel}{suffix && <>{' '}<span className="font-normal text-text-muted">· {suffix}</span></>}
      </span>
      {edited && <span className="text-xs text-text-muted whitespace-nowrap shrink-0" title={edited}>edited</span>}
      <MemberCount node={node} />
    </button>
  );
}
