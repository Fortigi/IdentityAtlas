// The "!" on the Home page: there only when something failed, is late or waits
// (a crawler, a context plugin, account matching, the compose file). It opens a
// small pop-up that says what and where to fix it. Every role sees it; the
// links into Admin only show for those who may open them.

import { useState, useRef, useEffect } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import { hasPermission } from '@ui/auth/usePermissions';
import { attentionItems, itemSubline, itemAction, markerLabel } from './attentionItems';

function AttentionItem({ item, canOpen, onNavigate }) {
  const action = itemAction(item, canOpen);
  const sub = itemSubline(item);
  return (
    <li className="py-3 border-b border-gray-100 last:border-b-0 dark:border-gray-700">
      <div className="flex items-start gap-2">
        <span aria-hidden="true"
          className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.severity === 'error' ? 'bg-red-600' : 'bg-amber-500'}`} />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-sm font-semibold text-gray-900 dark:text-white">
            <span className="sr-only">{item.severity === 'error' ? 'Error: ' : 'Warning: '}</span>{item.title}
          </p>
          {sub && <p className="text-xs text-gray-600 dark:text-gray-400">{sub}</p>}
          {item.detail && (
            <p className="line-clamp-3 break-words rounded bg-gray-50 px-2 py-1 font-mono text-xs text-gray-700 dark:bg-gray-900 dark:text-gray-300">{item.detail}</p>
          )}
          {item.command && (
            <code className="block break-all rounded bg-gray-50 px-2 py-1 text-xs text-gray-800 dark:bg-gray-900 dark:text-gray-200">{item.command}</code>
          )}
          {action && (
            <button type="button" onClick={() => onNavigate?.(action.page)}
              className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400">{action.label}</button>
          )}
        </div>
      </div>
    </li>
  );
}

export default function AttentionMarker({ version, onNavigate }) {
  const { authFetch, permissions, hasWildcard } = useAuth();
  const { data } = useFetch('/api/admin/dashboard-attention', { authFetch });
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const items = attentionItems(data?.items, version);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  if (!items.length) return null;
  const hasError = items.some(i => i.severity === 'error');
  const canOpen = (permission) => hasPermission(permissions, hasWildcard, permission);
  const go = (page) => { setOpen(false); onNavigate?.(page); };

  return (
    <div ref={boxRef} className="relative">
      <button type="button" aria-expanded={open} aria-controls="attention-list" onClick={() => setOpen(o => !o)}
        className={`flex h-11 items-center gap-2 rounded-full border pl-2 pr-4 text-sm font-semibold ${hasError
          ? 'border-red-300 bg-red-50 text-red-800 dark:border-red-700 dark:bg-red-900/30 dark:text-red-200'
          : 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-200'}`}>
        <span aria-hidden="true"
          className={`flex h-6 w-6 items-center justify-center rounded-full text-sm font-bold text-white ${hasError ? 'bg-red-700' : 'bg-amber-700'}`}>!</span>
        {markerLabel(items.length)}
      </button>
      {open && (
        <div id="attention-list" role="dialog" aria-label="Needs attention"
          className="absolute right-0 top-full z-30 mt-2 w-[26rem] max-w-[90vw] rounded-xl border border-gray-200 bg-white px-4 pb-2 shadow-xl dark:border-gray-700 dark:bg-gray-800">
          <ul>{items.map((item, i) => <AttentionItem key={`${item.kind}:${i}`} item={item} canOpen={canOpen} onNavigate={go} />)}</ul>
          <div className="border-t border-gray-100 py-2 dark:border-gray-700">
            <button type="button" onClick={() => go('sync-log')} className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400">Open the sync log</button>
          </div>
        </div>
      )}
    </div>
  );
}
