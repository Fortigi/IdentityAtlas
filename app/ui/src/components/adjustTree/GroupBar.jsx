import { useState } from 'react';
import Button from '@ui/components/ui/Button';
import { GroupForm } from './UnitActionForms';
import { commonParentId, indexUnits } from './adjustTree.helpers';

// Shown above the tree once units are picked with their checkboxes: how many,
// "Group into new unit…" (a new unit with the picked units moved under it —
// the quick way to give a flat list of units a level) and Clear.

export default function GroupBar({ checked, units, onGroup, onClear }) {
  const [open, setOpen] = useState(false);
  if (checked.size === 0) return null;
  const ids = [...checked];
  const parentId = commonParentId(units, ids);
  const parentName = parentId != null ? indexUnits(units).get(parentId)?.name : null;

  async function group(name, reason) {
    if (await onGroup({ name, parentId, unitIds: ids, reason })) { setOpen(false); onClear(); }
  }

  return (
    <div className="space-y-2 rounded-lg border border-border bg-surface px-3 py-2">
      <div className="flex flex-wrap items-center gap-2 text-sm text-text">
        <span>{ids.length} unit{ids.length === 1 ? '' : 's'} picked</span>
        <Button variant="info" size="action" ariaPressed={open} onClick={() => setOpen(o => !o)}>Group into new unit…</Button>
        <Button variant="info" size="action" onClick={onClear}>Clear</Button>
      </div>
      {open && <GroupForm count={ids.length} parentName={parentName} onGroup={group} />}
    </div>
  );
}
