import { attributeLabel, friendlyLabel } from '@ui/utils/formatters';
import { renderAttributeValue } from '@ui/utils/renderAttribute';

// ─── EntityDetailLayout ────────────────────────────────────────────────
// Two-column layout shared by User/Identity/Resource detail pages.
// Left  — a single "Attributes" table (real + extended attributes merged).
// Right — graph + the expandable relationship list below it.
//
// Children are rendered in order below both columns for risk score, history,
// and any entity-specific sections.

export default function EntityDetailLayout({ left, right, children }) {
  return (
    <div>
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-2 min-w-0">{left}</div>
        <div className="lg:col-span-3 min-w-0">{right}</div>
      </div>
      {children && <div className="mt-6 space-y-6">{children}</div>}
    </div>
  );
}

// ─── AttributesTable ───────────────────────────────────────────────────
// Renders the unified attribute list (core columns + extendedAttributes)
// as a single label|value table. Caller supplies the already-merged
// entries so this component stays presentation-only.
//
// entries: [ [label, value, meta?] ]   meta.extended=true shows a faded
// "ext" tag so readers can still distinguish JSON-derived fields.
//
// A key with a server-resolved display name (an Entra directory-extension
// attribute, #872) renders that name VERBATIM — `sAMAccountName`, not the
// humaniser's "S A M Account Name" — with the exact stored key kept as the row's
// tooltip, so the original Entra name is still readable, not just still stored.

export function AttributesTable({ title = 'Attributes', entries }) {
  const visible = entries.filter(([, v]) => v != null && v !== '');
  return (
    <div className="bg-surface border border-border rounded-lg overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 bg-surface-raised border-b border-border">
        <h3 className="text-sm font-semibold text-text">{title}</h3>
        <span className="text-xs text-text-muted">{visible.length}</span>
      </div>
      {visible.length === 0 ? (
        <p className="text-sm text-text-muted italic p-4">No attributes</p>
      ) : (
        <div>
          {/* table-fixed + a hard column width on the label keeps a long
              extensionAttribute_<32-hex>_<key> label from blowing the
              label column past 1/3 and squeezing the value column down
              to ~10px (which made values wrap one character per line).
              No max-height: let the panel grow as long as the data needs.
              Page-level scrolling beats table-level scrolling for long
              attribute lists with extension keys. */}
          <table className="w-full text-sm table-fixed">
            <colgroup>
              <col className="w-[40%]" />
              <col className="w-[60%]" />
            </colgroup>
            <tbody>
              {visible.map(([key, val, meta]) => (
                <tr key={key} className="border-b border-border last:border-b-0 hover:bg-surface-raised">
                  <td className="py-1.5 pl-4 pr-3 text-text-muted align-top break-words">
                    <span className="inline-flex items-start gap-1.5">
                      <span className="break-all" title={attributeLabel(key) ? key : undefined}>{attributeLabel(key) || friendlyLabel(key)}</span>
                      {meta?.extended && (
                        <span className="inline-block px-1 py-0 rounded text-4xs font-mono text-text-muted bg-surface-raised border border-border shrink-0" title="From extendedAttributes">ext</span>
                      )}
                    </span>
                  </td>
                  <td className="py-1.5 pr-4 text-text font-medium align-top break-words">
                    {typeof val === 'object' && !Array.isArray(val) && !(val && val.props)
                      ? <span className="text-text-muted font-mono text-xs break-all">{JSON.stringify(val)}</span>
                      : renderAttributeValue(key, val)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

