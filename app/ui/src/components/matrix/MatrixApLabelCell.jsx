import { getAccessPackageColor } from '@ui/utils/colors';
import { isApCategoryBoundary, apLeftBorderClass, isProposedStart, PROPOSED_GAP_STYLE } from './MatrixColumnHeaders.helpers';

// Access-package label cell on the pinned names row — carries the rotated AP
// name and opens the access-package detail on click.
export default function MatrixApLabelCell({ accessPackages, idx, isDark, rowSpan, onOpenDetail }) {
  const isCategoryBoundary = isApCategoryBoundary(accessPackages, idx);
  const proposedStart = isProposedStart(accessPackages, idx);
  const ap = accessPackages[idx];
  return (
    <th
      rowSpan={rowSpan}
      className={`sticky top-0 z-20 border-b border-r border-border px-0 py-0 text-center ${apLeftBorderClass(idx, isCategoryBoundary, proposedStart)}`}
      style={{ backgroundColor: getAccessPackageColor(idx, isDark), width: '24px', minWidth: '24px', height: '100px', verticalAlign: 'bottom', ...(proposedStart ? PROPOSED_GAP_STYLE : {}) }}
      title={`${ap.displayName}\nRole portfolio: ${ap.catalogName || ''}${ap.categoryName ? '\nCategory: ' + ap.categoryName : ''}`}
    >
      <div
        className="text-3xs text-text font-medium select-none cursor-pointer hover:text-info"
        style={{ writingMode: 'vertical-lr', textOrientation: 'mixed', transform: 'rotate(180deg)', maxHeight: '95px', overflow: 'hidden', whiteSpace: 'nowrap', margin: '0 auto' }}
        onClick={() => onOpenDetail?.('access-package', ap.id, ap.displayName)}
      >
        {ap.displayName}
      </div>
    </th>
  );
}
