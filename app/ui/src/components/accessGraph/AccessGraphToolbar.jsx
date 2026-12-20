import Button from '@ui/components/ui/Button';
import { pillClass } from '@ui/utils/pillStyles';
import { relStyle } from './accessGraphPresentation';
import { useThemeTokens } from '@ui/contexts/ThemeContext';

const DEPTHS = [[1, '1 step'], [2, '2 steps'], [4, 'All']];

function Pills({ label, options, value, onChange }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-text-muted">{label}</span>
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

// Steps, persons, and the legend — which doubles as the relation filter.
export default function AccessGraphToolbar({ depth, maxDepth = Infinity, persons, rels, hidden, onDepth, onPersons, onToggleRel }) {
  const tokens = useThemeTokens();
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      <Pills label="Depth" options={DEPTHS.filter(([v]) => v <= maxDepth)} value={depth} onChange={onDepth} />
      <button type="button" aria-pressed={persons} onClick={() => onPersons(!persons)} className={pillClass(persons)}>
        Persons behind accounts
      </button>
      <div className="flex flex-wrap items-center gap-1 ml-auto" role="group" aria-label="Relations shown">
        {rels.map(rel => {
          const s = relStyle(rel);
          const off = hidden.has(rel);
          return (
            <Button key={rel} variant="ghost" size="sm" ariaPressed={!off} onClick={() => onToggleRel(rel)}
              title={off ? `Show ${s.label} lines` : `Hide ${s.label} lines`}
              className={`flex items-center gap-1.5 ${off ? 'opacity-60' : ''}`}>
              <svg aria-hidden="true" width="18" height="4"><line x1="1" y1="2" x2="17" y2="2" stroke={tokens[s.color]} strokeWidth="2" strokeDasharray={s.dash === 'none' ? undefined : s.dash} /></svg>
              <span className={off ? 'line-through' : ''}>{s.label}</span>
            </Button>
          );
        })}
      </div>
    </div>
  );
}
