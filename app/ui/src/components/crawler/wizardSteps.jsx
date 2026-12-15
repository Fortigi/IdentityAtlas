// Whole wizard steps that crawlers with a username/password bind and a
// schedule share, so each ConfigWizard only writes what is its own.
import WizardShell from '@ui/components/WizardShell';
import CredentialFields from './CredentialFields';
import { ScheduleList, WizardNav } from './wizardFields';

const SAVE_CLS = 'px-4 py-2 bg-green-600 text-white rounded text-sm hover:bg-green-700 disabled:opacity-50';

/** The step-number list WizardShell takes, from the step labels in order. */
function wizardSteps(labels) {
  return labels.map((label, i) => ({ n: i + 1, label }));
}

/** Credentials: a short explanation, the credential fields, Back / Next. */
export function CredentialsStep({ intro, authMethod, values, onChange, isEdit, placeholders, onBack, onNext, nextDisabled }) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-500 dark:text-gray-400">
        {intro}
        {isEdit && <span className="ml-2 text-xs">(leave the password blank to keep the stored value)</span>}
      </p>
      <CredentialFields authMethod={authMethod} values={values} onChange={onChange} isEdit={isEdit} placeholders={placeholders} />
      <WizardNav onBack={onBack} onNext={onNext} nextDisabled={nextDisabled} />
    </div>
  );
}

/** The last step: when to run, then save. defaultSchedule is what + Add Schedule adds (see ScheduleList). */
export function ScheduleSaveStep({ intro, schedules, onChange, defaultSchedule, onBack, onSave, saving, isEdit }) {
  let label = 'Add Crawler';
  if (saving) label = 'Saving…';
  else if (isEdit) label = 'Save Changes';
  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-500 dark:text-gray-400">{intro}</p>
      <ScheduleList schedules={schedules} onChange={onChange} defaultSchedule={defaultSchedule} />
      <WizardNav onBack={onBack} onNext={onSave} nextDisabled={saving} nextLabel={label} nextCls={SAVE_CLS} />
    </div>
  );
}

/**
 * A four-step crawler wizard: the crawler's own connection step, a bind
 * account, the crawler's own step 3 (children), then schedule and save.
 * `credentials` and `schedule` are the CredentialsStep / ScheduleSaveStep
 * props apart from the navigation, which this wires.
 */
export function BindCrawlerWizard({
  title, stepLabels, step, setStep, isEdit, error, onCancel, connection, credentials, schedule, children,
}) {
  return (
    <WizardShell
      title={title} onCancel={onCancel} steps={wizardSteps(stepLabels)}
      currentStep={step} onStepClick={setStep} allowAllSteps={isEdit} error={error}
    >
      {step === 1 && connection}
      {step === 2 && <CredentialsStep {...credentials} isEdit={isEdit} onBack={() => setStep(1)} onNext={() => setStep(3)} />}
      {step === 3 && children}
      {step === 4 && <ScheduleSaveStep {...schedule} isEdit={isEdit} onBack={() => setStep(3)} />}
    </WizardShell>
  );
}
