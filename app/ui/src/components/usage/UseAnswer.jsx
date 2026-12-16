// Whether a permission is used, as a chip with what is known beside it. Shared by
// the list of what an account holds (accessGraph/HoldingsList.jsx) and the list of
// who holds access at a resource (./HolderUsageTab.jsx), so both say it the same way.
//
// A dash for what has no answer: a group or a role is not a permission on a place,
// so there is nothing to measure it against.

import { usageText } from '@ui/components/accessGraph/holdingUsage';

const USE_CHIP = {
  used: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300',
  notUsed: 'bg-amber-50 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
  notMeasured: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
};

export default function UseAnswer({ usage }) {
  const text = usageText(usage);
  if (!text) return <span className="text-gray-500 dark:text-gray-400">—</span>;
  return (
    <>
      <span className={`inline-block px-2 rounded-full text-xs font-medium ${USE_CHIP[text.key]}`}>{text.main}</span>
      {text.detail && <span className="block text-xs text-gray-600 dark:text-gray-400">{text.detail}</span>}
      {text.also && <span className="block text-xs text-amber-800 dark:text-amber-300">{text.also}</span>}
    </>
  );
}
