import { formatRelativeTime } from '@ui/utils/formatters';
import Button from '@ui/components/ui/Button';
import { sourceText } from './adjustTree.helpers';

// The bar above the Adjust tree screen: the tree's name, where it comes from
// and when it was last refreshed, how many adjustments it carries, Refresh
// (a generated tree, for someone who may change it) and Close.
//
// Its three actions are the shared `info` button at the `toolbar` step — the
// outlined interactive button, which is what the header's own class constant
// was spelling out by hand.

export default function AdjustTreeHeader({ tree, adjustmentCount, editable, onRefresh, refreshing, onChangeSettings, onClose }) {
  const lastRun = tree.source?.lastRunAt;
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border bg-surface px-4 py-3">
      <h1 className="text-lg font-semibold text-text">{tree.name}</h1>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-text-muted">
        <span>{sourceText(tree)}</span>
        {lastRun && <span>Refreshed {formatRelativeTime(lastRun)}</span>}
        <span>{adjustmentCount} adjustment{adjustmentCount === 1 ? '' : 's'}</span>
        {!editable && <span>Read only</span>}
      </div>
      <div className="flex-1" />
      {editable && tree.kind === 'generated' && onChangeSettings && (
        <Button variant="info" size="toolbar" onClick={onChangeSettings} disabled={refreshing}
          title="Open the wizard on the settings this tree was built with">
          Change settings
        </Button>
      )}
      {editable && tree.kind === 'generated' && onRefresh && (
        <Button variant="info" size="toolbar" onClick={onRefresh} disabled={refreshing}
          title="Read the source again; your adjustments are applied again on top">
          {refreshing ? 'Refreshing…' : 'Refresh from source'}
        </Button>
      )}
      {onClose && <Button variant="info" size="toolbar" onClick={onClose}>Close</Button>}
    </header>
  );
}
