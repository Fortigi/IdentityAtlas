// One report, in its own tab (#report:<name>).
//
// Opened from the Reports list, or straight from the URL — a report tab is a
// normal detail tab, so it can be bookmarked, reopened, and kept open next to
// the entities it points at.
//
// Report-agnostic like the rest of this folder: the heading, the columns, the
// rows and the download formats all come from the API response, and the body is
// drawn by whichever renderer the report's `form` resolves to.

import { createElement, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useHasPermission } from '@ui/auth/usePermissions';
import { useFetch } from '@ui/hooks/useFetch';
import { useCanBuildReports } from '@ui/hooks/useCanBuildReports';
import { formatDate } from '@ui/utils/formatters';
import EmptyState from '@ui/components/EmptyState';
import SchemaConfigForm from '@ui/components/SchemaConfigForm';
import Button from '@ui/components/ui/Button';
import Card from '@ui/components/ui/Card';
import Notice from '@ui/components/ui/Notice';
import ReportDownloads from './ReportDownloads';
import ReportError from './ReportError';
import ReportNotices from './ReportNotices';
import ReportViewWizard from './ReportViewWizard';
import { resolveFormRenderer } from './formRenderers';
import { downloadReport } from './reportExport';
import { paramsQueryString, withSchemaDefaults } from './reportParams';

export default function ReportViewPage({ reportName, onClose, onOpenDetail, onCacheData }) {
  const { authFetch } = useAuth();
  // The same test the Reports list applies: a reader who opens a custom report
  // runs and downloads it, and is not offered an editor they cannot save from.
  const canBuild = useCanBuildReports();
  // Saving a view needs the same permission as building a report, but no
  // experimental flag: a view only stores the parameters of a standard report.
  const canSaveViews = useHasPermission('data.write.reports');
  const [wizardOpen, setWizardOpen] = useState(false);
  const [downloading, setDownloading] = useState(null);
  const [downloadError, setDownloadError] = useState(null);
  // What the user set, not what the report ran with: an untouched parameter
  // stays out of the query string so the server's declared default applies.
  const [params, setParams] = useState({});
  // The reader asked to wait for every row instead of the first ones. Kept for
  // Refresh and parameter changes; the download always holds every row anyway.
  const [allRows, setAllRows] = useState(false);

  const query = paramsQueryString(allRows ? { ...params, allRows: true } : params);
  const { data: report, loading, error, reload } = useFetch(
    `/api/reports/${encodeURIComponent(reportName)}/rows${query}`, { authFetch },
  );

  // The form shows the effective values — schema defaults until overridden —
  // so a threshold is visible and editable before it has been touched.
  const schema = report?.parametersSchema;
  const formValues = useMemo(() => withSchemaDefaults(schema, params), [schema, params]);

  // A tab opened straight from a URL is labelled with the report's slug; relabel
  // it as soon as the report says what it is called.
  const displayName = report?.displayName;
  useEffect(() => {
    if (displayName) onCacheData?.(reportName, 'report', { displayName });
  }, [displayName, reportName, onCacheData]);

  // A new view opens in its own tab; an edited one stays here and re-runs with
  // what was saved, so the form shows the view's values rather than leftovers.
  function viewSaved(saved, { created }) {
    setWizardOpen(false);
    if (created) {
      onOpenDetail?.('report', saved.report, saved.name);
      return;
    }
    setParams({});
    onCacheData?.(reportName, 'report', { displayName: saved.name });
    reload();
  }

  async function download(format) {
    setDownloading(format);
    setDownloadError(null);
    try {
      await downloadReport({ authFetch, name: reportName, format, params });
    } catch (err) {
      setDownloadError(err.message);
    } finally {
      setDownloading(null);
    }
  }

  if (error) {
    return <ReportError title="Error running report" message={error.message} onClose={onClose} />;
  }
  if (!report) {
    return <div className="flex h-64 items-center justify-center text-text-muted">Running report…</div>;
  }

  // Resolved from the report's declared form, then built with createElement —
  // the same shape as the app's page-route dispatch, and the reason this page
  // needs no per-report code.
  const renderer = resolveFormRenderer(report.form);
  const hasParameters = Object.keys(schema?.properties || {}).length > 0;

  return (
    <section aria-label={report.displayName}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <ReportHeading report={report} loading={loading} onLoadAll={() => setAllRows(true)} />

        <div className="flex flex-wrap items-center gap-2">
          {report.editable && canBuild && onOpenDetail && (
            <Button variant="subtle" size="toolbar"
              onClick={() => onOpenDetail('report-builder', report.editable.builderId, report.displayName)}>
              Edit
            </Button>
          )}
          {hasParameters && canSaveViews && !wizardOpen && (
            <Button variant="subtle" size="toolbar" onClick={() => setWizardOpen(true)}>
              {report.view ? 'Edit view' : 'Save as view'}
            </Button>
          )}
          <ReportDownloads formats={report.exportFormats || []} downloading={downloading} onDownload={download} />
          <Button variant="subtle" size="toolbar" onClick={reload} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </Button>
        </div>
      </div>

      {wizardOpen ? (
        <ReportViewWizard report={report} initialParams={formValues} onSaved={viewSaved}
          onCancel={() => setWizardOpen(false)} />
      ) : (
        <ReportParameters show={hasParameters} schema={schema} values={formValues} onChange={setParams}
          idPrefix={`report-${reportName}`} />
      )}

      <ReportNotices notices={report.notices} />

      {downloadError && (
        <div className="mb-3">
          <ReportError title="Download failed" message={downloadError} />
        </div>
      )}

      {renderer ? (
        createElement(renderer, { report, onOpenDetail })
      ) : (
        <EmptyState
          title="Unsupported report form"
          hint={`This version of the UI has no renderer for the "${report.form}" form. Update Identity Atlas to view it.`}
        />
      )}
    </section>
  );
}

// What the report is, what it is a view of, and how much it returned.
function ReportHeading({ report, loading, onLoadAll }) {
  return (
    <div>
      <h2 className="text-lg font-semibold text-text">{report.displayName}</h2>
      {report.view && (
        <p className="mt-0.5 text-xs text-text-muted">A saved view of {report.view.reportDisplayName}</p>
      )}
      {report.description && (
        <p className="mt-1 max-w-3xl text-sm text-text-muted">{report.description}</p>
      )}
      <p className="mt-1 text-sm text-text-muted">
        {report.truncated ? 'First ' : ''}{report.total} {report.total === 1 ? 'row' : 'rows'}
        {report.generatedAt && <> · generated {formatDate(report.generatedAt)}</>}
      </p>
      {report.truncated && <TruncatedNotice report={report} loading={loading} onLoadAll={onLoadAll} />}
    </div>
  );
}

// A capped run either can be run again without its cap — then the reader may
// choose to wait for it — or it hit the ceiling, and only narrowing helps.
function TruncatedNotice({ report, loading, onLoadAll }) {
  if (!report.canLoadAllRows) {
    return (
      <Notice variant="warning" size="md" role="status" className="mt-2 max-w-3xl">
        This report stopped at {report.total} rows, so there are more than shown here — and more than
        the download contains. Narrow it with another condition to see all of them.
      </Notice>
    );
  }
  return (
    <Notice variant="warning" size="md" role="status"
      className="mt-2 flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-2">
      <span>
        Showing the first {report.total} rows — there are more. The download includes all of them.
        Loading every row here can take a minute on a large tenant.
      </span>
      {/* Heavy rather than destructive: re-running without the cap can take a
          minute on a large tenant. The outlined `warning` recipe, which is the
          one amber button that also reads in dark mode. */}
      <Button variant="warning" size="action" onClick={onLoadAll} disabled={loading}>
        {loading ? 'Loading all rows…' : 'Load all rows'}
      </Button>
    </Notice>
  );
}

// Parameters apply on change: the fetch URL carries them, so editing a
// threshold re-runs the report the same way Refresh does.
function ReportParameters({ show, schema, values, onChange, idPrefix }) {
  if (!show) return null;
  return (
    <Card className="mb-3">
      <SchemaConfigForm schema={schema} params={values} onChange={onChange} idPrefix={idPrefix} />
    </Card>
  );
}
