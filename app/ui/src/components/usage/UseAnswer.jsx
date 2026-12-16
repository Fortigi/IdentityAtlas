// What was seen of a permission, as plain text: facts, no colour and no verdict.
// Shared by the list of what an account holds (accessGraph/HoldingsList.jsx) and the
// list of who holds access at a resource (./HolderUsageSection.jsx).
//
// A dash for what has no answer: a group or a role is not a permission on a place,
// so there is nothing to measure it against.

import { usageText } from '@ui/components/accessGraph/holdingUsage';

export default function UseAnswer({ usage }) {
  const text = usageText(usage);
  if (!text) return <span className="text-gray-500 dark:text-gray-400">—</span>;
  return (
    <>
      <span className="block">{text.main}</span>
      {text.detail && <span className="block text-xs text-gray-600 dark:text-gray-400">{text.detail}</span>}
      {text.also && <span className="block text-xs text-gray-600 dark:text-gray-400">{text.also}</span>}
    </>
  );
}
