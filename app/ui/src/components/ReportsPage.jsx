// Reports page — the catalogue of reports this deployment offers.
//
// The page lists reports and nothing else: opening one runs it in its own tab
// (#report:<name>), so several reports can stay open at once next to the entity
// tabs they point at, and a report's URL can be bookmarked or shared.
//
// Fully report-agnostic: the list comes from GET /api/reports and each entry is
// drawn from that metadata. Adding a report to the deployment adds it to this
// page with no UI change at all.
//
// Saved views — a standard report with its settings saved under a name — get a
// section of their own between the two; they are edited from their own tab.
//
// Custom reports (experimental) are listed apart from the standard ones, with who
// built them and who changed them last — they are shared across the deployment, so
// "whose is this?" is the first question about one. "New report" and "Edit" open
// the report builder in its own tab (#report-builder:<id>).

import { useAuth } from '@ui/auth/AuthGate';
import { useHasPermission } from '@ui/auth/usePermissions';
import { useFetch } from '@ui/hooks/useFetch';
import { useDialog } from '@ui/components/dialogContext';
import { useCanBuildReports } from '@ui/hooks/useCanBuildReports';
import EmptyState from '@ui/components/EmptyState';
import Button from '@ui/components/ui/Button';
import { formatDateOnly } from '@ui/utils/formatters';
import ReportError from './reports/ReportError';

// The three sections read alike, so their heading and their one-line hint are
// each declared once as a component rather than as a class string every section
// repeats (#1900).
const SectionTitle = ({ id, children }) => (
  <h3 id={id} className="text-base font-semibold text-text">{children}</h3>
);
const SectionHint = ({ className = '', children }) => (
  <p className={`mt-0.5 text-sm text-text-muted${className ? ` ${className}` : ''}`}>{children}</p>
);

export default function ReportsPage({ onOpenDetail }) {
  const { authFetch } = useAuth();
  const dialog = useDialog();
  const canBuild = useCanBuildReports();
  const canSaveViews = useHasPermission('data.write.reports');

  const { data: reports, loading, error, reload } = useFetch('/api/reports', {
    authFetch,
    initialData: [],
    transform: (d) => d.data || [],
  });

  const newReport = () => onOpenDetail?.('report-builder', `new-${Date.now()}`, 'New report');

  // A custom report and a saved view are deleted the same way, at their own address.
  const deleteReport = async (report) => {
    const what = report.view ? 'view' : 'report';
    if (!(await dialog.confirm({ message: `Delete the ${what} "${report.displayName}"? This cannot be undone.`, confirmLabel: 'Delete', danger: true }))) return;
    const url = report.view
      ? `/api/report-views/${encodeURIComponent(report.view.id)}`
      : `/api/nl-reports/saved/${encodeURIComponent(report.editable.builderId)}`;
    const res = await authFetch(url, { method: 'DELETE' });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      dialog.alert(body.error || `Failed to delete the ${what}`);
      return;
    }
    reload();
  };

  if (loading) {
    return <div className="flex h-64 items-center justify-center text-text-muted">Loading reports…</div>;
  }
  if (error) return <ReportError title="Error loading reports" message={error.message} />;

  const standard = reports.filter(r => r.source !== 'custom' && r.source !== 'view');
  const views = reports.filter(r => r.source === 'view');
  const custom = reports.filter(r => r.source === 'custom');
  // The custom section is there for whoever can add to it, or whenever there is
  // something in it. A reader on an install without the feature sees no trace of it.
  const showCustom = canBuild || custom.length > 0;

  return (
    <div>
      <h2 className="text-lg font-semibold text-text">Reports</h2>
      <p className="mb-6 mt-1 text-sm text-text-muted">
        Open a report to run it against the latest data in its own tab, where it can be refreshed
        and downloaded.
      </p>

      {standard.length === 0 && views.length === 0 && !showCustom ? (
        <EmptyState title="No reports available" hint="This deployment has no report templates registered." />
      ) : (
        <div className="space-y-8">
          {standard.length > 0 && (
            <section aria-labelledby="reports-standard">
              <SectionTitle id="reports-standard">Standard reports</SectionTitle>
              <SectionHint className="mb-3">Included with Identity Atlas.</SectionHint>
              <ul className="space-y-2">
                {standard.map(report => (
                  <li key={report.name} className="flex items-stretch gap-2">
                    <ReportListItem report={report} onOpenDetail={onOpenDetail} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {views.length > 0 && (
            <section aria-labelledby="reports-views">
              <SectionTitle id="reports-views">Saved views</SectionTitle>
              <SectionHint className="mb-3">
                Standard reports with their settings saved under a name, shared with everyone who can read data.
                Open one and choose “Edit view” to change it.
              </SectionHint>
              <ul className="space-y-2">
                {views.map(report => (
                  <li key={report.name} className="flex items-stretch gap-2">
                    <ReportListItem report={report} onOpenDetail={onOpenDetail} />
                    {canSaveViews && (
                      <div className="flex flex-col justify-center">
                        <Button variant="danger" size="toolbar" ariaLabel={`Delete ${report.displayName}`} onClick={() => deleteReport(report)}>
                          Delete
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {showCustom && (
            <section aria-labelledby="reports-custom">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <SectionTitle id="reports-custom">Custom reports</SectionTitle>
                  <SectionHint>Built by people in this deployment, and shared with everyone who can read data.</SectionHint>
                </div>
                {canBuild && (
                  <Button size="toolbar" onClick={newReport}>New report</Button>
                )}
              </div>
              {custom.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border p-4 text-sm text-text-muted">
                  No custom reports yet. Build one when the standard reports do not answer your question.
                </p>
              ) : (
                <ul className="space-y-2">
                  {custom.map(report => (
                    <li key={report.name} className="flex items-stretch gap-2">
                      <ReportListItem report={report} onOpenDetail={onOpenDetail} />
                      {report.editable && canBuild && (
                        <div className="flex flex-col justify-center gap-1.5">
                          <Button variant="subtle" size="toolbar" ariaLabel={`Edit ${report.displayName}`}
                            onClick={() => onOpenDetail?.('report-builder', report.editable.builderId, report.displayName)}>
                            Edit
                          </Button>
                          <Button variant="danger" size="toolbar" ariaLabel={`Delete ${report.displayName}`}
                            onClick={() => deleteReport(report)}>
                            Delete
                          </Button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * "By ann · last edited by bob on 16 Sep 2026". Names only what is known, and does
 * not repeat the author when they were also the last to edit.
 */
function authorLine(author) {
  if (!author) return null;
  const { createdBy, updatedBy, updatedAt } = author;
  const parts = [];
  if (createdBy) parts.push(`By ${createdBy}`);
  const date = updatedAt ? formatDateOnly(updatedAt) : '';
  const editor = updatedBy && updatedBy !== createdBy ? ` by ${updatedBy}` : '';
  if (editor || date) parts.push(`last edited${editor}${date ? ` on ${date}` : ''}`);
  if (parts.length === 0) return null;
  const line = parts.join(' · ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

// A real link, not a button: the report tab is a route, so the browser's own
// "open in a new window/tab" gestures (middle-click, ctrl/cmd-click) work on it.
// A plain left-click is intercepted only to label the tab with the report's
// display name instead of its slug.
function ReportListItem({ report, onOpenDetail }) {
  const open = (e) => {
    if (!onOpenDetail) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onOpenDetail('report', report.name, report.displayName);
  };
  const byline = authorLine(report.author);

  return (
    <a
      href={`#report:${encodeURIComponent(report.name)}`}
      onClick={open}
      className="flex flex-1 items-start justify-between gap-4 rounded-lg border border-border bg-surface p-4 hover:border-info/60 hover:bg-info/10"
    >
      <div>
        <h4 className="text-base font-semibold text-info">{report.displayName}</h4>
        {report.view && (
          <p className="mt-0.5 text-xs text-text-muted">View of {report.view.reportDisplayName}</p>
        )}
        {report.description && (
          <p className="mt-1 max-w-3xl text-sm text-text-muted">{report.description}</p>
        )}
        {byline && <p className="mt-1 text-xs text-text-muted">{byline}</p>}
      </div>
      <span className="whitespace-nowrap text-sm text-text-muted" aria-hidden="true">Open →</span>
    </a>
  );
}
