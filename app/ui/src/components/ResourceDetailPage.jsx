import { useCallback } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useIsDark } from '@ui/contexts/ThemeContext';
import { tagPillStyle } from '@ui/utils/colors';
import useFeatures from '@ui/hooks/useFeatures';
import { useContextOwnerScope } from '@ui/contexts/ContextOwnerScopeContext';
import ResourceActivityTab from './activity/ResourceActivityTab';
import useActivity from './activity/useActivity';
import HolderUsageTab from './usage/HolderUsageTab';
import { NO_HOLDERS, holderUsageUrl, holdersOf } from './usage/holderUsage.helpers';
import EntityDetailPage from './EntityDetailPage';
import RiskScoreSection from './RiskScoreSection';
import { RISK_FIELDS } from './RiskScoreSection.constants.js';
import DeletedBadge from './DeletedBadge';
import { buildAttributeEntries } from '@ui/utils/attributeEntries';

import { RESOURCE_TYPE_COLORS } from './ResourceDetailPage.constants.js';

const HEADER_FIELDS = ['description', 'resourceType', 'groupTypeCalculated'];
const HIDDEN_FIELDS = new Set([
  'displayName', ...HEADER_FIELDS, ...RISK_FIELDS,
  'ValidFrom', 'ValidTo', 'extendedAttributes', 'systemId', 'contextId',
]);

function parseExtendedAttributes(val) {
  if (!val) return null;
  if (typeof val === 'object' && !Array.isArray(val)) return val;
  try { return JSON.parse(val); } catch { return null; }
}

async function fetchResourceData({ entityId, authFetch }) {
  const r = await authFetch(`/api/resources/${encodeURIComponent(entityId)}`);
  if (!r.ok) {
    const r2 = await authFetch(`/api/group/${encodeURIComponent(entityId)}`);
    if (!r2.ok) throw new Error(`HTTP ${r2.status}`);
    return r2.json();
  }
  return r.json();
}

function getResourceAttributeEntries(data) {
  const extAttrs = parseExtendedAttributes(data.attributes.extendedAttributes);
  return buildAttributeEntries(data.attributes, extAttrs, HIDDEN_FIELDS);
}

function getResourceRootExtras(data) {
  return { contextId: data.attributes?.contextId, recent: null, owners: data.owners };
}

// How we know who the owner is, said on hover. The API resolves it
// (lib/resourceOwners.js): the ownership link, else the owner the source names.
const OWNER_HINTS = {
  link: 'Owner in the source system',
  reference: 'Named as owner by the source system, matched to this account',
  source: 'Named as owner by the source system; no account we hold matches',
};

// The owner(s) of the resource, in the header: an account we hold opens its
// page, a name only the source knows is shown as text.
function ResourceOwners({ owners, onOpenDetail }) {
  if (!owners?.length) return null;
  return (
    <p className="text-sm text-gray-600 dark:text-gray-400 mt-2">
      <span className="font-medium text-gray-700 dark:text-gray-300">{owners.length > 1 ? 'Owners' : 'Owner'}:</span>{' '}
      {owners.map((owner, i) => (
        <span key={owner.principalId || `source:${owner.displayName}`}>
          {i > 0 && ', '}
          {owner.principalId ? (
            <button type="button" title={OWNER_HINTS[owner.via]}
              onClick={() => onOpenDetail?.('user', owner.principalId, owner.displayName)}
              className="text-blue-600 dark:text-blue-400 hover:underline">
              {owner.displayName || owner.principalId}
            </button>
          ) : (
            <span title={OWNER_HINTS.source}>{owner.displayName}</span>
          )}
        </span>
      ))}
    </p>
  );
}

function ResourceHeader({ data, onOpenDetail }) {
  const isDark = useIsDark();
  const { attributes, tags } = data;
  const resourceType = attributes.resourceType || attributes.groupTypeCalculated || '';
  const typeBadgeClass = RESOURCE_TYPE_COLORS[resourceType] || 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300';
  return (
    <>
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 flex items-center justify-center text-lg font-bold">R</div>
        <div>
          <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">{attributes.displayName}</h2>
          <div className="flex items-center gap-2 mt-0.5">
            {resourceType && (
              <span className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${typeBadgeClass}`}>{resourceType}</span>
            )}
            {attributes.deletedAt && <DeletedBadge at={attributes.deletedAt} label="Deleted in source" />}
            {attributes.systemId && (
              <span className="text-xs text-gray-600 dark:text-gray-500">System: {attributes.systemId}</span>
            )}
          </div>
        </div>
      </div>
      {attributes.description && (
        <p className="text-sm text-gray-600 dark:text-gray-400 mt-2 max-w-2xl">{attributes.description}</p>
      )}
      <ResourceOwners owners={data.owners} onOpenDetail={onOpenDetail} />
      {tags?.length > 0 && (
        <div className="flex gap-1.5 mt-2">
          {tags.map(t => (
            <span key={t.id} className="inline-block px-2 py-0.5 rounded-full text-xs font-medium border"
              style={tagPillStyle(t.color, isDark)}>
              {t.name}
            </span>
          ))}
        </div>
      )}
    </>
  );
}

// The tabs this page adds to the shared ones.
function customTab(key, { resourceId, authFetch, onOpenDetail, holderUsage }) {
  if (key === 'activity') return <ResourceActivityTab resourceId={resourceId} authFetch={authFetch} onOpenDetail={onOpenDetail} />;
  if (key === 'use') return <HolderUsageTab data={holderUsage} onOpenDetail={onOpenDetail} />;
  return null;
}

export default function ResourceDetailPage({ resourceId, cachedData, onCacheData, onClose, onOpenDetail }) {
  const { authFetch } = useAuth();
  const features = useFeatures();
  const ownerScope = useContextOwnerScope();

  // Who holds access here and whether they use it. Asked with the page, not with the
  // tab: the tab is only offered where there is such a list (a permission, or a place
  // permissions are set on), and that is what the answer says.
  const holderUsage = useActivity(authFetch, holderUsageUrl(resourceId), NO_HOLDERS);
  const holderCount = holdersOf(holderUsage).length;

  const getTabs = useCallback((data, entries) => [
    { key: 'attributes', label: 'Attributes', count: entries.length },
    { key: 'relationships', label: 'Relationships' },
    holderCount > 0 && { key: 'use', label: 'Use of access', count: holderCount },
    // Not for a context owner: who did what here is not theirs to read (the API refuses it).
    !ownerScope && { key: 'activity', label: 'Activity' },
    { key: 'timeline', label: 'Timeline' },
    { key: 'diff', label: 'Diff' },
    (features.riskScoring && data.attributes.riskScore != null) && { key: 'risk', label: 'Risk' },
  ], [features, ownerScope, holderCount]);

  return (
    <EntityDetailPage
      entityKind="resource"
      entityId={resourceId}
      authFetch={authFetch}
      fetchData={fetchResourceData}
      cachedData={cachedData}
      onCacheData={onCacheData}
      getGraphRootExtras={getResourceRootExtras}
      graphCenterLabel="Resource"
      getTabs={getTabs}
      getAttributeEntries={getResourceAttributeEntries}
      renderHeader={(data) => <ResourceHeader data={data} onOpenDetail={onOpenDetail} />}
      renderRisk={(data) => (
        <RiskScoreSection attributes={data.attributes} entityType="group" entityId={resourceId} authFetch={authFetch} />
      )}
      renderCustomTab={(key) => customTab(key, { resourceId, authFetch, onOpenDetail, holderUsage })}
      entityLabel="resource"
      onClose={onClose}
      onOpenDetail={onOpenDetail}
    />
  );
}
