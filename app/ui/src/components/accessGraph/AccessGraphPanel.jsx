import { findPaths } from './accessGraphLayout';
import { nodeLook, relStyle, relText, clusterLabel, detailTarget, howLine } from './accessGraphPresentation';

const btnPrimary = 'min-h-[36px] px-3 rounded-lg bg-blue-700 text-white text-sm font-semibold hover:bg-blue-800 dark:bg-blue-500 dark:text-gray-900 dark:hover:bg-blue-400';
const btnSecondary = 'min-h-[36px] px-3 rounded-lg border border-gray-300 bg-white text-gray-900 text-sm font-semibold hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700';
const caption = 'text-[11px] font-bold tracking-wider text-gray-600 dark:text-gray-400';

function Summary({ summary, findings, onPick }) {
  return (
    <div className="flex flex-col gap-4">
      {summary && (
        <div className="flex flex-col text-sm">
          <div className={caption}>HOLDERS</div>
          {[['Direct', summary.Direct], ['Indirect (through a group or role)', summary.Indirect], ['Eligible', summary.Eligible]].map(([k, v]) => (
            <div key={k} className="flex justify-between py-2 border-b border-gray-200 dark:border-gray-700 text-gray-900 dark:text-gray-100">
              <span>{k}</span><b>{v ?? 0}</b>
            </div>
          ))}
        </div>
      )}
      {findings.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className={caption}>WORTH A LOOK</div>
          {findings.map(f => (
            <button key={f.text} type="button" onClick={() => onPick(f.key)}
              className="text-left text-sm px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-gray-900 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-900/40 dark:text-gray-100 dark:hover:bg-gray-700">
              {f.text}
            </button>
          ))}
        </div>
      )}
      <p className="text-xs text-gray-600 dark:text-gray-400">Hover a node to light up its path. Click it for the details, and to centre the graph on it.</p>
    </div>
  );
}

function PathCard({ path, byKey, isDark }) {
  return (
    <div className="flex flex-col p-3 rounded-lg border border-gray-200 dark:border-gray-700">
      {path.map(e => {
        const s = relStyle(e.rel);
        const color = isDark ? s.dark : s.light;
        return (
          <div key={`${e.from}>${e.to}>${e.rel}`} className="flex flex-col">
            <div className="text-sm font-semibold text-gray-900 dark:text-gray-100 break-words">{byKey.get(e.from)?.label}</div>
            <div className="ml-1.5 my-0.5 pl-3 py-1 border-l-2 text-xs font-semibold" style={{ borderColor: color, color }}>{relText(e.rel)}</div>
          </div>
        );
      })}
      <div className="text-sm font-semibold text-gray-900 dark:text-gray-100 break-words">{byKey.get(path[path.length - 1].to)?.label}</div>
    </div>
  );
}

function Selected({ node, graph, layout, isDark, onFocus, onOpen, onToggleCluster, onClear }) {
  const byKey = new Map(graph.nodes.map(n => [n.key, n]));
  const side = layout.side.get(node.key);
  const paths = findPaths(layout, graph.focus, node.key);
  const look = nodeLook(node);
  const name = node.kind === 'cluster' ? clusterLabel(node) : node.label;
  const focusName = byKey.get(graph.focus)?.label || '';
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-lg font-bold text-gray-900 dark:text-gray-100 break-words">{name}</div>
          <div className="text-xs text-gray-600 dark:text-gray-400">{look.type}{node.system ? ` · ${node.system}` : ''}</div>
        </div>
        <button type="button" aria-label="Close details" onClick={onClear}
          className="flex-none w-9 h-9 rounded-lg flex items-center justify-center text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-700">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      {side !== 'focus' && (
        <div className="px-3 py-2 rounded-lg bg-blue-50 text-blue-900 text-sm font-semibold dark:bg-blue-900/30 dark:text-blue-200">{howLine(paths, side)}</div>
      )}
      {paths.length > 0 && (
        <div className="flex flex-col gap-3">
          <div className={caption}>{side === 'up' ? `HOW IT REACHES ${focusName.toUpperCase()}` : `HOW ${focusName.toUpperCase()} REACHES IT`}</div>
          {paths.map(p => <PathCard key={p.map(e => `${e.to}:${e.rel}`).join('>')} path={p} byKey={byKey} isDark={isDark} />)}
        </div>
      )}
      {node.kind === 'cluster' && (
        <p className="text-sm text-gray-700 dark:text-gray-300">The full list is under the graph, with an export to CSV.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {node.kind === 'cluster' && (
          <button type="button" className={btnPrimary} onClick={() => onToggleCluster(node.key)}>
            {node.opened ? 'Fold back' : `Show ${node.sample.length} in the graph`}
          </button>
        )}
        {detailTarget(node) && side !== 'focus' && (
          <button type="button" className={btnPrimary} onClick={() => onFocus(node)}>Centre the graph here</button>
        )}
        {detailTarget(node) && (
          <button type="button" className={btnSecondary} onClick={() => onOpen(node)}>Open its page</button>
        )}
      </div>
    </div>
  );
}

// The side panel: the selected node's paths, or the focus's summary and notes.
export default function AccessGraphPanel({ graph, layout, selectedNode, summary, findings, onPick, ...actions }) {
  return (
    <div className="flex-1 basis-72 max-w-sm min-w-0 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-5">
      {selectedNode
        ? <Selected node={selectedNode} graph={graph} layout={layout} {...actions} />
        : <Summary summary={summary} findings={findings} onPick={onPick} />}
    </div>
  );
}
