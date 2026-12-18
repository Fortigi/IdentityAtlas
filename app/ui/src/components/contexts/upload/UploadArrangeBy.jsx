import { levelCandidates, canAddLevel, addLevel, removeLevel, setLevelColumn, renameGroup, levelValues, groupSummary,
  factCandidates, toggleFact } from './arrangeBy.helpers';

// "Arrange the units by": columns that build the tree above the units — first
// the status (Active / Finished), then the owning department — each value's
// group renamable. And "Show on each unit": the columns shown at the top of
// each unit's page. The rules: arrangeBy.helpers.js.

const INPUT = 'border rounded px-2 py-1 text-xs bg-white dark:bg-gray-800 dark:text-gray-200 dark:border-gray-600';
const LEGEND = 'text-xs font-medium text-gray-700 dark:text-gray-300';
const HELP = 'text-[11px] text-gray-600 dark:text-gray-400';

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
          <button type="button" onClick={() => onChange(addLevel(analysis, mapping))} className="mt-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400">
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
    <li className="rounded border border-gray-200 p-2 dark:border-gray-700">
      <div className="flex items-center gap-2">
        <span className="text-xs text-gray-600 dark:text-gray-400">{index + 1}.</span>
        <select aria-label={`Level ${index + 1}`} value={level.column} className={INPUT}
          onChange={e => onChange(setLevelColumn(mapping, index, e.target.value))}>
          {options.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <span className={HELP} data-testid="level-groups">{groupSummary(rows)}</span>
        <button type="button" aria-label={`Remove level ${level.column}`} onClick={() => onChange(removeLevel(mapping, index))}
          className="ml-auto text-xs text-gray-600 hover:text-red-600 dark:text-gray-400">Remove</button>
      </div>
      <table className="mt-1 text-xs">
        <tbody>
          {rows.map(r => (
            <tr key={r.value}>
              <td className="pr-2 text-gray-800 dark:text-gray-200">{r.value} <span className="text-gray-500">({r.count})</span></td>
              <td className="pr-1 text-gray-500">→</td>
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
            <label className="flex items-center gap-1 text-xs text-gray-800 dark:text-gray-200">
              <input type="checkbox" aria-label={`Show ${c} on each unit`} checked={facts.includes(c)} onChange={() => onChange(toggleFact(analysis, mapping, c))} />
              {c}
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
