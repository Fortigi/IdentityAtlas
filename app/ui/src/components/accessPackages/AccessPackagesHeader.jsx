import Button from '@ui/components/ui/Button';

// Page header: title, total count, and the Excel export button (permission-gated).
export default function AccessPackagesHeader({ total, canExport, exportStatus, onExport }) {
  return (
    <div className="flex items-center gap-4 mb-4">
      <h2 className="text-lg font-semibold text-text">Business Roles</h2>
      <span className="text-sm text-text-muted">{total.toLocaleString()} total</span>
      {canExport && (
        <Button
          className="ml-auto"
          disabled={!!exportStatus}
          onClick={onExport}
          title="Export business roles to Excel (.xlsx)"
        >
          {exportStatus ? exportStatus : 'Export Excel'}
        </Button>
      )}
    </div>
  );
}
