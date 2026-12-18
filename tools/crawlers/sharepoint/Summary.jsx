// Card summary for a configured SharePoint Online crawler (Admin → Crawlers list).
import { siteScopeLabel } from './wizardLogic.js';

export default function Summary({ cfg }) {
  if (!cfg) return null;
  return (
    <div className="text-sm text-gray-600 dark:text-gray-400 space-y-1">
      <div>Tenant: <span className="font-mono text-xs">{cfg.tenantName}</span></div>
      <div>Sites: {siteScopeLabel(cfg)}</div>
      {cfg.includeSubsites === false && <div className="text-xs">Subsites left out</div>}
      {cfg.includeLists === false && <div className="text-xs">Lists and libraries left out</div>}
    </div>
  );
}
