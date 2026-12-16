import { LEVEL_LABELS } from './linkFormat';

// One link strength: a bar from 0 to 1, the number and the level the API gave
// it. The top of a tree has nobody to compare with, so it has no strength.

const BAR = {
  strong: 'bg-green-600 dark:bg-green-500',
  moderate: 'bg-blue-600 dark:bg-blue-500',
  weak: 'bg-gray-400 dark:bg-gray-500',
};
const BADGE = {
  strong: 'bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-300',
  moderate: 'bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-300',
  weak: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
};

export default function LinkStrength({ strength, level }) {
  if (strength == null) {
    return <span className="text-xs text-gray-600 dark:text-gray-400" title="The top of a tree has nobody to compare with">No comparison</span>;
  }
  return (
    <div className="flex items-center gap-2" title="The cautious gap between the two shares: 0 is no link, 1 is a certain one">
      <div className="h-2 w-20 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700" aria-hidden="true">
        <div className={`h-full rounded-full ${BAR[level] || BAR.weak}`} style={{ width: `${Math.round(strength * 100)}%` }} />
      </div>
      <span className="w-9 text-right font-mono text-xs text-gray-700 dark:text-gray-300">{strength.toFixed(2)}</span>
      <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${BADGE[level] || BADGE.weak}`}>{LEVEL_LABELS[level] || level}</span>
    </div>
  );
}
