import { findPaths } from './accessGraphLayout';
import { NO_ACCESS_HINT } from '@ui/components/entityLink.helpers';
import { nodeLook, relStyle, edgeText, clusterLabel, detailTarget, howLine, canCentre } from './accessGraphPresentation';

const btnPrimary = 'px-3 py-1.5 text-sm rounded bg-blue-600 text-white hover:bg-blue-700 dark:bg-blue-700 dark:hover:bg-blue-600';
const btnSecondary = 'px-3 py-1.5 text-sm rounded border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700';
const caption = 'text-[11px] font-bold tracking-wider text-gray-600 dark:text-gray-400';

// What an account holds, one line per kind; each line opens the list under the graph on it.
function Holds({ lines, onPickHoldings }) {
  return (
    <div className="flex flex-col text-sm">
      <div className={caption}>WHAT IT HOLDS</div>
      {lines.map(l => (
        <button key={l.key} type="button" onClick={() => onPickHoldings(l.key)}
          className="flex flex-col gap-0.5 py-2 border-b border-gray-200 dark:border-gray-700 text-left text-gray-900 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-gray-700/50">
          <span className="flex justify-between w-full"><span>{l.label}</span><b>{l.count}</b></span>
          {l.parts && <span className="text-xs text-gray-600 dark:text-gray-400">{l.parts}</span>}
        </button>
      ))}
    </div>
  );
}

function Summary({ summary, holdings, findings, onPick, onPickHoldings }) {
  return (
    <div className="flex flex-col gap-4">
      {holdings?.length > 0 && <Holds lines={holdings} onPickHoldings={onPickHoldings} />}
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
              className="text-left text-sm px-3 py-1.5 rounded border border-gray-200 bg-gray-50 text-gray-900 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-900/40 dark:text-gray-100 dark:hover:bg-gray-700">
              {f.text}
            </button>
          ))}
        </div>
      )}
      {holdings?.length > 0 && <p className="text-xs text-gray-600 dark:text-gray-400">Click a line to see it in the list under the graph, with an export to CSV.</p>}
      <p className="text-xs text-gray-600 dark:text-gray-400">Hover a node to light up its path. Click it for the details, and to centre the graph on it.</p>
    </div>
  );
}

function PathCard({ path, byKey, isDark }) {
  return (
    <div className="flex flex-col px-3 py-2 rounded border border-gray-200 dark:border-gray-700">
      {path.map(e => {
        const s = relStyle(e.rel);
        const color = isDark ? s.dark : s.light;
        return (
          <div key={`${e.from}>${e.to}>${e.rel}`} className="flex flex-col">
            <div className="text-sm text-gray-900 dark:text-gray-100 break-words">{byKey.get(e.from)?.label}</div>
            <div className="ml-1.5 my-0.5 pl-3 py-1 border-l-2 text-xs font-semibold" style={{ borderColor: color, color }}>{edgeText(e, byKey)}</div>
          </div>
        );
      })}
      <div className="text-sm text-gray-900 dark:text-gray-100 break-words">{byKey.get(path[path.length - 1].to)?.label}</div>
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
  // A context owner's graph marks the nodes they may not open (accessible: false): named, never opened or centred on.
  const opens = node.accessible !== false;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-gray-900 dark:text-gray-100 break-words">{name}</div>
          <div className="text-xs text-gray-600 dark:text-gray-400">{look.type}{node.system ? ` · ${node.system}` : ''}</div>
        </div>
        <button type="button" aria-label="Close details" onClick={onClear}
          className="flex-none w-7 h-7 rounded flex items-center justify-center text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-700">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      {side !== 'focus' && (
        <div className="px-2.5 py-1.5 rounded bg-blue-50 text-blue-800 text-sm dark:bg-blue-900/20 dark:text-blue-300">{howLine(paths, side)}</div>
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
        {!opens && <p className="text-sm text-gray-600 dark:text-gray-400">{NO_ACCESS_HINT}.</p>}
        {opens && canCentre(node) && side !== 'focus' && (
          <button type="button" className={btnPrimary} onClick={() => onFocus(node)}>Centre the graph here</button>
        )}
        {opens && detailTarget(node) && (
          <button type="button" className={btnSecondary} onClick={() => onOpen(node)}>Open its page</button>
        )}
      </div>
    </div>
  );
}

// The side panel: the selected node's paths, or the focus's summary and notes.
export default function AccessGraphPanel({ graph, layout, selectedNode, summary, holdings, findings, onPick, onPickHoldings, ...actions }) {
  return (
    <div className="flex-1 basis-72 max-w-sm min-w-0 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-4">
      {selectedNode
        ? <Selected node={selectedNode} graph={graph} layout={layout} {...actions} />
        : <Summary summary={summary} holdings={holdings} findings={findings} onPick={onPick} onPickHoldings={onPickHoldings} />}
    </div>
  );
}
