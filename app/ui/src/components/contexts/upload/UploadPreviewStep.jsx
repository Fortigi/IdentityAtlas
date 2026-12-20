import { countsLine, membersLine, holdersLine } from './uploadMapping.helpers';
import { memberKindLabel } from '@ui/utils/contextStyles';
import UploadPreviewResources from './UploadPreviewResources';
import { groupsLine } from './arrangeBy.helpers';

// Step "Preview": what the import would do — units new / changed / unchanged /
// not in this file, how the members matched (with the first values that did
// not), how the owners matched, the matches that were only a near miss
// ("fuzzy", visibly marked, so the analyst sees them before importing), rows
// that stop the import, and for a list uploaded before the choice to remove
// units the file no longer has.

export default function UploadPreviewStep({ preview, updating, removeMissing, onRemoveMissing }) {
  if (!preview) return <p className="text-xs text-text-muted">Working out what would change…</p>;
  return (
    <div className="space-y-3 text-xs">
      <div className="rounded border border-border bg-surface-raised p-3">
        <div className="font-semibold text-text">{preview.unitCount} units in {preview.trees.length === 1 ? 'one tree' : `${preview.trees.length} trees`}</div>
        <div className="mt-1 text-text" data-testid="upload-counts">{countsLine(preview.contexts)}</div>
        <div className="mt-1 text-text" data-testid="upload-members">Members: {membersLine(preview.members)}</div>
        {preview.owners && <div className="mt-1 text-text" data-testid="upload-owners">Owners: {membersLine(preview.owners)}</div>}
        {groupsLine(preview.groups) && <div className="mt-1 text-text" data-testid="upload-groups">Arranged in {groupsLine(preview.groups)}</div>}
        {holdersLine(preview.holders) && <div className="mt-1 text-text" data-testid="upload-holders">Who answers: {holdersLine(preview.holders)}</div>}
        {preview.resources && <div className="mt-1 space-y-1"><UploadPreviewResources stats={preview.resources} /></div>}
        {preview.trees.length > 1 && <p className="mt-1 text-text-muted">Each unit is linked to its twin in the other tree.</p>}
      </div>
      <Messages title="These rows stop the import" items={preview.errors} tone="error" />
      <Messages title="Warnings" items={preview.warnings} tone="warning" />
      <FuzzyMatches title="Members matched by a near miss" samples={preview.members?.fuzzySamples} testId="upload-fuzzy-members" />
      <FuzzyMatches title="Owners matched by a near miss" samples={preview.owners?.fuzzySamples} testId="upload-fuzzy-owners" />
      <Unmatched title="Members that matched nothing" samples={preview.members?.unmatchedSamples} />
      <Unmatched title="Owners that matched nothing" samples={preview.owners?.unmatchedSamples} />
      {updating && (
        <label className="flex items-start gap-2 text-text">
          <input type="checkbox" checked={removeMissing} onChange={e => onRemoveMissing(e.target.checked)} className="mt-0.5" />
          <span>
            Remove units no longer in the file
            <span className="block text-2xs text-text-muted">
              {preview.contexts.notInFile ? `${preview.contexts.notInFile} unit(s) of this list are not in the file. ` : ''}Unticked, they are kept as they are.
            </span>
          </span>
        </label>
      )}
    </div>
  );
}

const TONES = {
  error: 'border-danger/30 bg-danger/10 text-danger',
  warning: 'border-warning/30 bg-warning/10 text-warning',
};

function Messages({ title, items, tone }) {
  if (!items?.length) return null;
  return (
    <div className={`rounded border px-3 py-2 ${TONES[tone]}`}>
      <div className="font-medium">{title}</div>
      <ul className="mt-1 list-disc pl-4">{items.map(m => <li key={m}>{m}</li>)}</ul>
    </div>
  );
}

const sampleCount = (samples) => `${samples.length}${samples.length === 50 ? '+' : ''}`;

// Near misses are open by default: each one is a guess the analyst should see.
function FuzzyMatches({ title, samples, testId }) {
  if (!samples?.length) return null;
  return (
    <details open data-testid={testId} className="rounded border border-warning/30 bg-warning/10 px-3 py-2 text-warning">
      <summary className="cursor-pointer font-medium">{title} ({sampleCount(samples)}) — check these before importing</summary>
      <ul className="mt-1 max-h-40 overflow-auto pl-4">
        {samples.map(s => (
          <li key={`${s.kind}:${s.value}`}>
            <span className="mr-1 rounded bg-warning/10 px-1 text-3xs font-semibold uppercase text-warning">fuzzy</span>
            {s.value} → {s.matched}
          </li>
        ))}
      </ul>
    </details>
  );
}

function Unmatched({ title, samples }) {
  if (!samples?.length) return null;
  return (
    <details>
      <summary className="cursor-pointer text-text">{title} ({sampleCount(samples)})</summary>
      <ul className="mt-1 max-h-40 overflow-auto pl-4 text-text">
        {samples.map(s => (
          <li key={`${s.kind}:${s.value}`}>
            {s.value} <span className="text-text-muted">— {memberKindLabel(s.kind).toLowerCase()}, {s.reason}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
