import { useState } from 'react';
import { Modal, PrimaryButton, SecondaryButton } from '@ui/components/contexts/ModalPrimitives';

// Show the find box once the list is long enough to need one (extended
// attributes can add hundreds of fields).
const FIND_THRESHOLD = 12;

/**
 * "Columns" button + dialog for an entity list page: check a column to show
 * it, uncheck to hide it. Changes apply immediately.
 *
 * Props:
 *   catalog      [{key, label, builtIn}] — every column the user can pick
 *   chosenKeys   string[] — the keys shown now
 *   onToggle(key)
 *   onReset()    — back to the page's default columns
 */
export default function ColumnPicker({ catalog, chosenKeys, onToggle, onReset }) {
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState('');
  const chosen = new Set(chosenKeys);
  const q = find.trim().toLowerCase();
  const shown = q ? catalog.filter(c => c.label.toLowerCase().includes(q)) : catalog;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700"
        title="Choose which columns to show"
      >
        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m6-15v15M4.5 19.5h15a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5h-15A1.5 1.5 0 0 0 3 6v12a1.5 1.5 0 0 0 1.5 1.5Z" />
        </svg>
        Columns
      </button>
      {open && (
        <Modal
          title="Columns"
          subtitle="Pick the columns to show. Any field you can filter on can be a column."
          onClose={() => { setOpen(false); setFind(''); }}
          width={420}
        >
          {catalog.length > FIND_THRESHOLD && (
            <input
              type="text"
              value={find}
              onChange={e => setFind(e.target.value)}
              aria-label="Find a column"
              placeholder="Find a column..."
              className="w-full mb-2 px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-xs bg-white dark:bg-gray-700 dark:text-gray-200 dark:placeholder-gray-500"
            />
          )}
          <ul className="max-h-80 overflow-auto divide-y divide-gray-100 dark:divide-gray-700 border border-gray-200 dark:border-gray-700 rounded">
            {shown.map(c => (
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
            {shown.length === 0 && (
              <li className="px-2 py-3 text-xs text-gray-600 dark:text-gray-400">No column matches.</li>
            )}
          </ul>
          <div className="flex items-center justify-between mt-3">
            <SecondaryButton onClick={onReset}>Reset to default</SecondaryButton>
            <PrimaryButton onClick={() => { setOpen(false); setFind(''); }}>Done</PrimaryButton>
          </div>
        </Modal>
      )}
    </>
  );
}
