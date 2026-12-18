import Stepper from '@ui/components/Stepper';
import Button from '@ui/components/ui/Button';

/**
 * Shared outer wrapper for all crawler ConfigWizard components.
 * Renders the card, title bar + Cancel button, optional Stepper, and error message.
 * Step content goes in children.
 *
 * Props:
 *   title          — heading text
 *   onCancel       — Cancel button handler
 *   cancelDisabled — optional: disables the Cancel button (demo's loading state)
 *   steps          — optional: array passed to Stepper; omit to hide the Stepper row
 *   currentStep    — current step number for the Stepper
 *   onStepClick    — optional: step-click handler for the Stepper
 *   allowAllSteps  — optional: allow clicking any step (used when isEdit=true)
 *   error          — optional: error string; renders a red alert when set
 *   children       — step content
 */
export default function WizardShell({
  title,
  onCancel,
  cancelDisabled,
  steps,
  currentStep,
  onStepClick,
  allowAllSteps,
  error,
  children,
}) {
  return (
    <div className="mb-6 p-5 bg-surface border border-border rounded-lg">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold text-text">{title}</h3>
        <Button variant="link" size="lg" onClick={onCancel} disabled={cancelDisabled}>
          Cancel
        </Button>
      </div>

      {steps && (
        <div className="mb-5">
          <Stepper steps={steps} current={currentStep} onStepClick={onStepClick} allowAll={!!allowAllSteps} />
        </div>
      )}

      {error && (
        <div className="mb-4 p-3 bg-danger/10 border border-danger/30 text-danger rounded text-sm">
          {error}
        </div>
      )}

      {children}
    </div>
  );
}
