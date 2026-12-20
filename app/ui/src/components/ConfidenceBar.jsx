const CONFIDENCE_TOOLTIP = 'Correlation confidence — how certain the system is that the linked accounts belong to the same person.';

export default function ConfidenceBar({ confidence }) {
  if (confidence == null) {
    return (
      <div className="flex items-center gap-2" title={`${CONFIDENCE_TOOLTIP} Not yet calculated.`}>
        <div className="w-20 h-2 bg-surface-raised rounded-full" />
        <span className="text-xs font-mono text-text-muted w-8 text-right">—%</span>
      </div>
    );
  }
  // A soft fill per confidence band, from the status tokens at 40% — the
  // saturation a solid block takes per the Style Guide (§ saturation), and the
  // same four steps in both themes without a `dark:` counterpart (#1903).
  const color = confidence >= 90 ? 'bg-success/40' : confidence >= 70 ? 'bg-info/40' : confidence >= 50 ? 'bg-warning/40' : 'bg-danger/40';
  return (
    <div className="flex items-center gap-2" title={`${CONFIDENCE_TOOLTIP} ${confidence}%`}>
      <div className="w-20 h-2 bg-surface-raised rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${confidence}%` }} />
      </div>
      <span className="text-xs font-mono text-text-muted w-8 text-right">{confidence}%</span>
    </div>
  );
}
