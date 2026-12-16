import { pillClass } from '@ui/utils/pillStyles';
import { relStyle } from './accessGraphPresentation';

const DEPTHS = [[1, '1 step'], [2, '2 steps'], [4, 'All']];

function Pills({ label, options, value, onChange }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-gray-600 dark:text-gray-400">{label}</span>
      <div role="group" aria-label={label} className="flex gap-1">
        {options.map(([v, text]) => (
          <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={pillClass(value === v)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

// Steps, persons, systems, and the legend — which doubles as the relation filter.
export default function AccessGraphToolbar({ depth, maxDepth = Infinity, persons, systems, rels, hidden, isDark, onDepth, onPersons, onSystems, onToggleRel }) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      <Pills label="Depth" options={DEPTHS.filter(([v]) => v <= maxDepth)} value={depth} onChange={onDepth} />
      <button type="button" aria-pressed={persons} onClick={() => onPersons(!persons)} className={pillClass(persons)}>
        Persons behind accounts
      </button>
      <button type="button" aria-pressed={systems} onClick={() => onSystems(!systems)} className={pillClass(systems)}
        title="Draw the system each account and resource lives in">
        Systems
      </button>
      <div className="flex flex-wrap items-center gap-1 ml-auto" role="group" aria-label="Relations shown">
        {rels.map(rel => {
          const s = relStyle(rel);
          const off = hidden.has(rel);
          return (
            <button key={rel} type="button" aria-pressed={!off} onClick={() => onToggleRel(rel)}
              title={off ? `Show ${s.label} lines` : `Hide ${s.label} lines`}
              className={`px-2 py-0.5 rounded flex items-center gap-1.5 text-xs font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 ${off ? 'opacity-60' : ''}`}>
              <svg aria-hidden="true" width="18" height="4"><line x1="1" y1="2" x2="17" y2="2" stroke={isDark ? s.dark : s.light} strokeWidth="2" strokeDasharray={s.dash === 'none' ? undefined : s.dash} /></svg>
              <span className={off ? 'line-through' : ''}>{s.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
