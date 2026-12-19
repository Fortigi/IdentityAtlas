import { useState } from 'react';
import Button from '@ui/components/ui/Button';
import { useDialog } from '@ui/components/dialogContext';
import { useContextClaims } from './claimsContext';
import AddInformationModal from './AddInformationModal';

// "Add information" — in the page header and on the Sources section. An
// analyst's move: a reader never sees sources or unreviewed claims
// (docs/architecture/context-interviews.md), so nothing renders for one.
// What the source says lands for review (the ClaimsProvider refreshes); nothing
// is written to the context until then.

// In the page header it is the page's primary action; on the Sources section it
// is one action among several, so it recedes to the outlined button.
const VARIANTS = new Set(['primary', 'secondary']);

export default function AddInformation({ contextId, variant = 'secondary' }) {
  const ctx = useContextClaims();
  const dialog = useDialog();
  const [open, setOpen] = useState(false);
  if (!ctx?.canWrite) return null;

  function added(source) {
    ctx.reload();
    dialog.toast(source.llmConfigured
      ? 'Added. What it says appears for review once it is read.'
      : 'Added. No model is configured: add claims by hand under Sources.', { variant: 'success' });
  }

  return (
    <>
      <Button variant={VARIANTS.has(variant) ? variant : 'secondary'} size="toolbar"
        className="whitespace-nowrap" onClick={() => setOpen(true)}>Add information</Button>
      {open && <AddInformationModal contextId={contextId} onAdded={added} onClose={() => setOpen(false)} />}
    </>
  );
}
