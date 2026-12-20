// Prev/Next pager over a client-held list. Renders nothing on a single page.
//
// Shared: the Business Roles list and the Reports table both hold their whole
// result set in memory and page it locally, and a second copy of this would be
// the third file in the repo drawing the same three controls. Since #1899 the
// entity list pages use it as well, instead of repeating the pager inline.
import Button from './ui/Button';

export default function Pagination({ page, setPage, totalPages, total, pageSize }) {
  if (totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-between mt-3 text-sm text-text-muted">
      <span>
        Showing {page * pageSize + 1}&ndash;{Math.min((page + 1) * pageSize, total)} of {total.toLocaleString()}
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          size="action"
          disabled={page === 0}
          onClick={() => setPage(p => Math.max(0, p - 1))}
        >
          Prev
        </Button>
        <span>Page {page + 1} of {totalPages}</span>
        <Button
          variant="secondary"
          size="action"
          disabled={page >= totalPages - 1}
          onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
