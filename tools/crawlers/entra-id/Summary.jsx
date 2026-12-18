const SECRET_MASK = '••••••••';

export default function Summary({ cfg }) {
  const objectLabels = [];
  if (cfg.selectedObjects?.identity) objectLabels.push('Identity');
  if (cfg.selectedObjects?.usersGroupsMembers) objectLabels.push('Users & Groups');
  if (cfg.selectedObjects?.identityGovernance) objectLabels.push('Governance');
  if (cfg.selectedObjects?.appsAppRoles) objectLabels.push('Apps');
  if (cfg.selectedObjects?.appOwners) objectLabels.push('App Owners');
  if (cfg.selectedObjects?.appPermissions) objectLabels.push('App Permissions');
  if (cfg.selectedObjects?.directoryRoles) objectLabels.push('Dir Roles');

  return (
    <div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm mb-3">
        <div><span className="text-text-muted">Tenant ID:</span> <span className="font-mono text-xs">{cfg.tenantId || '—'}</span></div>
        {cfg.authMethod === 'ManagedIdentity' ? (
          <div className="col-span-2"><span className="text-text-muted">Sign-in:</span> <span className="text-text">Managed identity</span> <span className="text-xs text-text-muted">(no secret)</span></div>
        ) : (
          <>
            <div><span className="text-text-muted">Client ID:</span> <span className="font-mono text-xs">{cfg.clientId || '—'}</span></div>
            <div><span className="text-text-muted">Secret:</span> <span className="text-text-muted">{SECRET_MASK}</span></div>
          </>
        )}
        <div>
          <span className="text-text-muted">Objects:</span>{' '}
          {objectLabels.length > 0
            ? objectLabels.map(l => <span key={l} className="inline-block mr-1 px-1.5 py-0.5 bg-info/10 text-info text-xs rounded">{l}</span>)
            : <span className="text-text-muted text-xs">none</span>
          }
        </div>
      </div>

      {cfg.identityFilter?.attribute && (
        <div className="text-xs text-text-muted mb-1">
          <span className="px-1.5 py-0.5 bg-info/10 text-info rounded">
            Identity filter: {cfg.identityFilter.attribute} {cfg.identityFilter.condition}
            {cfg.identityFilter.value && ` "${cfg.identityFilter.value}"`}
            {cfg.identityFilter.values?.length > 0 && ` ${JSON.stringify(cfg.identityFilter.values)}`}
          </span>
        </div>
      )}

      {(cfg.customUserAttributes?.length > 0 || cfg.customGroupAttributes?.length > 0 || cfg.identityAttributes?.length > 0) && (
        <div className="text-xs text-text-muted flex flex-wrap gap-1">
          {cfg.identityAttributes?.length > 0 && (
            <span className="px-1.5 py-0.5 bg-warning/10 text-warning rounded">
              +{cfg.identityAttributes.length} identity attr{cfg.identityAttributes.length > 1 ? 's' : ''}
            </span>
          )}
          {cfg.customUserAttributes?.length > 0 && (
            <span className="px-1.5 py-0.5 bg-warning/10 text-warning rounded">
              +{cfg.customUserAttributes.length} user attr{cfg.customUserAttributes.length > 1 ? 's' : ''}
            </span>
          )}
          {cfg.customGroupAttributes?.length > 0 && (
            <span className="px-1.5 py-0.5 bg-warning/10 text-warning rounded">
              +{cfg.customGroupAttributes.length} group attr{cfg.customGroupAttributes.length > 1 ? 's' : ''}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
