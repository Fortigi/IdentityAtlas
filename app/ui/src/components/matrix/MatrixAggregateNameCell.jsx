import Button from '@ui/components/ui/Button';

// Names-row cell for a collapsed aggregate column: shows the user COUNT plus two
// explode controls — ▾ = all members (direct + indirect), ↳ = direct only.
//
// The cell is tinted with the `info` token, the one the grid uses everywhere for
// "this column is folded"; the count repeats it as text so the tint is never the
// only thing saying so.
export default function MatrixAggregateNameCell({ user, rowSpan, onToggleMembers }) {
  return (
    <th
      rowSpan={rowSpan}
      className="sticky top-0 z-20 border-b border-r border-border px-0 py-0 text-center bg-info/10"
      style={{ height: '100px', width: '24px', minWidth: '24px', verticalAlign: 'bottom' }}
      title={`${user.userCount} ${user.userCount === 1 ? 'user' : 'users'} in ${user.value || '(none)'}`}
    >
      <div className="flex flex-col items-center justify-end h-full pb-1 gap-0.5">
        <span className="text-3xs font-semibold text-info">{user.userCount}</span>
        <Button
          variant="quiet"
          size="glyph"
          onClick={(e) => { e.stopPropagation(); onToggleMembers?.(user.sortKeys, user.level, 'all'); }}
          title="Show all members here (direct + indirect)"
          ariaLabel="Show all members here (direct + indirect)"
        >▾</Button>
        <Button
          variant="quiet"
          size="glyph"
          onClick={(e) => { e.stopPropagation(); onToggleMembers?.(user.sortKeys, user.level, 'direct'); }}
          title="Show direct members at this level only"
          ariaLabel="Show direct members at this level only"
        >↳</Button>
      </div>
    </th>
  );
}
