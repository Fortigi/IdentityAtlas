import { useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import WizardShell from '@ui/components/WizardShell';
import Button from '@ui/components/ui/Button';
import { inputClass } from '@ui/components/ui/inputStyles';
import BusinessRoleLifecycle from '@ui/components/businessRoles/BusinessRoleLifecycle';
import BusinessRoleResources from '@ui/components/businessRoles/BusinessRoleResources';
import StepVerdict from './StepVerdict';
import HoldersPanel from './HoldersPanel';
import { CurrentOwners, ProposedOwners } from './OwnershipStep';
import ReviewRecord from './ReviewRecord';
import ImprovementsStep from './ImprovementsStep';
import { STEP_INFO, SIGN_STEP, buildBody, emptyAnswers, outcomeText, stepLabel, stepProblem } from './reviewSteps';
import { IMPROVEMENTS, judgedImprovements } from './improvementSteps';

// ─── The composition review wizard ───────────────────────────────────────
// Opens when someone says "I want to review this role". One screen per step the
// review asks (`steps`, from the API: today all of them, later whatever a
// campaign asks), each ending in a verdict, and a last screen to sign. Nothing
// is saved until the reviewer signs: then the whole review goes in one request.
// A review with findings is still a review; signing is not agreeing.
//
// The improvements step is the one without three choices: the reviewer decides
// on each suggestion role mining makes, asked for as the wizard opens.

const MUTED = 'text-sm text-text-muted';

function StepBody({ step, roleId, data, current, onOpenDetail }) {
  if (step === 'ownership') return <CurrentOwners snapshot={current} />;
  if (step === 'lifecycle') {
    return (
      <>
        <BusinessRoleLifecycle roleId={roleId} data={data} onOpenDetail={onOpenDetail} />
        <HoldersPanel roleId={roleId} />
      </>
    );
  }
  if (step === 'contents') return <BusinessRoleResources roleId={roleId} onOpenDetail={onOpenDetail} />;
  return null;
}

function SignStep({ steps, answers, current, found, notes, onNotes }) {
  const judged = steps.map(step => (step === IMPROVEMENTS ? judgedImprovements(answers[step], found) : { step, ...answers[step] }));
  return (
    <div className="space-y-4">
      <section aria-label="Your review" className="rounded-lg border border-border bg-surface p-4">
        <h4 className="mb-2 text-sm font-semibold text-text">Your review: {outcomeText(judged)}</h4>
        <ReviewRecord steps={judged} snapshot={current} />
      </section>
      <label className="block">
        <span className="mb-1 block text-sm font-medium text-text">Anything else?</span>
        <textarea value={notes} onChange={e => onNotes(e.target.value)} rows={4} maxLength={10000}
          placeholder="General comments or suggestions to improve this role (optional)"
          className={inputClass('md', 'w-full')} />
      </label>
      <p className={MUTED}>
        By signing you confirm that you reviewed this role as it is shown today. A review with findings is a finished review too:
        signing does not mean you agree with everything.
      </p>
    </div>
  );
}

export default function ReviewWizard({ roleId, data, steps, verdicts, current, onSave, onCancel, onOpenDetail }) {
  const screens = [...steps, SIGN_STEP];
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState(() => emptyAnswers(steps, current));
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const { authFetch } = useAuth();
  const mining = useFetch(`/api/access-package/${encodeURIComponent(roleId)}/composition-reviews/improvements`, { authFetch, enabled: steps.includes(IMPROVEMENTS) });
  const found = mining.error ? null : mining.data;
  const screen = screens[index];
  const signing = screen === SIGN_STEP;
  const answer = answers[screen];
  const problem = signing ? null : stepProblem(screen, answer, current, found);
  const setAnswer = (next) => setAnswers(prev => ({ ...prev, [screen]: next }));
  const go = (to) => { setError(null); setIndex(to); };

  async function sign() {
    setBusy(true);
    setError(null);
    const failure = await onSave(buildBody(steps, answers, notes, current, found));
    setBusy(false);
    if (!failure) return;
    setError(failure);
    // The data moved on while they reviewed: ask role mining again, from that step.
    if (steps.includes(IMPROVEMENTS) && /suggestions changed/i.test(failure)) {
      mining.reload();
      setAnswers(prev => ({ ...prev, [IMPROVEMENTS]: { ...prev[IMPROVEMENTS], decisions: {} } }));
      setIndex(steps.indexOf(IMPROVEMENTS));
    }
  }

  const stepper = screens.map((s, i) => ({ n: i + 1, label: s === SIGN_STEP ? 'Sign' : stepLabel(s) }));
  return (
    <div data-testid="review-wizard">
      <WizardShell title="Review this role" onCancel={onCancel} cancelDisabled={busy} steps={stepper} currentStep={index + 1}
        onStepClick={n => go(n - 1)} error={error}>
        <div className="space-y-4">
          {signing && <SignStep steps={steps} answers={answers} current={current} found={found} notes={notes} onNotes={setNotes} />}
          {screen === IMPROVEMENTS && (
            <>
              <p className={MUTED}>{STEP_INFO[screen].help}</p>
              <ImprovementsStep found={found} loading={mining.loading} error={mining.error} onRetry={mining.reload} answer={answer} onChange={setAnswer} />
            </>
          )}
          {!signing && screen !== IMPROVEMENTS && (
            <>
              <p className={MUTED}>{STEP_INFO[screen]?.help}</p>
              <StepBody step={screen} roleId={roleId} data={data} current={current} onOpenDetail={onOpenDetail} />
              <StepVerdict step={screen} question={STEP_INFO[screen]?.question ?? stepLabel(screen)} verdicts={verdicts} answer={answer} onChange={setAnswer}>
                {screen === 'ownership' && (
                  <ProposedOwners roleId={roleId} snapshot={current} proposal={answer.proposal}
                    onChange={proposal => setAnswer({ ...answer, proposal })} />
                )}
              </StepVerdict>
            </>
          )}
          <div className="flex items-center justify-between gap-3">
            <Button variant="secondary" size="toolbar" onClick={() => go(index - 1)} disabled={index === 0 || busy}>Back</Button>
            <div className="flex items-center gap-3">
              {problem && (answer?.verdict || screen === IMPROVEMENTS) && <span className="text-xs text-warning">{problem}</span>}
              {signing
                ? <Button size="toolbar" onClick={sign} disabled={busy}>{busy ? 'Saving…' : 'Sign and finish the review'}</Button>
                : <Button size="toolbar" onClick={() => go(index + 1)} disabled={!!problem}>Next</Button>}
            </div>
          </div>
        </div>
      </WizardShell>
    </div>
  );
}
