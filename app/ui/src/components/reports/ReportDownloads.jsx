// A report's download buttons: one main format, the rest in a small menu.
//
// The formats are whatever the API advertised — the UI never assumes which a
// deployment serves. The workbook is the main one when it is offered: it is the
// only format that carries the report's summary sheet, pivot tables and charts.
// CSV and JSON stay available for scripts and imports, one click further away.

import { usePopover } from '@ui/components/matrix/usePopover';
import Button from '@ui/components/ui/Button';
import { buttonClass } from '@ui/components/ui/buttonStyles';
import { primaryFormat } from './reportExport';

const label = format => `Download ${format.toUpperCase()}`;

export default function ReportDownloads({ formats, downloading, onDownload }) {
  const { open, toggle, close, triggerRef, panelRef } = usePopover();
  if (!formats.length) return null;

  const primary = primaryFormat(formats);
  const others = formats.filter(f => f !== primary);
  const busy = downloading !== null;
  const otherBusy = busy && downloading !== primary;

  return (
    <div className="relative inline-flex">
      {/* Two halves of one control: the size's own corner is squared off on the
          side they meet, so the pair still reads as a single button. */}
      <Button
        size="toolbar"
        onClick={() => onDownload(primary)}
        disabled={busy}
        className={others.length ? 'rounded-r-none' : ''}
      >
        {downloading === primary ? 'Preparing…' : label(primary)}
      </Button>
      {others.length > 0 && (
        <>
          {/* The seam between them, drawn by the container rather than as a
              border on one half — a colour is not something a shared Button
              takes through `className`. */}
          <span aria-hidden="true" className="w-px self-stretch bg-primary-hover" />
          <button
            ref={triggerRef}
            type="button"
            onClick={toggle}
            disabled={busy}
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label={otherBusy ? 'Preparing…' : 'Other download formats'}
            className={buttonClass('primary', 'toolbar', 'rounded-l-none px-2')}
          >
            {otherBusy ? 'Preparing…' : <span aria-hidden="true">▾</span>}
          </button>
        </>
      )}
      {open && (
        <div ref={panelRef} role="menu" aria-label="Other download formats"
          className="absolute right-0 top-full z-50 mt-1 min-w-[10rem] rounded border border-border bg-surface py-1 shadow-lg">
          {/* A full-width row of a menu, not a button in a bar: no box and no
              corner of its own, the same recipe the matrix's Export menu draws
              (MatrixToolbar). A native button because the row carries `role`
              and the popover's `data-autofocus`. */}
          {others.map((format, i) => (
            <button
              key={format}
              type="button"
              role="menuitem"
              data-autofocus={i === 0 ? true : undefined}
              onClick={() => { close(); onDownload(format); }}
              className="block w-full px-3 py-1.5 text-left text-sm text-text hover:bg-surface-raised focus:bg-surface-raised focus:outline-none"
            >
              {label(format)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
