import { PANE_RESIZE_STEP } from '@ui/hooks/useResizablePaneWidth';

// A side pane beside the main content, with a divider the user drags to make
// the pane wider or narrower. `pane` is what useResizablePaneWidth returns.
// No `side` (nothing to navigate) → the main content alone, no divider.
//
// The divider is a focusable separator: arrow keys resize, Home resets — a
// mouse-only resize would put the width out of reach of a keyboard user.

function Divider({ pane, label }) {
  const onKeyDown = (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); pane.resizeBy(PANE_RESIZE_STEP); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); pane.resizeBy(-PANE_RESIZE_STEP); }
    else if (e.key === 'Home') { e.preventDefault(); pane.reset(); }
  };
  return (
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
      className="flex-shrink-0 w-1.5 -ml-px cursor-col-resize touch-none hover:bg-blue-200 dark:hover:bg-blue-800 focus:outline-none focus-visible:bg-blue-300 dark:focus-visible:bg-blue-700"
    />
  );
}

export default function SplitPane({ pane, label, side, children }) {
  return (
    <div className="flex flex-1 min-h-0">
      {side && (
        <>
          <div className="flex-shrink-0 min-w-0 max-w-[85%]" style={{ width: pane.width }} data-testid="split-pane-side">{side}</div>
          <Divider pane={pane} label={label} />
        </>
      )}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col">{children}</div>
    </div>
  );
}
