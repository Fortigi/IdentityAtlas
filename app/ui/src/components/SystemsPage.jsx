import { useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import EmptyState from './EmptyState';
import Badge from './ui/Badge';

function formatRelativeTime(dateStr) {
  if (!dateStr) return 'Never';
  const d = new Date(dateStr);
  if (isNaN(d)) return dateStr;
  const diff = Date.now() - d.getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours > 1 ? 's' : ''} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days > 1 ? 's' : ''} ago`;
}

function parseJsonArray(val) {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  try { return JSON.parse(val); } catch { return []; }
}

function SystemStatusBadge({ enabled }) {
  return (
    <Badge variant={enabled ? 'success' : 'danger'} className="gap-1 rounded-full px-2 text-xs">
      <span className="w-1.5 h-1.5 rounded-full bg-current" />
      {enabled ? 'Enabled' : 'Disabled'}
    </Badge>
  );
}

function SystemCardHeader({ sys, enabled, resourceTypes, owners, onToggle }) {
  return (
    <div className="px-5 py-4 cursor-pointer" onClick={onToggle}>
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-info/10 text-info flex items-center justify-center text-sm font-bold flex-shrink-0">
            {(sys.systemType || 'S')[0].toUpperCase()}
          </div>
          <div>
            <h3 className="text-sm font-semibold text-text">{sys.displayName || sys.id}</h3>
            <p className="text-xs text-text-muted">Type: {sys.systemType || 'Unknown'}</p>
          </div>
        </div>
        <SystemStatusBadge enabled={enabled} />
      </div>

      {/* Stats row */}
      <div className="flex items-center gap-4 mt-3 text-xs text-text-muted">
        <span>
          <span className="font-medium text-text">{(sys.principalCount || 0).toLocaleString()}</span> Users
        </span>
        <span>
          <span className="font-medium text-text">{(sys.resourceCount || 0).toLocaleString()}</span> Resources
        </span>
        <span>
          <span className="font-medium text-text">{(sys.assignmentCount || 0).toLocaleString()}</span> Assignments
        </span>
        <span className="ml-auto text-text-muted">
          Last sync: {formatRelativeTime(sys.lastSyncDateTime)}
        </span>
      </div>

      {/* Resource types */}
      {resourceTypes.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-2">
          {resourceTypes.map(rt => (
            <Badge key={rt} className="border border-border text-3xs">{rt}</Badge>
          ))}
        </div>
      )}

      {/* Owners */}
      {owners.length > 0 && (
        <div className="text-xs text-text-muted mt-2">
          Owners: {owners.join(', ')}
        </div>
      )}
    </div>
  );
}

function SystemCardDetail({ sys, assignmentTypes }) {
  return (
    <div className="border-t border-border px-5 py-4 bg-surface-raised">
      {sys.description && (
        <div className="mb-3">
          <p className="text-xs font-medium text-text-muted">Description</p>
          <p className="text-sm text-text mt-0.5">{sys.description}</p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 text-xs">
        <div>
          <p className="font-medium text-text-muted">System ID</p>
          <p className="text-text mt-0.5 font-mono text-2xs break-all">{sys.id}</p>
        </div>
        <div>
          <p className="font-medium text-text-muted">System Type</p>
          <p className="text-text mt-0.5">{sys.systemType || 'Unknown'}</p>
        </div>
        {sys.tenantId && (
          <div>
            <p className="font-medium text-text-muted">Tenant ID</p>
            <p className="text-text mt-0.5 font-mono text-2xs break-all">{sys.tenantId}</p>
          </div>
        )}
        {sys.connectionInfo && (
          <div>
            <p className="font-medium text-text-muted">Connection Info</p>
            <p className="text-text mt-0.5">{sys.connectionInfo}</p>
          </div>
        )}
      </div>

      {assignmentTypes.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium text-text-muted mb-1">Assignment Types</p>
          <div className="flex flex-wrap gap-1">
            {assignmentTypes.map(at => (
              <Badge key={at} variant="info" className="border border-info/30 text-3xs">{at}</Badge>
            ))}
          </div>
        </div>
      )}

      {sys.createdAt && (
        <div className="mt-3 text-xs text-text-muted">
          Created: {new Date(sys.createdAt).toLocaleString()}
          {sys.updatedAt && ` | Updated: ${new Date(sys.updatedAt).toLocaleString()}`}
        </div>
      )}
    </div>
  );
}

function SystemCard({ sys, isExpanded, onToggle }) {
  const resourceTypes = parseJsonArray(sys.computedResourceTypes || sys.resourceTypes);
  const assignmentTypes = parseJsonArray(sys.computedAssignmentTypes || sys.assignmentTypes);
  const owners = parseJsonArray(sys.owners);
  const enabled = sys.enabled !== false && sys.enabled !== 0;

  return (
    <div
      className={`bg-surface border rounded-lg shadow-sm transition-shadow hover:shadow-md ${
        isExpanded ? 'border-info/40 ring-1 ring-info/30' : 'border-border'
      }`}
    >
      <SystemCardHeader
        sys={sys}
        enabled={enabled}
        resourceTypes={resourceTypes}
        owners={owners}
        onToggle={onToggle}
      />

      {/* Expanded detail */}
      {isExpanded && <SystemCardDetail sys={sys} assignmentTypes={assignmentTypes} />}
    </div>
  );
}

export default function SystemsPage() {
  const { authFetch } = useAuth();
  const { data: systems, loading, error } = useFetch('/api/systems', {
    authFetch,
    initialData: [],
    transform: (d) => (Array.isArray(d) ? d : d.data || []),
  });
  const [expandedId, setExpandedId] = useState(null);

  if (loading) {
    return <div className="flex items-center justify-center h-64 text-text-muted">Loading systems...</div>;
  }

  if (error) {
    return (
      <div className="max-w-4xl mx-auto">
        <div className="bg-danger/10 border border-danger/30 rounded-lg p-6">
          <h2 className="text-danger font-semibold">Error loading systems</h2>
          <p className="text-danger mt-1 text-sm">{error.message}</p>
        </div>
      </div>
    );
  }

  return (
    // Full width: a wide screen shows more system cards side by side.
    <div>
      <div className="flex items-center gap-4 mb-6">
        <h2 className="text-lg font-semibold text-text">Systems</h2>
        <span className="text-sm text-text-muted">{systems.length} connected</span>
      </div>

      {systems.length === 0 ? (
        <EmptyState
          title="No systems yet"
          hint="Systems are registered automatically when a crawler runs. Add a crawler to connect a source (Entra ID, CSV, …) and import data."
          actionLabel="Add a crawler →"
          onAction={() => { window.location.hash = 'admin?sub=crawlers'; }}
        />
      ) : (
        <div className="grid gap-4 grid-cols-1 md:grid-cols-2 xl:grid-cols-3">
          {systems.map(sys => (
            <SystemCard
              key={sys.id}
              sys={sys}
              isExpanded={expandedId === sys.id}
              onToggle={() => setExpandedId(expandedId === sys.id ? null : sys.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
