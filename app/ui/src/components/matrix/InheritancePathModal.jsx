// Modal explaining how an inherited (Indirect) access arose — the scope-hierarchy
// grant and the chain down to the subject. Rendered by MatrixView when the user
// clicks an I badge; extracted so the orchestrator stays focused on the grid.
// Renders nothing until there is a `pathExplain` payload to show.
//
// It used to hand-roll its own overlay, panel and close button. Since #1898 it
// is the shared `Modal`, which brings the dialog semantics that overlay never
// had — role="dialog", a focus trap, Escape — for free.

import Modal from '@ui/components/ui/Modal';
import Notice from '@ui/components/ui/Notice';

export default function InheritancePathModal({ pathExplain, onClose }) {
  if (!pathExplain) return null;
  return (
    <Modal title="How this inherited access arose" onClose={onClose} width={512}>
      <p className="text-sm text-text-muted mb-3">
        <strong>{pathExplain.memberName}</strong> reaches <strong>{pathExplain.resourceName}</strong> through a
        grant higher in the scope hierarchy:
      </p>
      {pathExplain.loading && <p className="text-sm text-text-muted">Computing path…</p>}
      {pathExplain.error && <p className="text-sm text-danger">{pathExplain.error}</p>}
      {pathExplain.sources?.length > 0 && (
        <Notice variant="warning" size="md" className="mb-3">
          <span className="font-medium">Granted: </span>
          {pathExplain.sources.map((s, i) => (
            <span key={i}>{i > 0 ? ', ' : ''}{s.role} on {s.label}:<strong> {s.name}</strong></span>
          ))}
        </Notice>
      )}
      {pathExplain.chain?.length > 0 && (
        <ol className="space-y-1">
          {pathExplain.chain.map((c, i) => (
            <li key={c.id} className="flex items-center gap-2 text-sm" style={{ paddingLeft: `${i * 18}px` }}>
              <span className="text-text-muted">{i === 0 ? '•' : '└'}</span>
              <span className="px-1.5 py-0.5 rounded text-2xs font-medium bg-surface-raised text-text-muted">{c.label}</span>
              <span className={c.isSource ? 'font-semibold text-text' : 'text-text'}>{c.name}</span>
              {c.isSource && <span className="text-3xs text-warning">← granted here</span>}
            </li>
          ))}
        </ol>
      )}
      {!pathExplain.loading && !pathExplain.error && !(pathExplain.sources?.length) && (
        <p className="text-sm text-text-muted">No scope-inheritance path found — this may be a directly-declared indirect grant.</p>
      )}
    </Modal>
  );
}
