// Reusable empty / onboarding state. Standardises the "nothing here yet" panels
// that were previously hand-rolled (and inconsistent) across list pages, and
// lets each one offer a real next step instead of dead-ending the user.

import Button from '@ui/components/ui/Button';

export default function EmptyState({ title, hint, actionLabel, onAction, icon }) {
  return (
    <div className="border border-dashed border-border rounded-lg p-10 text-center bg-surface">
      {icon && <div className="mb-2 text-3xl" aria-hidden="true">{icon}</div>}
      <h3 className="text-base font-semibold text-text mb-1">{title}</h3>
      {hint && <p className="mx-auto mb-4 max-w-xl text-sm text-text-muted">{hint}</p>}
      {actionLabel && onAction && (
        <Button size="lg" onClick={onAction}>{actionLabel}</Button>
      )}
    </div>
  );
}
