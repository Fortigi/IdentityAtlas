import ColumnPicker from './ColumnPicker';
import Chip from './ui/Chip';
import { chosenChips } from './ColumnField.helpers';
import { toggleColumnKey } from './listColumns.helpers';

/**
 * A list of chosen fields as removable chips, in the order chosen, plus the
 * ColumnPicker dialog to add more — the same dialog the entity lists use, so a
 * field of a linked item (an owner's department) is picked the same way
 * everywhere.
 *
 * Props:
 *   catalog      ColumnPicker catalog
 *   chosenKeys   string[]
 *   onChange(keys)
 *   onReset()    back to the default
 *   knownLabels  { key: label } for chosen keys the catalog does not (yet) hold
 *   buttonLabel, title, subtitle — passed to ColumnPicker
 *   emptyText    shown when nothing is chosen
 */
export default function ColumnField({
  catalog, chosenKeys, onChange, onReset, knownLabels, buttonLabel, title, subtitle, emptyText = 'Nothing chosen.',
}) {
  const chips = chosenChips(catalog, chosenKeys, knownLabels);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {chips.map(c => (
        <Chip key={c.key} variant="info" size="md"
          className="rounded-full py-0.5 pl-2.5 pr-1 font-medium">
          {c.label}
          <button type="button" aria-label={`Remove ${c.label}`}
            onClick={() => onChange(chosenKeys.filter(k => k !== c.key))}
            className="rounded-full px-1 leading-none hover:bg-info/20">
            ×
          </button>
        </Chip>
      ))}
      {chips.length === 0 && <span className="text-xs text-text-muted">{emptyText}</span>}
      <ColumnPicker
        catalog={catalog}
        chosenKeys={chosenKeys}
        onToggle={key => onChange(toggleColumnKey(chosenKeys, key))}
        onReset={onReset}
        buttonLabel={buttonLabel}
        title={title}
        subtitle={subtitle}
      />
    </div>
  );
}
