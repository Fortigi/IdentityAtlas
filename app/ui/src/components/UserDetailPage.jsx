import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import useFeatures from '@ui/hooks/useFeatures';
import EntityDetailPage from './EntityDetailPage';
import InterviewMentions from './contexts/interviews/InterviewMentions';
import RiskScoreSection from './RiskScoreSection';
import { RISK_FIELDS } from './RiskScoreSection.constants.js';
import DeletedBadge from './DeletedBadge';
import UserActivitySection from './UserActivitySection';
import { buildAttributeEntries } from '@ui/utils/attributeEntries';
import { formatDate } from '@ui/utils/formatters';
import { useIsDark } from '@ui/contexts/ThemeContext';
import { tagPillStyle } from '@ui/utils/colors';
import { principalTypeClass } from '@ui/utils/principalTypeStyles';
import Button from './ui/Button';
import { Avatar } from './DepartmentBadges';

const HEADER_FIELDS = ['userPrincipalName', 'email', 'department', 'jobTitle', 'companyName'];
const HIDDEN_FIELDS = new Set([
  'displayName', ...HEADER_FIELDS, ...RISK_FIELDS,
  'ValidFrom', 'ValidTo', 'extendedAttributes', 'extendedAttributesParsed',
  'managerId', 'contextId',
  // Shown as the header avatar; as an attribute row it would print a
  // multi-kilobyte data URI.
  'photoDataUri', 'photoContentType', 'photoFetchedAt',
]);

async function fetchUserData({ entityId, authFetch }) {
  const r = await authFetch(`/api/user/${encodeURIComponent(entityId)}`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

function getUserAttributeEntries(data) {
  return buildAttributeEntries(data.attributes, data.attributes.extendedAttributesParsed, HIDDEN_FIELDS);
}

// Opens the Compare tab with this user, to pick one or two more to set beside it.
function CompareButton({ userId, onOpenDetail }) {
  if (!onOpenDetail) return null;
  // `segment` is the scale step whose box this button already had (px-2.5 py-1
  // at the 12px step); it carries no corner of its own, so the corner comes
  // through `className` — this one is not inside a segmented control.
  return (
    <Button variant="secondary" size="segment" className="ml-auto self-start rounded"
      onClick={() => onOpenDetail('compare', userId)}>
      Compare with…
    </Button>
  );
}

function UserHeader({ data, userId, onOpenDetail }) {
  const isDark = useIsDark();
  const { attributes, tags, lastActivity } = data;
  const typeClass = principalTypeClass(attributes.principalType);
  return (
    <>
      <div className="flex items-center gap-3">
        <Avatar
          name={attributes.displayName}
          tier={attributes.riskTier}
          photo={attributes.photoDataUri}
          size="w-10 h-10"
        />
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-semibold text-text">{attributes.displayName}</h2>
            {attributes.principalType && (
              <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium border ${typeClass}`}>
                {attributes.principalType}
              </span>
            )}
            {attributes.deletedAt && <DeletedBadge at={attributes.deletedAt} label="Deleted in source" />}
          </div>
          <p className="text-sm text-text-muted">{attributes.userPrincipalName || attributes.email}</p>
          {(attributes.systemDisplayName || attributes.systemId) && (
            <p className="text-xs text-text-muted">System: {attributes.systemDisplayName || attributes.systemId}</p>
          )}
        </div>
        <CompareButton userId={userId} onOpenDetail={onOpenDetail} />
      </div>
      <div className="flex items-center gap-4 mt-2 text-sm text-text-muted">
        {attributes.jobTitle && <span>{attributes.jobTitle}</span>}
        {attributes.department && <span className="text-text-muted">|</span>}
        {attributes.department && <span>{attributes.department}</span>}
        {attributes.companyName && <span className="text-text-muted">|</span>}
        {attributes.companyName && <span>{attributes.companyName}</span>}
      </div>
      {lastActivity?.lastActivityDateTime && (
        <div className="flex items-center gap-1.5 mt-1 text-xs text-text-muted">
          <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span>Last sign-in: {formatDate(lastActivity.lastActivityDateTime)}</span>
        </div>
      )}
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

export default function UserDetailPage({ userId, cachedData, onCacheData, onClose, onOpenDetail }) {
  const { authFetch } = useAuth();
  const features = useFeatures();
  const [identityInfo, setIdentityInfo] = useState(undefined);
  const [manager, setManager] = useState(null);

  useEffect(() => {
    let cancelled = false;
    authFetch(`/api/identities/by-user/${encodeURIComponent(userId)}`)
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (!cancelled) setIdentityInfo(d?.identity ? d : null); })
      .catch(() => { if (!cancelled) setIdentityInfo(null); });
    return () => { cancelled = true; };
  }, [userId, authFetch]);

  useEffect(() => {
    let cancelled = false;
    authFetch(`/api/org-chart/user/${encodeURIComponent(userId)}/manager`)
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (!cancelled && d?.manager) setManager(d.manager); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [userId, authFetch]);

  const getGraphRootExtras = useCallback((data) => ({
    manager,
    identityInfo,
    // The agent's enterprise-app Resource (same id) — powers the "Linked
    // Resource" relations node so its Principal and Resource views cross-link.
    linkedResource: data?.linkedResource,
    contextId: data?.attributes?.contextId,
    recent: null,
  }), [manager, identityInfo]);

  const getTabs = useCallback((data, entries) => [
    { key: 'attributes', label: 'Attributes', count: entries.length },
    { key: 'relationships', label: 'Relationships' },
    { key: 'timeline', label: 'Timeline' },
    { key: 'diff', label: 'Diff' },
    (features.riskScoring && data.attributes.riskScore != null) && { key: 'risk', label: 'Risk' },
  ], [features]);

  return (
    <EntityDetailPage
      entityKind="user"
      entityId={userId}
      authFetch={authFetch}
      fetchData={fetchUserData}
      cachedData={cachedData}
      onCacheData={onCacheData}
      getGraphRootExtras={getGraphRootExtras}
      graphCenterLabel="User"
      getTabs={getTabs}
      getAttributeEntries={getUserAttributeEntries}
      renderHeader={(data) => <UserHeader data={data} userId={userId} onOpenDetail={onOpenDetail} />}
      renderAttributesExtra={() => (
        <>
          <UserActivitySection userId={userId} authFetch={authFetch} onOpenDetail={onOpenDetail} />
          <InterviewMentions holder={{ principalId: userId }} onOpenDetail={onOpenDetail} />
        </>
      )}
      renderRisk={(data) => (
        <RiskScoreSection attributes={data.attributes} entityType="user" entityId={userId} authFetch={authFetch} />
      )}
      entityLabel="user"
      onClose={onClose}
      onOpenDetail={onOpenDetail}
    />
  );
}
