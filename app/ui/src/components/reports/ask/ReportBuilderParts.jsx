// PROTOTYPE — the sections of the report builder tab (ReportBuilderPage).
//
// Presentational only: the page owns the draft, the preview run and save/delete.

import ListReportRenderer from '@ui/components/reports/ListReportRenderer';
import Badge from '@ui/components/ui/Badge';
import Button from '@ui/components/ui/Button';
import Card from '@ui/components/ui/Card';
import { inputClass } from '@ui/components/ui/inputStyles';
import SpecEditor from './SpecEditor';
import ConfirmChoices from './ConfirmChoices';

// A heading inside a panel, where `Card`'s own `title` cannot reach: the two
// columns of the definition panel each carry one. Same recipe as Card's, so a
// panel heading reads the same wherever it is drawn (#1900).
function PanelHeading({ children }) {
  return <h3 className="mb-2 text-sm font-semibold text-text">{children}</h3>;
}

function Interpretation({ explanation }) {
  if (!explanation) return null;
  return (
    <div className="text-sm text-text">
      <p className="font-medium">{explanation.title}</p>
      <ul className="mt-1 space-y-0.5">
        {explanation.lines.map((l, i) => (
          <li key={i} style={{ paddingLeft: `${(l.depth + 1) * 1.25}rem` }}>• {l.text}</li>
        ))}
      </ul>
    </div>
  );
}

export function BuilderHeader({ isNew, name, message, saving, onOpenReport, onDelete, onSave }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <h2 id="builder-heading" className="text-lg font-semibold text-text">
        {isNew ? 'New report' : 'Edit report'}
        <Badge variant="warning" className="ml-2 align-middle">prototype</Badge>
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        {message && (
          <span role="status" className={message.kind === 'ok' ? 'text-sm text-success' : 'text-sm text-danger'}>{message.text}</span>
        )}
        {!isNew && (
          <Button variant="subtle" size="toolbar" onClick={onOpenReport}>Open report</Button>
        )}
        {!isNew && <Button variant="danger" size="toolbar" onClick={onDelete}>Delete</Button>}
        <Button size="toolbar" disabled={saving || !name.trim()} onClick={onSave}>{saving ? 'Saving…' : 'Save'}</Button>
      </div>
    </div>
  );
}

export function ReportDetailsForm({ name, description, onNameChange, onDescriptionChange }) {
  return (
    <Card className="grid gap-3 md:grid-cols-2">
      <div>
        <label htmlFor="report-name" className="mb-1 block text-sm font-medium text-text">Name</label>
        <input id="report-name" className={inputClass('lg', 'w-full')} value={name} onChange={e => onNameChange(e.target.value)} placeholder="e.g. Guests without an active manager" />
      </div>
      <div>
        <label htmlFor="report-description" className="mb-1 block text-sm font-medium text-text">Description</label>
        <input id="report-description" className={inputClass('lg', 'w-full')} value={description} onChange={e => onDescriptionChange(e.target.value)} placeholder="Optional — shown in the Reports list" />
      </div>
    </Card>
  );
}

function previewLabel(running, result, dirty) {
  if (running) return 'Running…';
  return result && !dirty ? 'Refresh preview' : 'Preview';
}

export function DefinitionPanel({ spec, catalog, dirty, result, running, onEdit, onRun }) {
  return (
    <Card className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div>
        <PanelHeading>Report definition</PanelHeading>
        <SpecEditor spec={spec} catalog={catalog} onChange={onEdit} />
        <div className="mt-3 flex items-center gap-2">
          <Button size="toolbar" disabled={running} onClick={onRun}>
            {previewLabel(running, result, dirty)}
          </Button>
          {dirty && result && <span className="text-xs text-text-muted">edited — preview is out of date</span>}
        </div>
      </div>
      <div className="space-y-3">
        <PanelHeading>What will run</PanelHeading>
        {result ? <Interpretation explanation={result.explanation} /> : <p className="text-sm text-text-muted">Preview the report to see how it reads.</p>}
        {result && (
          <details className="text-sm">
            <summary className="cursor-pointer text-text">SQL ({result.elapsedMs} ms)</summary>
            {/* `canvas` is the page BEHIND a panel — one step back from the card
                this sits on, in both themes, which is what makes the SQL read as
                a quoted block rather than as another panel. */}
            <pre className="mt-2 max-h-72 overflow-auto rounded bg-canvas p-2 text-xs text-text">{result.sql}{`\n\n-- params: ${JSON.stringify(result.params)}`}</pre>
          </details>
        )}
      </div>
    </Card>
  );
}

export function PreviewResults({ name, confirm, running, runError, result, onChoose, onOpenDetail }) {
  return (
    <>
      {confirm && (
        <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-text">
          <ConfirmChoices confirm={confirm.confirm} busy={running} onChoose={onChoose} />
        </div>
      )}
      {runError && <p className="text-sm text-danger" role="alert">{runError}</p>}
      {result && (
        <div className="space-y-2">
          <p className="text-sm text-text">
            Preview: {result.total} row{result.total === 1 ? '' : 's'}{result.truncated ? ' (first rows only)' : ''}
          </p>
          <ListReportRenderer report={{ displayName: name || 'This report', columns: result.columns, rows: result.rows }} onOpenDetail={onOpenDetail} />
        </div>
      )}
    </>
  );
}
