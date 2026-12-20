// The one error panel the report surfaces use — the list, the report tab and a
// failed download all report trouble the same way, with an optional escape
// hatch back out of the tab.
//
// A panel rather than `components/ui/ErrorBox`, which is one line of text: this
// one carries a heading and a way out. Its colours are the `danger` token
// (#1900), so a failure here and a failure anywhere else are the same red.

import Button from '@ui/components/ui/Button';

export default function ReportError({ title, message, onClose }) {
  return (
    <div className="rounded-lg border border-danger/30 bg-danger/10 p-6">
      <h3 className="font-semibold text-danger">{title}</h3>
      <p className="mt-1 text-sm text-danger">{message}</p>
      {onClose && (
        // Muted rather than the interactive blue: leaving the panel is the way
        // back out, not the action the reader came here for.
        <Button variant="quiet" size="sm" className="mt-3 px-0 underline" onClick={onClose}>
          Close
        </Button>
      )}
    </div>
  );
}
