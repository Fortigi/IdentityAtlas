// A labelled form control: the label above it and the optional help text
// below, in the tokens. Moved here from contexts/ModalPrimitives.jsx (#1894),
// which now re-exports it.

export default function Field({ label, help, children }) {
  return (
    <div>
      <label className="block text-xs font-medium text-text">{label}</label>
      {children}
      {help && <p className="text-xs text-text-muted mt-0.5">{help}</p>}
    </div>
  );
}
