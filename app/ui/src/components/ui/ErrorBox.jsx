// The inline error strip under a form or a panel: nothing at all when there is
// no message, the danger token when there is. Moved here from
// contexts/ModalPrimitives.jsx (#1894), which now re-exports it.

export default function ErrorBox({ message }) {
  if (!message) return null;
  return (
    <div className="mt-3 text-xs text-danger bg-danger/10 border border-danger/30 rounded px-2 py-1">
      {message}
    </div>
  );
}
