import { inputClass } from '@ui/components/ui/inputStyles';
import { levelCandidates, canAddLevel, addLevel, removeLevel, setLevelColumn, renameGroup, levelValues, groupSummary,
  factCandidates, toggleFact } from './arrangeBy.helpers';

// "Arrange the units by": columns that build the tree above the units — first
// the status (Active / Finished), then the owning department — each value's
// group renamable. And "Show on each unit": the columns shown at the top of
// each unit's page. The rules: arrangeBy.helpers.js.

const INPUT = inputClass('sm');
const LEGEND = 'text-xs font-medium text-text';
const HELP = 'text-2xs text-text-muted';

export default function UploadArrangeBy({ analysis, mapping, onChange }) {
  const levels = mapping.levels ?? [];
  return (
    <>
      <fieldset data-testid="upload-arrange-by">
        <legend className={LEGEND}>Arrange the units by</legend>
        <p className={HELP}>Each column adds a level of groups above the units, outermost first. Rename a value to put several in one group.</p>
        <ol className="mt-1 space-y-2">
          {levels.map((level, i) => (
            <Level key={level.column} analysis={analysis} mapping={mapping} level={level} index={i} onChange={onChange} />
          ))}
        </ol>
        {canAddLevel(analysis, mapping) && (
          <button type="button" onClick={() => onChange(addLevel(analysis, mapping))} className="mt-1 text-xs font-medium text-info hover:underline">
            + Add a level
          </button>
        )}
      </fieldset>
      <ShowOnEachUnit analysis={analysis} mapping={mapping} onChange={onChange} />
    </>
  );
}

function Level({ analysis, mapping, level, index, onChange }) {
  const rows = levelValues(analysis, level);
  const options = [level.column, ...levelCandidates(analysis, mapping)];
  return (
    <li className="rounded border border-border p-2">
      <div className="flex items-center gap-2">
        <span className="text-xs text-text-muted">{index + 1}.</span>
        <select aria-label={`Level ${index + 1}`} value={level.column} className={INPUT}
          onChange={e => onChange(setLevelColumn(mapping, index, e.target.value))}>
          {options.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <span className={HELP} data-testid="level-groups">{groupSummary(rows)}</span>
        <button type="button" aria-label={`Remove level ${level.column}`} onClick={() => onChange(removeLevel(mapping, index))}
          className="ml-auto text-xs text-text-muted hover:text-danger">Remove</button>
      </div>
      <table className="mt-1 text-xs">
        <tbody>
          {rows.map(r => (
            <tr key={r.value}>
              <td className="pr-2 text-text">{r.value} <span className="text-text-muted">({r.count})</span></td>
              <td className="pr-1 text-text-muted">→</td>
              <td>
                <input aria-label={`Group of ${r.value}`} value={r.renamed} placeholder={r.value} className={INPUT}
                  onChange={e => onChange(renameGroup(mapping, index, r.value, e.target.value))} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </li>
  );
}

function ShowOnEachUnit({ analysis, mapping, onChange }) {
  const columns = factCandidates(analysis, mapping);
  if (columns.length === 0) return null;
  const facts = mapping.factColumns ?? [];
  return (
    <fieldset data-testid="upload-facts">
      <legend className={LEGEND}>Show on each unit</legend>
      <p className={HELP}>At the top of each unit&apos;s page — status, dates, department. At most {analysis.limits?.facts}.</p>
      <ul className="mt-1 flex flex-wrap gap-x-3">
        {columns.map(c => (
          <li key={c}>
            <label className="flex items-center gap-1 text-xs text-text">
              <input type="checkbox" aria-label={`Show ${c} on each unit`} checked={facts.includes(c)} onChange={() => onChange(toggleFact(analysis, mapping, c))} />
              {c}
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
