// One labelled form row: the label above the control, optional help text under
// it. Moved here from components/contexts/ModalPrimitives.jsx (#1894) with its
// API unchanged, colours now from the slice-1 tokens (#1893).

/**
 * Props:
 *   label      the field's label
 *   help       optional hint under the control
 *   children   the control itself
 */
export default function Field({ label, help, children }) {
  return (
    <div>
      <label className="block text-xs font-medium text-text">{label}</label>
      {children}
      {help && <p className="text-xs text-text-muted mt-0.5">{help}</p>}
    </div>
  );
}
