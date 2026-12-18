import { useState } from 'react';
import { Modal, PrimaryButton, SecondaryButton } from '@ui/components/contexts/ModalPrimitives';
import { pickerView } from './listColumns.helpers';

// Show the find box once the list is long enough to need one (extended
// attributes and linked fields can add hundreds of fields).
const FIND_THRESHOLD = 12;

/**
 * "Columns" button + dialog for an entity list page: check a column to show
 * it, uncheck to hide it. Changes apply immediately.
 *
 * A linked object (Owners, Members, Manager, Applications) is a row with an
 * arrow: opening it lists that object's fields — Owners › Department, Manager ›
 * Email — and, one step further, the objects linked to it: Applications ›
 * Accountable › Name. The find box searches all of them at once, so nobody has
 * to know the tree.
 *
 * Props:
 *   catalog      [{key, label, builtIn, group?, groupKey?, itemLabel?}] — every
 *                column the user can pick (listColumns.helpers buildColumnCatalog)
 *   chosenKeys   string[] — the keys shown now
 *   onToggle(key)
 *   onReset()    — back to the page's default columns
 *   buttonLabel, title, subtitle — optional wording, for a picker of report
 *                fields or pivot axes rather than of a list's columns
 */
const SUBTITLE = 'Pick the columns to show. Open a linked item (Owners, Members, Manager, Applications) to show its name, email, department, and who is accountable for it.';

export default function ColumnPicker({
  catalog, chosenKeys, onToggle, onReset, buttonLabel = 'Columns', title = 'Columns', subtitle = SUBTITLE,
}) {
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState('');
  const [openGroup, setOpenGroup] = useState(null);
  const chosen = new Set(chosenKeys);
  const view = pickerView(catalog, chosenKeys, openGroup, find);
  const close = () => { setOpen(false); setFind(''); setOpenGroup(null); };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700"
        title={`${buttonLabel}: choose what to show`}
      >
        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m6-15v15M4.5 19.5h15a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5h-15A1.5 1.5 0 0 0 3 6v12a1.5 1.5 0 0 0 1.5 1.5Z" />
        </svg>
        {buttonLabel}
      </button>
      {open && (
        <Modal
          title={title}
          subtitle={subtitle}
          onClose={close}
          width={440}
        >
          {catalog.length > FIND_THRESHOLD && (
            <input
              type="text"
              value={find}
              onChange={e => setFind(e.target.value)}
              aria-label="Find a column"
              placeholder="Find a field, also of linked items..."
              className="w-full mb-2 px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-xs bg-white dark:bg-gray-700 dark:text-gray-200 dark:placeholder-gray-500"
            />
          )}
          {view.trail.length > 0 && (
            <nav aria-label="Column group" className="flex items-center gap-1 mb-2 text-xs">
              <button type="button" onClick={() => setOpenGroup(null)} className="text-blue-600 dark:text-blue-400 hover:underline">
                All columns
              </button>
              {view.trail.map((step, i) => (
                <span key={step.key} className="flex items-center gap-1">
                  <span className="text-gray-500" aria-hidden="true">›</span>
                  {i < view.trail.length - 1 ? (
                    <button type="button" onClick={() => setOpenGroup(step.key)} className="text-blue-600 dark:text-blue-400 hover:underline">
                      {step.label}
                    </button>
                  ) : (
                    <span className="font-medium text-gray-800 dark:text-gray-200">{step.label}</span>
                  )}
                </span>
              ))}
            </nav>
          )}
          <ul className="max-h-80 overflow-auto divide-y divide-gray-100 dark:divide-gray-700 border border-gray-200 dark:border-gray-700 rounded">
            {view.rows.map(c => (
              <li key={c.key}>
                <label className="flex items-center gap-2 px-2 py-1.5 text-sm text-gray-800 dark:text-gray-200 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700/50">
                  <input
                    type="checkbox"
                    checked={chosen.has(c.key)}
                    onChange={() => onToggle(c.key)}
                    className="rounded"
                  />
                  <span className="flex-1 truncate">{c.label}</span>
                  {c.builtIn && <span className="text-[10px] text-gray-600 dark:text-gray-400">default</span>}
                </label>
              </li>
            ))}
            {view.groups.length > 0 && (
              <li className="px-2 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-400 bg-gray-50 dark:bg-gray-800">
                Linked
              </li>
            )}
            {view.groups.map(g => (
              <li key={g.key}>
                <button
                  type="button"
                  onClick={() => setOpenGroup(g.key)}
                  className="w-full flex items-center gap-2 px-2 py-1.5 text-sm text-left text-blue-700 dark:text-blue-300 hover:bg-gray-50 dark:hover:bg-gray-700/50"
                >
                  <span className="flex-1 truncate">{g.label}</span>
                  {g.chosen > 0 && <span className="text-[10px] text-gray-600 dark:text-gray-400">{g.chosen} shown</span>}
                  <span aria-hidden="true">›</span>
                </button>
              </li>
            ))}
            {view.rows.length === 0 && view.groups.length === 0 && (
              <li className="px-2 py-3 text-xs text-gray-600 dark:text-gray-400">No column matches.</li>
            )}
          </ul>
          <div className="flex items-center justify-between mt-3">
            <SecondaryButton onClick={onReset}>Reset to default</SecondaryButton>
            <PrimaryButton onClick={close}>Done</PrimaryButton>
          </div>
        </Modal>
      )}
    </>
  );
}
