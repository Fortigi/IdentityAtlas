// "Save this matrix" — name it, save it (#768/#1202).
//
// One dialog, two hosts: the matrix's Load/Save/Share bar and the wizard's
// Save button. Saving is deliberately a separate verb from Apply — Apply
// changes what is on screen, Save stores it for the org — so the two must not
// drift on what saving asks for or how a name clash reads.
//
// A name that is taken comes back from the API as a 409 and is shown right
// here, under the field, rather than overwriting somebody else's matrix.
//
// When the wizard is editing an existing saved matrix, `target` names it and
// the dialog offers to save the change back to it — and, if people are looking
// at that matrix through a share, says so before the change reaches them.
//
// The strip's name menu reuses it for Rename and Duplicate (#1202): the same
// field and the same inline name-clash error, with its own `title` and
// `saveLabel` and — for a shared matrix being renamed — a `notice` naming who
// will see the change.

import Modal from '@ui/components/ui/Modal';
import Field from '@ui/components/ui/Field';
import ErrorBox from '@ui/components/ui/ErrorBox';
import Notice from '@ui/components/ui/Notice';
import Button from '@ui/components/ui/Button';
import { inputClass } from '@ui/components/ui/inputStyles';
import { liveShareWarning } from './shareState';

export default function SaveMatrixDialog({
  name, onNameChange, onSave, onUpdate, onClose, saving, error, target = null,
  title = 'Save matrix', saveLabel = 'Save as new matrix', notice = '',
}) {
  const warning = target?.shared ? liveShareWarning(target) : '';
  return (
    <Modal title={title} onClose={onClose} width={440} dismissOnBackdrop={false}>
      <p className="text-2xs text-text-muted">
        Saved matrices are visible to everyone in the org. The name must be unique.
      </p>
      <Notice className="mt-2">{notice}</Notice>

      {target && onUpdate && (
        <div className="mt-3 rounded border border-border p-2">
          <p className="text-xs text-text">
            Save these changes to <span className="font-medium">{target.name}</span>?
          </p>
          {/* Recipients track the live matrix — they are not sent a frozen copy —
              so the author is told who this change reaches before it does. */}
          <Notice className="mt-1.5">{warning}</Notice>
          <div className="mt-2 flex justify-end">
            <Button onClick={onUpdate} disabled={saving}>
              {saving ? 'Saving…' : `Save changes to ${target.name}`}
            </Button>
          </div>
        </div>
      )}

      <Field label={target && onUpdate ? 'Or save as a new matrix' : 'Name'}>
        <input
          type="text"
          aria-label="Matrix name"
          value={name}
          onChange={e => onNameChange(e.target.value)}
          placeholder="e.g. HR users · M365 apps"
          autoFocus
          className={inputClass('md', 'mt-1 w-full')}
        />
      </Field>
      <ErrorBox message={error} />
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button onClick={onSave} disabled={saving || !name.trim()}>
          {saving ? 'Saving…' : saveLabel}
        </Button>
      </div>
    </Modal>
  );
}
