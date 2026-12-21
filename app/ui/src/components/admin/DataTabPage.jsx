import { useAuth } from '@ui/auth/AuthGate';
import { hasPermission } from '@ui/auth/permissionCheck';

import PowerQueryExportSection from './PowerQueryExportSection';
import MoveInstanceNote from './MoveInstanceNote';
import HistoryRetentionSection from './HistoryRetentionSection';
import DangerZoneSection from './DangerZoneSection';

// Admin → Data. The tab is reachable if the user has ANY of its permissions
// (the sub-tab's `requires`), but each section is a distinct action with its own
// server-side gate — so render each only for the user who can actually use it,
// instead of showing controls that 403 on click. Mirrors the server:
// dataExport.js (workbook = data.export.ui, read-tokens = data.export.apikey /
// admin.read-tokens), features/data/router.js (retention + clean = admin.systems).
// The move-to-a-new-instance note is only a docs link, so everyone who reaches
// the tab sees it.
export default function DataTabPage({ onRefresh, version }) {
  const { hasWildcard, permissions } = useAuth();
  const canPowerQuery = hasPermission(permissions, hasWildcard, 'data.export.ui', 'data.export.apikey', 'admin.read-tokens');
  const canManageSystems = hasPermission(permissions, hasWildcard, 'admin.systems');

  return (
    <div className="space-y-4">
      {canPowerQuery && <PowerQueryExportSection />}
      <MoveInstanceNote version={version} />
      {canManageSystems && <HistoryRetentionSection />}
      {canManageSystems && <DangerZoneSection onRefresh={onRefresh} version={version} />}
    </div>
  );
}
