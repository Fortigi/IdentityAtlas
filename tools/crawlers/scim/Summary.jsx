const SECRET_MASK = '••••••••';

const OBJECT_LABELS = [
  ['users', 'Users'],
  ['groups', 'Groups'],
  ['groupMembers', 'Members'],
];

const TYPE_DEFAULT = 'SCIM';

/**
 * The system name this crawler will actually register, mirroring the run's own
 * rule (tools/crawlers/shared/Get-CrawlerSystemName.ps1): explicit override ▸
 * crawler name ▸ type default. A stored override that is an exact copy of the
 * type default is a pre-#1207 leftover and counts as unset — without that the
 * card would keep showing "SCIM" for a name the run no longer uses (#1240).
 */
export function resolveSystemName(cfg, config) {
  const override = (cfg?.systemName || '').trim();
  if (override && override !== TYPE_DEFAULT) return override;
  return (config?.displayName || '').trim() || TYPE_DEFAULT;
}

export default function Summary({ cfg, config }) {
  const objects = OBJECT_LABELS.filter(([key]) => cfg.selectedObjects?.[key]).map(([, label]) => label);
  const userAttrs = cfg.selectedAttributes?.user?.length || 0;
  const groupAttrs = cfg.selectedAttributes?.group?.length || 0;
  const mappedTypes = (cfg.userTypeMapping || []).filter(m => m.userType).length;

  return (
    <div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm mb-3">
        <div className="col-span-2">
          <span className="text-text-muted">Endpoint:</span>{' '}
          <span className="font-mono text-xs">{cfg.baseUrl || '—'}</span>
        </div>
        <div><span className="text-text-muted">Auth:</span> <span className="text-text">{cfg.authMethod || '—'}</span></div>
        <div><span className="text-text-muted">Secret:</span> <span className="text-text-muted">{SECRET_MASK}</span></div>
        <div><span className="text-text-muted">System:</span> <span className="text-text">{resolveSystemName(cfg, config)}</span></div>
        <div><span className="text-text-muted">Page size:</span> <span className="text-text">{cfg.pageSize || 100}</span></div>
        <div className="col-span-2">
          <span className="text-text-muted">Objects:</span>{' '}
          {objects.length > 0
            ? objects.map(l => <span key={l} className="inline-block mr-1 px-1.5 py-0.5 bg-info/10 text-info text-xs rounded">{l}</span>)
            : <span className="text-text-muted text-xs">none</span>}
        </div>
      </div>

      {(userAttrs > 0 || groupAttrs > 0 || mappedTypes > 0) && (
        <div className="text-xs text-text-muted flex flex-wrap gap-1">
          {userAttrs > 0 && (
            <span className="px-1.5 py-0.5 bg-warning/10 text-warning rounded">
              +{userAttrs} user attr{userAttrs > 1 ? 's' : ''}
            </span>
          )}
          {groupAttrs > 0 && (
            <span className="px-1.5 py-0.5 bg-warning/10 text-warning rounded">
              +{groupAttrs} group attr{groupAttrs > 1 ? 's' : ''}
            </span>
          )}
          {mappedTypes > 0 && (
            <span className="px-1.5 py-0.5 bg-info/10 text-info rounded">
              {mappedTypes} user-type rule{mappedTypes > 1 ? 's' : ''}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
