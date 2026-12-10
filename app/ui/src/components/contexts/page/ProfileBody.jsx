import { useState } from 'react';
import { useContextClaims } from '@ui/components/contexts/interviews/claimsContext';
import { openContradictions, isPersonContradiction } from '@ui/components/contexts/interviews/contradiction.helpers';
import { proposedClaims } from '@ui/components/contexts/interviews/claims.helpers';
import WhatWeKnow from '@ui/components/contexts/interviews/WhatWeKnow';
import ProposedRolesSection from './ProposedRolesSection';
import ReviewDrawer from '@ui/components/contexts/interviews/ReviewDrawer';
import SourcesSection from '@ui/components/contexts/interviews/SourcesSection';
import ChangeRequestsPanel from '@ui/components/contexts/changeRequests/ChangeRequestsPanel';
import { useChangeRequests } from '@ui/components/contexts/changeRequests/useChangeRequests';
import PeopleSection from '@ui/components/contexts/people/PeopleSection';
import AttentionLine from '@ui/components/contexts/AttentionLine';
import { SubUnitsList, MembersPanel } from '@ui/components/ContextRelationshipsTab';
import { useOrgKnowledge } from '@ui/hooks/useOrgKnowledge';
import UnitTeamPeople from '@ui/components/contextOwner/UnitTeamPeople';
import ProjectAccess from '@ui/components/contextOwner/ProjectAccess';

// ─── The body of a unit's or an application's page ───────────────────────
// In reading order: the analyst's attention line, People, the members as their
// source lists them when they are not people (an application's resources), What
// we know (the unit itself), Sources, Change requests, Sub-units. The Timeline and
// Risk follow (the page adds them). What we know, Sources and Change requests
// start folded to one line; the attention line opens the one its work is in and
// scrolls to it. A reader (business view, context owner) gets People, What we
// know and the sub-units: no attention line, no sources, no review. With
// organisation knowledge off (useOrgKnowledge) there are no claims, and the
// unit's own facts (description, variants, More details) are headed "Details"
// instead of "What we know".

const PEOPLE_TARGETS = new Set(['Principal', 'Identity']);

function scrollTo(id) {
  requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }));
}

// A unit of people opens on the team overview, for every reader, with the People
// list folded under it. A project or programme (unitFamily 'work', set by the
// API) opens on what its people hold of its own resources instead, with the list
// folded under it too; without a resource half it falls back to the team overview.
function UnitPeople({ contextId, work, onOpenDetail, opened, setOpened, children }) {
  const onOpenChange = (v) => setOpened(o => ({ ...o, people: v }));
  const team = <UnitTeamPeople contextId={contextId} onOpenDetail={onOpenDetail} open={!!opened} onOpenChange={onOpenChange}>{children}</UnitTeamPeople>;
  if (!work) return team;
  return (
    <ProjectAccess contextId={contextId} onOpenDetail={onOpenDetail} fallback={team} open={!!opened} onOpenChange={onOpenChange}>
      {children}
    </ProjectAccess>
  );
}

export default function ProfileBody({ contextId, attrs, profile, subContexts, analyst, membersEditable, openEntity, openContext, peopleVersion, onMembersChanged, members, proposals, onOpenRole }) {
  const ctx = useContextClaims();
  const knowledge = useOrgKnowledge();
  const [peopleFilter, setPeopleFilter] = useState('current');
  const [opened, setOpened] = useState({});
  const [reviewing, setReviewing] = useState(false);
  const requests = useChangeRequests(contextId, { enabled: analyst });
  const ids = { people: `people-${contextId}`, know: `what-we-know-${contextId}`, sources: `sources-${contextId}`, changes: `change-requests-${contextId}` };
  const openSection = (key) => { setOpened(o => ({ ...o, [key]: true })); scrollTo(ids[key]); };
  const fold = (key) => ({ open: !!opened[key], onOpenChange: (v) => setOpened(o => ({ ...o, [key]: v })) });

  const open = openContradictions(ctx?.contradictions);
  function decide() {
    if (open.some(isPersonContradiction)) { setPeopleFilter('decide'); openSection('people'); } else openSection('know');
  }
  const peopleMembers = PEOPLE_TARGETS.has(attrs.targetType);
  const people = (
    <PeopleSection id={ids.people} attrs={attrs} filter={peopleFilter} onFilterChange={setPeopleFilter} version={peopleVersion}
      canEditMembers={peopleMembers && membersEditable} onOpenDetail={openEntity} onMembersChanged={onMembersChanged} hideWhenEmpty={!peopleMembers} />
  );
  const unitOfPeople = peopleMembers && attrs.contextCategory === 'OrganizationalUnit';

  return (
    <>
      {analyst && (
        <AttentionLine toDecide={open.length} toReview={proposedClaims(ctx?.claims).length} toCorrect={requests.open.length}
          onDecide={decide} onReview={() => setReviewing(true)} onCorrect={() => openSection('changes')} />
      )}
      {unitOfPeople
        ? <UnitPeople contextId={contextId} work={attrs.unitFamily === 'work'} onOpenDetail={openEntity} opened={opened.people} setOpened={setOpened}>{people}</UnitPeople>
        : people}
      {!peopleMembers && <MembersPanel {...members} title={profile.membersLabel} />}
      <WhatWeKnow id={ids.know} title={knowledge ? 'What we know' : 'Details'} attrs={attrs} analyst={analyst} {...fold('know')} />
      {onOpenRole && <ProposedRolesSection id={`proposed-roles-${contextId}`} contextId={contextId} list={proposals} onOpenRole={onOpenRole} />}
      {analyst && <SourcesSection id={ids.sources} contextId={contextId} {...fold('sources')} />}
      {analyst && <ChangeRequestsPanel id={ids.changes} requests={requests} {...fold('changes')} />}
      {subContexts.length > 0 && <SubUnitsList subContexts={subContexts} attrs={attrs} openContext={openContext} />}
      {reviewing && <ReviewDrawer onClose={() => setReviewing(false)} />}
    </>
  );
}
