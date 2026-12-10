import { resourcesLine } from './uploadMapping.helpers';

// The preview's resources part, when resources are found by key: one line of
// counts, the matches by name (open: each one is a judgement the analyst should
// check), the matches by key or number, and the units that found nothing.

const sampleCount = (samples) => `${samples.length}${samples.length === 50 ? '+' : ''}`;

export default function UploadPreviewResources({ stats }) {
  if (!stats) return null;
  return (
    <>
      <div className="text-gray-700 dark:text-gray-300" data-testid="upload-resources">Resources: {resourcesLine(stats)}</div>
      <Matches title="Resources matched by name" samples={stats.nameSamples} open tone="amber" badge="by name" testId="upload-resources-by-name" />
      <Matches title="Resources matched by key" samples={stats.samples} testId="upload-resources-by-key" />
      {stats.ambiguousSamples?.length > 0 && (
        <details data-testid="upload-resources-ambiguous">
          <summary className="cursor-pointer text-gray-700 dark:text-gray-300">Resources whose name fits more than one unit ({sampleCount(stats.ambiguousSamples)})</summary>
          <ul className="mt-1 max-h-40 overflow-auto pl-4 text-gray-700 dark:text-gray-300">
            {stats.ambiguousSamples.map(s => <li key={s.resource}>{s.resource}</li>)}
          </ul>
        </details>
      )}
      {stats.unitsWithoutSamples?.length > 0 && (
        <details data-testid="upload-resources-without">
          <summary className="cursor-pointer text-gray-700 dark:text-gray-300">Units without resources ({sampleCount(stats.unitsWithoutSamples)})</summary>
          <ul className="mt-1 max-h-40 overflow-auto pl-4 text-gray-700 dark:text-gray-300">
            {stats.unitsWithoutSamples.map(u => <li key={u.key}>{u.key}{u.unit && u.unit !== u.key ? ` — ${u.unit}` : ''}</li>)}
          </ul>
        </details>
      )}
    </>
  );
}

const TONE = {
  amber: 'rounded border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200',
  plain: 'text-gray-700 dark:text-gray-300',
};

function Matches({ title, samples, open = false, tone = 'plain', badge = null, testId }) {
  if (!samples?.length) return null;
  return (
    <details open={open} data-testid={testId} className={TONE[tone]}>
      <summary className="cursor-pointer font-medium">{title} ({sampleCount(samples)}){badge ? ' — check these before importing' : ''}</summary>
      <ul className="mt-1 max-h-40 overflow-auto pl-4">
        {samples.map(s => (
          <li key={`${s.key}:${s.resource}`}>
            {badge && <span className="mr-1 rounded bg-amber-200 px-1 text-[10px] font-semibold uppercase text-amber-900 dark:bg-amber-700 dark:text-amber-100">{badge}</span>}
            {s.resource}
            <span className="text-gray-600 dark:text-gray-400">{s.resourceType ? ` (${s.resourceType})` : ''}</span>
            {' → '}{s.key}{s.unit && s.unit !== s.key ? ` ${s.unit}` : ''}
            {s.how === 'number' && <span className="text-gray-600 dark:text-gray-400"> — by number</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}
