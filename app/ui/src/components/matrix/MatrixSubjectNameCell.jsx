import Button from '@ui/components/ui/Button';
import {
  subjectTitle, subjectLabel, identityGlyph, subjectAccountCount,
  subjectLabelMaxHeight, ACCOUNT_ROW_H,
} from './MatrixColumnHeaders.helpers';

// Header cell for a single subject. Identity columns get an expand control (into
// their linked accounts) and, when they have any, a count of them; account
// columns are tinted with the `info` token.
//
// The same cell serves both header rows. On the names row it is sticky and 100px
// tall, and spans the accounts row (`rowSpan`) or its own account sub-columns
// (`colSpan`). On the accounts row (`inAccountsRow`) it is shorter and NOT
// sticky — a `top-0` cell there would pin on top of the names row.
export default function MatrixSubjectNameCell({
  user, expandedIdentities, onToggleIdentity, loadingIdentityCols, onOpenDetail,
  colSpan, rowSpan, inAccountsRow = false,
}) {
  const isIdentity = user.memberType === 'Identity';
  const isAcct = !!user.isAccountCol;
  const isExpanded = expandedIdentities?.has(user.id);
  const isLoadingCol = loadingIdentityCols?.has(user.id);
  const height = inAccountsRow ? `${ACCOUNT_ROW_H}px` : '100px';
  // Linked accounts this identity expands into — shown before expanding (so you
  // can tell which identities are worth a click) and kept while expanded.
  const accountCount = subjectAccountCount(user);
  return (
    <th
      colSpan={colSpan}
      rowSpan={rowSpan}
      className={`${inAccountsRow ? '' : 'sticky top-0 '}z-20 border-b border-r border-border px-0 py-0 text-center ${
        isAcct ? 'bg-info/10 border-l border-l-info/30' : 'bg-surface-raised'
      }`}
      style={{ height, width: '24px', minWidth: '24px', verticalAlign: 'bottom' }}
      title={subjectTitle(user)}
    >
      <div className="flex flex-col items-center justify-end h-full">
        {isIdentity && (
          <Button
            variant="quiet"
            size="glyph"
            onClick={(e) => { e.stopPropagation(); onToggleIdentity?.(user.id); }}
            title={isExpanded ? 'Collapse accounts' : 'Expand into linked accounts'}
            ariaLabel={isExpanded ? 'Collapse accounts' : 'Expand into linked accounts'}
          >
            {identityGlyph(isLoadingCol, isExpanded)}
          </Button>
        )}
        {accountCount !== null && (
          <span className="text-4xs leading-none text-text-muted shrink-0">
            {accountCount}
          </span>
        )}
        <div
          className={`text-3xs font-medium cursor-pointer hover:text-info ${
            isAcct ? 'text-info' : 'text-text'
          }`}
          style={{
            writingMode: 'vertical-lr',
            textOrientation: 'mixed',
            transform: 'rotate(180deg)',
            maxHeight: `${subjectLabelMaxHeight({ inAccountsRow, isIdentity, hasCount: accountCount !== null })}px`,
            overflow: 'hidden',
            whiteSpace: 'nowrap',
            margin: '0 auto',
          }}
          onClick={() => onOpenDetail?.(isIdentity ? 'identity' : 'user', user.id, user.displayName)}
        >
          {subjectLabel(user)}
        </div>
      </div>
    </th>
  );
}
