// Button and caption classes shared by the assistant and its turns.
//
// Since #1900 these are the shared recipes rather than hand-written palette
// classes: the two buttons come straight from `components/ui/buttonStyles`, so
// an assistant button and a button anywhere else cannot drift apart, and the
// caption is the `text-muted` token.
//
// The file itself is on borrowed time. The report assistant now renders
// `components/ui/Button` directly; what still imports PRIMARY and SECONDARY is
// the CONTEXT assistant (components/contexts/assistant/**), which slice 4f
// (#1901) migrates — it removes the last imports and this file with them.

import { buttonClass } from '@ui/components/ui/buttonStyles';

export const PRIMARY = buttonClass('primary', 'toolbar');
export const SECONDARY = buttonClass('secondary', 'toolbar');
export const MUTED = 'text-xs text-text-muted';
