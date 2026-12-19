import Badge from '@ui/components/ui/Badge';
import UnitPanel from './UnitPanel';
import AttentionPanel from './AttentionPanel';
import AdjustmentsPanel from './AdjustmentsPanel';
import { liveAdjustments } from './adjustTree.helpers';

// The right-hand side of the Adjust tree screen: three tabs — the selected
// Unit, Needs attention (count) and Adjustments (count of the changes still
// in force) — and the panel of the active one.

// The count beside a tab name: the shared status pill, in the warning token
// once "Needs attention" has something in it.
function TabCount({ count, warn }) {
  return <Badge variant={warn && count > 0 ? 'warning' : 'neutral'} className="tabular-nums">{count}</Badge>;
}

export default function AdjustTreeSidePanel({ tab, onTab, unit, data, treeKey, editable, actions }) {
  const { tree, adjustments, attention, version } = data;
  const tabs = [
    { key: 'unit', label: 'Unit' },
    { key: 'attention', label: 'Needs attention', badge: <TabCount count={attention.length} warn /> },
    { key: 'log', label: 'Adjustments', badge: <TabCount count={liveAdjustments(adjustments).length} /> },
  ];
  return (
    <section aria-label="Details" className="min-w-0 rounded-lg border border-border bg-surface">
      <div role="tablist" aria-label="Details" className="flex flex-wrap border-b border-border px-2">
        {tabs.map(t => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => onTab(t.key)}
            className={`border-b-2 px-3 pb-2 pt-2.5 text-sm ${tab === t.key
              ? 'border-info font-semibold text-text'
              : 'border-transparent text-text-muted hover:text-text'}`}>
            {t.label}{t.badge && ' '}{t.badge}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="p-4">
        {tab === 'unit' && (unit
          ? <UnitPanel key={unit.id} unit={unit} units={tree.units} treeKey={treeKey} targetType={tree.targetType}
              adjustments={adjustments} editable={editable} version={version} onPost={actions.post} onGroup={actions.group} />
          : <p className="text-sm text-text-muted">Pick a unit in the tree.</p>)}
        {tab === 'attention' && <AttentionPanel items={attention} editable={editable} onAction={actions.attention} />}
        {tab === 'log' && (
          <AdjustmentsPanel adjustments={adjustments} editable={editable}
            onUndo={actions.undo} onRedo={actions.redo} onFollow={actions.follow} />
        )}
      </div>
    </section>
  );
}
