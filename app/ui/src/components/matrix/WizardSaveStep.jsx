// The Matrix wizard's last step: keep this matrix, and share it (#1202).
//
// "A matrix is a document." Naming it is what saves it: leave the name empty and
// the wizard just shows the matrix; fill it in and the one primary button saves
// (and, with people picked, shares) before showing it. The button itself lives
// in the wizard's footer — its label and behaviour come from saveStepState.js —
// so this step is only the fields.

import { useCanShareMatrix } from '@ui/hooks/useCanShareMatrix';
import Button from '@ui/components/ui/Button';
import Notice from '@ui/components/ui/Notice';
import { inputClass } from '@ui/components/ui/inputStyles';
import WizardShareStep from './WizardShareStep';
import { Disclosure, SectionHeading } from './wizardControls';

function CopyNotice({ editing, copy, onCopy, onCancelCopy }) {
  if (!editing) return null;
  if (!copy) {
    return <Button variant="link" size="sm" onClick={onCopy}>Save as a copy instead</Button>;
  }
  return (
    <p className="text-xs text-text-muted">
      Saving a new copy of <span className="font-medium">{editing.name}</span>.{' '}
      <Button variant="link" size="sm" onClick={onCancelCopy}>Save changes to the original instead</Button>
    </p>
  );
}

export default function WizardSaveStep({
  save, editing, filter, managed, blocked, onSharingChanged,
}) {
  const canShare = useCanShareMatrix();
  const { name, setName, nameError, description, setDescription, copy, startCopy, cancelCopy, recipients, setRecipients, error } = save;

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="wizard-matrix-name" className="block text-xs font-medium text-text">Name</label>
        <input
          id="wizard-matrix-name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Sales team access"
          aria-invalid={!!nameError}
          aria-describedby="wizard-matrix-name-help"
          className={inputClass('md', 'mt-1 w-full', !!nameError)}
        />
        {nameError && <p role="alert" className="mt-1 text-xs text-danger">{nameError}</p>}
        <p id="wizard-matrix-name-help" className="mt-1 text-2xs text-text-muted">
          Leave empty to show it without saving. Saved matrices are visible to everyone in the org.
        </p>
        <div className="mt-1">
          <CopyNotice editing={editing} copy={copy} onCopy={startCopy} onCancelCopy={cancelCopy} />
        </div>
      </div>

      <Disclosure label="Add a description" defaultOpen={!!description}>
        <label htmlFor="wizard-matrix-description" className="block text-xs font-medium text-text">Description</label>
        <textarea
          id="wizard-matrix-description"
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className={inputClass('md', 'mt-1 w-full')}
        />
      </Disclosure>

      {canShare && (
        <div className="pt-3 border-t border-border">
          {/* An already-shared matrix says who has it right below, in the
              recipients editor; the introduction would only repeat that. */}
          <SectionHeading hint={editing?.shared && !copy ? null : 'Send it to colleagues with an Identity Atlas role, such as Servicedesk. They see it read-only, as it stands.'}>
            Share with
          </SectionHeading>
          <WizardShareStep
            saved={editing}
            copy={copy}
            filter={filter}
            managed={managed}
            recipients={recipients}
            onRecipientsChange={setRecipients}
            onSharingChanged={onSharingChanged}
            blocked={blocked}
          />
        </div>
      )}

      <Notice variant="danger" role="alert">{error}</Notice>
    </div>
  );
}
