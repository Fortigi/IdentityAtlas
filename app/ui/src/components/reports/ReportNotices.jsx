// Notices: what a report's rows were computed from, and when to stop trusting
// them.
//
// Rendered above the table for any report that returns them, keyed on the
// notice's `severity` and never on the report — a template says what needs
// saying and this draws it. A "0 rows" table and a "0 rows, because nothing was
// measured" table look identical without this.

import Notice from '@ui/components/ui/Notice';

// A notice's severity is a closed set of two, and each maps onto the status
// token that says the same thing (#1900). Kept as an explicit map rather than
// handing the severity straight to `Notice`: a severity the API has not agreed
// to send must read as a note, not pick up whichever colour happens to share
// its name.
const SEVERITY_VARIANTS = {
  warning: 'warning',
  info: 'info',
};

export default function ReportNotices({ notices }) {
  if (!notices?.length) return null;
  return (
    <div className="mb-3 space-y-2" role="status">
      {notices.map((notice, i) => (
        <Notice
          key={`${notice.severity}-${i}`}
          variant={SEVERITY_VARIANTS[notice.severity] || SEVERITY_VARIANTS.info}
          size="md"
        >
          {notice.text}
        </Notice>
      ))}
    </div>
  );
}
