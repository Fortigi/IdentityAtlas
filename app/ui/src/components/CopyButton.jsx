import { useState } from 'react';
import { copyText } from '@ui/utils/clipboard';

// A copy-to-clipboard button that reflects the ACTUAL result: it shows "Copied"
// only after the write resolves, and a "Copy failed — select manually" hint if
// it doesn't. Use it anywhere a value must genuinely reach the clipboard —
// especially one-time secrets (API keys, read tokens) that can't be shown again.
export default function CopyButton({ text, label = 'Copy', copiedLabel = 'Copied', className = '', title }) {
  // 'idle' | 'ok' | 'fail'
  const [state, setState] = useState('idle');

  const onClick = async () => {
    const ok = await copyText(text);
    setState(ok ? 'ok' : 'fail');
    setTimeout(() => setState('idle'), 2500);
  };

  const display = state === 'ok' ? copiedLabel
    : state === 'fail' ? 'Copy failed — select manually'
    : label;

  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-live="polite"
      className={className || 'px-3 py-1 rounded text-xs font-medium border border-border bg-surface text-text hover:bg-surface-raised'}
    >
      {display}
    </button>
  );
}
