import { tabBadge } from '@ui/utils/tabBadge';
import { detailTabIconBg } from '@ui/App.helpers';
import ContextTemplateIcon from '@ui/components/contexts/ContextTemplateIcon';

// One dynamic detail tab (#user:id, #resource:id, …) in the app header nav,
// with its type badge and a hover-revealed close button. A context tab shows
// its template's neutral icon (building, grid, …) instead of a letter.
export default function DetailTab({ tab, active, onSelect, onClose }) {
  const icon = tabBadge(tab.type);
  const iconBg = detailTabIconBg(tab.type);
  return (
    <button
      onClick={onSelect}
      className={`group flex items-center gap-1.5 pl-2 pr-1 py-2 text-sm font-medium rounded-t-lg border border-b-0 transition-colors whitespace-nowrap max-w-[200px] ${
        active
          ? 'bg-canvas text-info border-border'
          : 'bg-transparent text-text-muted border-transparent hover:text-text hover:bg-surface-raised'
      }`}
    >
      {tab.type === 'context'
        ? <span className="inline-flex items-center justify-center w-4 h-4 text-text-muted" data-testid="detail-tab-template-icon"><ContextTemplateIcon category={tab.category} /></span>
        : <span className={`inline-flex items-center justify-center w-4 h-4 rounded-sm text-4xs font-bold ${iconBg}`}>{icon}</span>}
      <span className="truncate max-w-[140px]">{tab.displayName}</span>
      <span
        onClick={(e) => { e.stopPropagation(); onClose(tab.type, tab.id); }}
        className="ml-0.5 p-0.5 rounded hover:bg-border text-text-muted hover:text-text opacity-0 group-hover:opacity-100 transition-opacity"
        title="Close"
      >
        <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </span>
    </button>
  );
}
