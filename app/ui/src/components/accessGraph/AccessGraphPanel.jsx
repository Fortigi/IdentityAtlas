import { findPaths } from './accessGraphLayout';
import { NO_ACCESS_HINT } from '@ui/components/entityLink.helpers';
import Button from '@ui/components/ui/Button';
import { nodeLook, relStyle, edgeText, clusterLabel, detailTarget, howLine, canCentre } from './accessGraphPresentation';
import { useThemeTokens } from '@ui/contexts/ThemeContext';

// The eyebrow above each block of the panel. Not a private style: it is the
// type scale's 2xs step in the muted token, declared once for the four places
// this file draws one.
const caption = 'text-2xs font-bold tracking-wider text-text-muted';

// What an account holds, one line per kind; each line opens the list under the graph on it.
function Holds({ lines, onPickHoldings }) {
  return (
    <div className="flex flex-col text-sm">
      <div className={caption}>WHAT IT HOLDS</div>
      {lines.map(l => (
        <button key={l.key} type="button" onClick={() => onPickHoldings(l.key)}
          className="flex flex-col gap-0.5 py-2 border-b border-border text-left text-text hover:bg-surface-raised">
          <span className="flex justify-between w-full"><span>{l.label}</span><b>{l.count}</b></span>
          {l.parts && <span className="text-xs text-text-muted">{l.parts}</span>}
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
            <div key={k} className="flex justify-between py-2 border-b border-border text-text">
              <span>{k}</span><b>{v ?? 0}</b>
            </div>
          ))}
        </div>
      )}
      {findings.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className={caption}>WORTH A LOOK</div>
          {findings.map(f => (
            <Button key={f.text} variant="subtle" size="toolbar" onClick={() => onPick(f.key)}
              className="text-left border border-border">
              {f.text}
            </Button>
          ))}
        </div>
      )}
      {holdings?.length > 0 && <p className="text-xs text-text-muted">Click a line to see it in the list under the graph, with an export to CSV.</p>}
      <p className="text-xs text-text-muted">Hover a node to light up its path. Click it for the details, and to centre the graph on it.</p>
    </div>
  );
}

function PathCard({ path, byKey }) {
  const tokens = useThemeTokens();
  return (
    <div className="flex flex-col px-3 py-2 rounded border border-border">
      {path.map(e => {
        const s = relStyle(e.rel);
        const color = tokens[s.color];
        return (
          <div key={`${e.from}>${e.to}>${e.rel}`} className="flex flex-col">
            <div className="text-sm text-text break-words">{byKey.get(e.from)?.label}</div>
            <div className="ml-1.5 my-0.5 pl-3 py-1 border-l-2 text-xs font-semibold" style={{ borderColor: color, color }}>{edgeText(e, byKey)}</div>
          </div>
        );
      })}
      <div className="text-sm text-text break-words">{byKey.get(path[path.length - 1].to)?.label}</div>
    </div>
  );
}

function Selected({ node, graph, layout, onFocus, onOpen, onToggleCluster, onClear }) {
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
          <div className="text-sm font-semibold text-text break-words">{name}</div>
          <div className="text-xs text-text-muted">{look.type}{node.system ? ` · ${node.system}` : ''}</div>
        </div>
        <Button variant="ghost" size="control" ariaLabel="Close details" onClick={onClear} className="flex-none rounded">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </Button>
      </div>
      {side !== 'focus' && (
        <div className="px-2.5 py-1.5 rounded bg-info/10 text-info text-sm">{howLine(paths, side)}</div>
      )}
      {paths.length > 0 && (
        <div className="flex flex-col gap-3">
          <div className={caption}>{side === 'up' ? `HOW IT REACHES ${focusName.toUpperCase()}` : `HOW ${focusName.toUpperCase()} REACHES IT`}</div>
          {paths.map(p => <PathCard key={p.map(e => `${e.to}:${e.rel}`).join('>')} path={p} byKey={byKey} />)}
        </div>
      )}
      {node.kind === 'cluster' && (
        <p className="text-sm text-text">The full list is under the graph, with an export to CSV.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {node.kind === 'cluster' && (
          <Button size="toolbar" onClick={() => onToggleCluster(node.key)}>
            {node.opened ? 'Fold back' : `Show ${node.sample.length} in the graph`}
          </Button>
        )}
        {!opens && <p className="text-sm text-text-muted">{NO_ACCESS_HINT}.</p>}
        {opens && canCentre(node) && side !== 'focus' && (
          <Button size="toolbar" onClick={() => onFocus(node)}>Centre the graph here</Button>
        )}
        {opens && detailTarget(node) && (
          <Button variant="secondary" size="toolbar" onClick={() => onOpen(node)}>Open its page</Button>
        )}
      </div>
    </div>
  );
}

// The side panel: the selected node's paths, or the focus's summary and notes.
export default function AccessGraphPanel({ graph, layout, selectedNode, summary, holdings, findings, onPick, onPickHoldings, ...actions }) {
  return (
    <div className="flex-1 basis-72 max-w-sm min-w-0 bg-surface border border-border rounded-lg p-4">
      {selectedNode
        ? <Selected node={selectedNode} graph={graph} layout={layout} {...actions} />
        : <Summary summary={summary} holdings={holdings} findings={findings} onPick={onPick} onPickHoldings={onPickHoldings} />}
    </div>
  );
}
