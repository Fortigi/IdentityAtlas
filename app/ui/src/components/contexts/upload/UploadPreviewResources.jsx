import { resourcesLine } from './uploadMapping.helpers';

// The preview's resources part, when resources are found by key: one line of
// counts, the matches by name (open: each one is a judgement the analyst should
// check), the matches by key or number, and the units that found nothing.

const sampleCount = (samples) => `${samples.length}${samples.length === 50 ? '+' : ''}`;

export default function UploadPreviewResources({ stats }) {
  if (!stats) return null;
  return (
    <>
      <div className="text-text" data-testid="upload-resources">Resources: {resourcesLine(stats)}</div>
      <Matches title="Resources matched by name" samples={stats.nameSamples} open tone="amber" badge="by name" testId="upload-resources-by-name" />
      <Matches title="Resources matched by key" samples={stats.samples} testId="upload-resources-by-key" />
      {stats.ambiguousSamples?.length > 0 && (
        <details data-testid="upload-resources-ambiguous">
          <summary className="cursor-pointer text-text">Resources whose name fits more than one unit ({sampleCount(stats.ambiguousSamples)})</summary>
          <ul className="mt-1 max-h-40 overflow-auto pl-4 text-text">
            {stats.ambiguousSamples.map(s => <li key={s.resource}>{s.resource}</li>)}
          </ul>
        </details>
      )}
      {stats.unitsWithoutSamples?.length > 0 && (
        <details data-testid="upload-resources-without">
          <summary className="cursor-pointer text-text">Units without resources ({sampleCount(stats.unitsWithoutSamples)})</summary>
          <ul className="mt-1 max-h-40 overflow-auto pl-4 text-text">
            {stats.unitsWithoutSamples.map(u => <li key={u.key}>{u.key}{u.unit && u.unit !== u.key ? ` — ${u.unit}` : ''}</li>)}
          </ul>
        </details>
      )}
    </>
  );
}

const TONE = {
  amber: 'rounded border border-warning/30 bg-warning/10 px-3 py-2 text-warning',
  plain: 'text-text',
};

function Matches({ title, samples, open = false, tone = 'plain', badge = null, testId }) {
  if (!samples?.length) return null;
  return (
    <details open={open} data-testid={testId} className={TONE[tone]}>
      <summary className="cursor-pointer font-medium">{title} ({sampleCount(samples)}){badge ? ' — check these before importing' : ''}</summary>
      <ul className="mt-1 max-h-40 overflow-auto pl-4">
        {samples.map(s => (
          <li key={`${s.key}:${s.resource}`}>
            {badge && <span className="mr-1 rounded bg-warning/10 px-1 text-3xs font-semibold uppercase text-warning">{badge}</span>}
            {s.resource}
            <span className="text-text-muted">{s.resourceType ? ` (${s.resourceType})` : ''}</span>
            {' → '}{s.key}{s.unit && s.unit !== s.key ? ` ${s.unit}` : ''}
            {s.how === 'number' && <span className="text-text-muted"> — by number</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}
