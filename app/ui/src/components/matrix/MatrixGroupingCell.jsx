import { GROUP_ROW_H, computeGroupingCell } from './MatrixColumnHeaders.helpers';

// One merged grouping <th> on an attribute row. Depending on its column it is a
// plain merged group, a collapsed aggregate (click to expand), a member-explode
// header (click to collapse), or a child-count cell.
export default function MatrixGroupingCell({ span, col, rowIdx, onToggleCollapse, onToggleMembers }) {
  const { onClick, title, highlight, showChildCount, childCount, label } = computeGroupingCell({
    col, rowIdx, span, onToggleCollapse, onToggleMembers,
  });
  return (
    <th
      colSpan={span.span}
      onClick={onClick}
      title={title}
      className={`border-b border-r border-border px-0 py-0 text-center ${
        highlight ? 'bg-info/10' : 'bg-surface-raised'
      } ${onClick ? 'cursor-pointer hover:bg-info/20' : ''}`}
      style={{ height: `${GROUP_ROW_H}px`, minWidth: `${span.span * 24}px` }}
    >
      {showChildCount ? (
        <span className="text-2xs font-semibold text-info">{childCount}</span>
      ) : (
        <div
          className={`text-3xs font-semibold ${highlight ? 'text-info' : 'text-text'}`}
          style={{
            writingMode: 'vertical-lr', textOrientation: 'mixed', transform: 'rotate(180deg)',
            maxHeight: '110px', overflow: 'hidden', whiteSpace: 'nowrap', margin: '0 auto',
          }}
        >
          {label}
        </div>
      )}
    </th>
  );
}
