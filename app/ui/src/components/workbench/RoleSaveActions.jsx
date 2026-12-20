import { useState } from 'react';
import Badge from '@ui/components/ui/Badge';
import Button from '@ui/components/ui/Button';
import { inputClass } from '@ui/components/ui/inputStyles';
import { defaultInvestigationName, roleIsSaved } from './workbench.save';

// ─── Save the role ───────────────────────────────────────────────────────
// At the end of the active proposed role: "Save role" saves the investigation
// (every role, as the top strip's Save does) once this role has what it needs (a
// name, its kind, an entitlement — the panel lists what is missing); "Save and
// start the next role" also clears the selection and opens a new role, its kind
// still to choose, filters and columns kept. A first save asks the investigation's
// name here, prefilled "<unit> — dd-mm-yyyy".

export default function RoleSaveActions({ inv, candidate, problems, unitName, dispatch }) {
  const [name, setName] = useState(() => defaultInvestigationName(unitName));
  // A refusal shows here only for a save made here (the top strip shows its own).
  const [tried, setTried] = useState(false);
  const blocked = inv.busy || problems.length > 0 || (!inv.saved && !name.trim());
  // This role as saved (its hand-chosen members, not the ones its rule computes).
  const saved = roleIsSaved(inv.saved, { ...candidate, members: candidate.handMembers ?? candidate.members });

  const save = async (next) => {
    setTried(true);
    const ok = inv.saved ? (inv.dirty ? await inv.save() : true) : await inv.saveAs(name.trim());
    if (ok && next) dispatch({ type: 'startNext' });
  };

  return (
    <div className="space-y-2" aria-label="Save the role" role="group">
      {!inv.saved && (
        <label className="block text-xs text-text">
          Save the investigation as
          <input value={name} onChange={e => setName(e.target.value)} aria-label="Save the investigation as"
            className={inputClass('sm', 'mt-0.5 w-full')} />
        </label>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="md" disabled={blocked} onClick={() => save(false)}>Save role</Button>
        <Button variant="info" size="md" disabled={blocked} onClick={() => save(true)}>Save and start the next role</Button>
        {saved && <Badge variant="success">Saved</Badge>}
      </div>
      {tried && inv.error && <p role="alert" className="text-xs text-danger">{inv.error}</p>}
    </div>
  );
}
