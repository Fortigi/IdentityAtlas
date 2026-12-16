import { useMemo, useState } from 'react';
import AccessGraphCanvas from './AccessGraphCanvas';
import GraphZoomPane from './GraphZoomPane';
import { GraphBox } from './AccessGraphNotices';
import { dashboardGraph, dashboardLayout, dashboardPageFor } from './dashboardGraph';

/**
 * The dashboard's overview in the access graph's own drawing (the accessGraph
 * flag on): the same cards, lines, hover and zoom as a detail page's
 * Relationships tab, in a grid that fits the tile. A card opens its list page.
 */
export default function DashboardAccessGraph({ stats, isDark, onNavigate }) {
  const [hover, setHover] = useState(null);
  const graph = useMemo(() => dashboardGraph(stats), [stats]);
  const layout = useMemo(() => dashboardLayout(graph), [graph]);
  const open = (key) => {
    const page = dashboardPageFor(key);
    if (page) onNavigate?.(page);
  };
  return (
    <GraphBox>
      {/* The tile is as tall as the stats beside it; the drawing sits in its middle. */}
      <div className="h-full flex flex-col justify-center">
        <GraphZoomPane width={layout.width} height={layout.height} fitOnOpen fitMax={1.4} center>
          <AccessGraphCanvas graph={graph} layout={layout} selected={null} active={hover}
            isDark={isDark} onSelect={open} onHover={setHover} />
        </GraphZoomPane>
      </div>
    </GraphBox>
  );
}
