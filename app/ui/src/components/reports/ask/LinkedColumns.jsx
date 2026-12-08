import { useState } from 'react';

// The "Fields of linked items" part of the report builder's column picker.
//
// Each relation of the report's entity (Manager, Owners, Members, …) is a
// button; opening it shows every field of the records at the other end as
// chips — Manager › Department, Owners › Email. One relation is open at a
// time, so the picker stays as short as before until someone asks for more.
//
// Props:
//   groups     catalog linkedColumns: [{relation, label, cardinality, columns:[{key,label}]}]
//   chosen     string[] — the report's columns
//   onToggle(key)
//   Chip       the builder's column chip, so a linked column looks like any other

export default function LinkedColumns({ groups, chosen, onToggle, Chip }) {
  const [open, setOpen] = useState(null);
  if (!groups?.length) return null;
  const group = groups.find(g => g.relation === open);
  const spec = { columns: chosen };
  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-gray-600 dark:text-gray-400">Fields of linked items:</span>
        {groups.map(g => (
          <button key={g.relation} type="button" aria-expanded={open === g.relation}
            onClick={() => setOpen(open === g.relation ? null : g.relation)}
            className={open === g.relation
              ? 'rounded px-2 py-0.5 font-medium bg-blue-600 text-white'
              : 'rounded px-2 py-0.5 text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-900/30'}>
            {g.label} ›
          </button>
        ))}
      </div>
      {group && (
        <div className="mt-1.5 rounded border border-gray-200 p-2 dark:border-gray-700">
          <p className="mb-1.5 text-xs text-gray-600 dark:text-gray-400">
            {group.cardinality === 'many'
              ? `A row can have several ${group.label.toLowerCase()}: a column lists each different value once.`
              : `The ${group.label.toLowerCase()}'s own fields.`}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {group.columns.map(c => <Chip key={c.key} column={c} spec={spec} onToggle={onToggle} />)}
          </div>
        </div>
      )}
    </div>
  );
}
