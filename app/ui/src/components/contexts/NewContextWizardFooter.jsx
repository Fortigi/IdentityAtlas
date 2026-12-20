import Button from '@ui/components/ui/Button';
import { runLabel, runDisabled, nextLabel } from './NewContextWizard.helpers';

// Wizard footer: the "Missing: …" hint on the left, Back + the context-aware
// primary button on the right.
export default function WizardFooter({
  source, step, previewStep, pluginMissing, showBack, onBack,
  running, dryRunning, mode, refreshKey, manualValid, creating, canNext,
  onRun, onCreate, onNext, editing = false, previewCount = 0,
}) {
  return (
    <div className="mt-5 flex items-center justify-between gap-2">
      <FooterHint source={source} step={step} pluginMissing={pluginMissing} />
      <div className="flex items-center gap-2">
        {showBack && <Button variant="secondary" onClick={onBack}>Back</Button>}
        <WizardPrimaryButton
          source={source} step={step} previewStep={previewStep} editing={editing} previewCount={previewCount}
          running={running} dryRunning={dryRunning} mode={mode} refreshKey={refreshKey}
          manualValid={manualValid} creating={creating} canNext={canNext}
          onRun={onRun} onCreate={onCreate} onNext={onNext}
        />
      </div>
    </div>
  );
}

function FooterHint({ source, step, pluginMissing }) {
  const show = source === 'plugin' && step === 3 && pluginMissing.length > 0;
  return (
    <div className="text-2xs text-text-muted">
      {show ? `Missing: ${pluginMissing.join(', ')}` : ''}
    </div>
  );
}

function WizardPrimaryButton({
  source, step, previewStep, running, dryRunning, mode, refreshKey,
  manualValid, creating, canNext, onRun, onCreate, onNext, editing, previewCount,
}) {
  if (source === 'plugin' && step === previewStep) {
    return (
      <Button onClick={onRun} disabled={runDisabled(running, dryRunning, mode, refreshKey, editing, previewCount)}>
        {runLabel(running, mode, editing)}
      </Button>
    );
  }
  if (source === 'manual' && step === 2) {
    return (
      <Button onClick={onCreate} disabled={!manualValid || creating}>
        {creating ? 'Creating…' : 'Create'}
      </Button>
    );
  }
  return (
    <Button onClick={onNext} disabled={!canNext}>
      {nextLabel(step, source)}
    </Button>
  );
}
