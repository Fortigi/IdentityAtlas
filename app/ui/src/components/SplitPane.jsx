import { PANE_RESIZE_STEP } from '@ui/hooks/useResizablePaneWidth';

// A side pane beside the main content, with a divider the user drags to make
// the pane wider or narrower, and two buttons on it: fold the pane away, or
// let it take the whole row. `pane` is what useResizablePaneWidth returns.
//
// The divider is a focusable separator: arrow keys resize, Home resets — a
// mouse-only resize would put the width out of reach of a keyboard user.

const btn = 'flex h-6 w-6 items-center justify-center rounded border border-gray-200 bg-white text-xs text-gray-600 shadow-sm hover:text-blue-600 hover:border-blue-300 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:text-blue-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';

function PaneButton({ label, onClick, children }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className={btn}>
      <span aria-hidden="true">{children}</span>
    </button>
  );
}

function Divider({ pane, label }) {
  const onKeyDown = (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); pane.resizeBy(PANE_RESIZE_STEP); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); pane.resizeBy(-PANE_RESIZE_STEP); }
    else if (e.key === 'Home') { e.preventDefault(); pane.reset(); }
  };
  return (
    <div className="relative flex-shrink-0 w-2 group" data-testid="split-pane-divider">
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={`Resize the ${label}`}
        aria-valuenow={pane.width}
        tabIndex={0}
        title="Drag to resize (or use the arrow keys); double-click to reset"
        onPointerDown={(e) => { e.preventDefault(); pane.startDrag(e.clientX); }}
        onDoubleClick={pane.reset}
        onKeyDown={onKeyDown}
        className="absolute inset-0 cursor-col-resize touch-none group-hover:bg-blue-100 dark:group-hover:bg-blue-900/40 focus:outline-none focus-visible:bg-blue-100 dark:focus-visible:bg-blue-900/40"
      />
      <div className="absolute top-2 left-1/2 -translate-x-1/2 z-10 flex flex-col gap-1">
        <PaneButton label={`Collapse the ${label}`} onClick={() => pane.setMode('collapsed')}>«</PaneButton>
        <PaneButton label={`Expand the ${label} to full width`} onClick={() => pane.setMode('expanded')}>»</PaneButton>
      </div>
    </div>
  );
}

export default function SplitPane({ pane, label, side, children }) {
  if (pane.mode === 'collapsed') {
    return (
      <div className="flex flex-1 min-h-0">
        <div className="flex-shrink-0 w-9 flex flex-col items-center gap-2 pt-2 border-r border-gray-200 dark:border-gray-700" data-testid="split-pane-rail">
          <PaneButton label={`Show the ${label}`} onClick={() => pane.setMode('normal')}>»</PaneButton>
          <span className="mt-2 text-xs text-gray-500 dark:text-gray-400 [writing-mode:vertical-rl] select-none">{label}</span>
        </div>
        <div className="flex-1 min-w-0 min-h-0 flex flex-col">{children}</div>
      </div>
    );
  }

  if (pane.mode === 'expanded') {
    return (
      <div className="flex flex-1 min-h-0">
        <div className="flex-1 min-w-0" data-testid="split-pane-side">{side}</div>
        <div className="flex-shrink-0 w-9 flex flex-col items-center pt-2">
          <PaneButton label={`Show the details beside the ${label}`} onClick={() => pane.setMode('normal')}>«</PaneButton>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 min-h-0">
      <div className="flex-shrink-0 min-w-0 max-w-[85%]" style={{ width: pane.width }} data-testid="split-pane-side">{side}</div>
      <Divider pane={pane} label={label} />
      <div className="flex-1 min-w-0 min-h-0 flex flex-col">{children}</div>
    </div>
  );
}
