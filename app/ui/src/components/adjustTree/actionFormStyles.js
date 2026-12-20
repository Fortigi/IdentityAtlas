// The one field skin of the Adjust tree's unit-action forms: the shared form
// control at the `md` step, widened to fill its row. ActionForm's own Reason
// and TextField use it, and SplitForm / UnitActionForms put their own <select>
// and <input> in the same row, so they must be the same control.
//
// It lives here rather than in ActionForm.jsx because a call result is not a
// constant export, and react-refresh rejects anything but components from a
// component module.
import { inputClass } from '@ui/components/ui/inputStyles';

export const FIELD_CLASS = inputClass('md', 'min-w-0 flex-1');
