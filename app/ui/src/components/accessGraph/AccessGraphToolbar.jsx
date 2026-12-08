import { relStyle } from './accessGraphPresentation';

const DIRECTIONS = [['up', 'Who has it'], ['both', 'Both'], ['down', 'What it gives']];
const DEPTHS = [[1, '1'], [2, '2'], [4, 'All']];

function Segmented({ label, options, value, onChange }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-gray-600 dark:text-gray-400">{label}</span>
      <div role="group" aria-label={label} className="flex rounded-lg border border-gray-300 dark:border-gray-600 overflow-hidden">
        {options.map(([v, text]) => (
          <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}
            className={`min-h-[36px] min-w-[36px] px-3 text-sm font-semibold ${value === v
              ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-gray-900'
              : 'bg-white text-gray-700 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700'}`}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

// Direction, steps, persons, and the legend — which doubles as the relation filter.
export default function AccessGraphToolbar({ direction, depth, persons, rels, hidden, isDark, onDirection, onDepth, onPersons, onToggleRel }) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
      <Segmented label="Show" options={DIRECTIONS} value={direction} onChange={onDirection} />
      <Segmented label="Steps" options={DEPTHS} value={depth} onChange={onDepth} />
      <button type="button" aria-pressed={persons} onClick={() => onPersons(!persons)}
        className={`min-h-[36px] px-3 rounded-lg border text-sm font-semibold ${persons
          ? 'bg-blue-700 border-blue-700 text-white dark:bg-blue-500 dark:border-blue-500 dark:text-gray-900'
          : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50 dark:bg-gray-800 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700'}`}>
        Persons behind accounts
      </button>
      <div className="flex flex-wrap items-center gap-1 ml-auto" role="group" aria-label="Relations shown">
        {rels.map(rel => {
          const s = relStyle(rel);
          const off = hidden.has(rel);
          return (
            <button key={rel} type="button" aria-pressed={!off} onClick={() => onToggleRel(rel)}
              className={`min-h-[36px] px-2 rounded-lg flex items-center gap-2 text-xs font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 ${off ? 'opacity-60' : ''}`}>
              <svg aria-hidden="true" width="22" height="4"><line x1="1" y1="2" x2="21" y2="2" stroke={isDark ? s.dark : s.light} strokeWidth="2" strokeDasharray={s.dash === 'none' ? undefined : s.dash} /></svg>
              <span className={off ? 'line-through' : ''}>{s.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
