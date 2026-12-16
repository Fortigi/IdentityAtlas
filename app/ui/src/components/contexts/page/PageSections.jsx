import { useState } from 'react';
import useTimeline from '@ui/hooks/useTimeline';
import EntityTimeline from '@ui/components/EntityTimeline';
import EntityDiff from '@ui/components/EntityDiff';
import AccessGraphView from '@ui/components/accessGraph/AccessGraphView';
import { useFeatureFlags } from '@ui/contexts/FeaturesContext';
import RiskScoreSection from '@ui/components/RiskScoreSection';
import FoldSection from '@ui/components/contexts/FoldSection';
import ContextResourceLinks from '@ui/components/links/ContextResourceLinks';
import ContextMovers from '@ui/components/movers/ContextMovers';
import ContextReevaluation from '@ui/components/reevaluation/ContextReevaluation';
import { isPeopleTree } from '@ui/components/adjustTree/adjustTree.helpers';

// The sections every context page ends with, for the analyst: the Timeline
// (what changed, read only once it is opened), the Diff (the context compared
// with an earlier moment, read only once opened) and the Risk score (when the
// feature is on and the context has one). All start folded.

// The unit's timeline says what happened in words (people joined and left,
// roles, the tree, the members' own changes, what the sources decided), with a
// People / Roles / Structure / Knowledge filter and bursts folded.
export function TimelineSection({ contextId, authFetch, onOpenDetail }) {
  const [open, setOpen] = useState(false);
  const [sinceDays, setSinceDays] = useState(90);
  const timeline = useTimeline('context', contextId, authFetch, { sinceDays, enabled: open });
  return (
    <FoldSection title="Timeline" testId="timeline" summary="Who joined and left, roles, the tree, and who decided what" open={open} onOpenChange={setOpen}>
      <EntityTimeline events={timeline.events} loading={timeline.loading} sinceDays={sinceDays} onSinceDaysChange={setSinceDays}
        onOpenDetail={onOpenDetail} />
    </FoldSection>
  );
}

// The context at the centre of the access graph (behind the accessGraph flag):
// its members, sub-units and who answers for it on the left, its parent on the
// right. Opened by default; the graph is read when the section is open.
export function AccessGraphSection({ contextId, name, authFetch, onOpenDetail }) {
  if (useFeatureFlags().accessGraph !== true) return null;
  return (
    <FoldSection title="Access graph" testId="access-graph" summary="Its members, sub-units and who answers for it" defaultOpen>
      <AccessGraphView entityKind="context" entityId={contextId} entityName={name} authFetch={authFetch} onOpenDetail={onOpenDetail} />
    </FoldSection>
  );
}

// What belongs to a unit of people: the resources its members hold far more
// often than the rest of its tree, each with a link strength. Only a context of
// persons or accounts has it; compared on opening (FoldSection renders its body
// only while open).
export function TypicalAccessSection({ contextId, targetType, authFetch, onOpenDetail }) {
  if (!isPeopleTree(targetType)) return null;
  return (
    <FoldSection title="Typical access" testId="typical-access" summary="What its members hold far more often than the rest of the tree">
      <ContextResourceLinks contextId={contextId} authFetch={authFetch} onOpenDetail={onOpenDetail} />
    </FoldSection>
  );
}

// Who joined and left a unit of persons, and what they gained and lost after: the
// timing signal. Read on opening. Persons only: the employment history is a person's.
export function MoversSection({ contextId, targetType, authFetch, onOpenDetail }) {
  if (targetType !== 'Identity') return null;
  return (
    <FoldSection title="Movers" testId="movers" summary="Who joined and left, and what they gained and lost after">
      <ContextMovers contextId={contextId} authFetch={authFetch} onOpenDetail={onOpenDetail} />
    </FoldSection>
  );
}

// What people who left a unit of persons still hold of its own: the re-evaluation
// flags. Read on opening. Persons only: who left comes from the employment history.
export function ReevaluationSection({ contextId, targetType, authFetch, onOpenDetail }) {
  if (targetType !== 'Identity') return null;
  return (
    <FoldSection title="Access to re-evaluate" testId="reevaluation" summary="What people who left still hold that belongs to this unit">
      <ContextReevaluation contextId={contextId} authFetch={authFetch} onOpenDetail={onOpenDetail} />
    </FoldSection>
  );
}

// FoldSection renders its body only while open, so the diff is fetched on opening.
export function DiffSection({ contextId, authFetch, onOpenDetail }) {
  return (
    <FoldSection title="Diff" testId="diff" summary="Compare with an earlier moment">
      <EntityDiff entityKind="context" entityId={contextId} authFetch={authFetch} onOpenDetail={onOpenDetail} />
    </FoldSection>
  );
}

export function RiskSection({ contextId, riskData, authFetch }) {
  if (!riskData) return null;
  return (
    <FoldSection title="Risk" testId="risk" summary={riskData.riskTier ? `${riskData.riskTier} · ${riskData.riskScore}` : String(riskData.riskScore)}>
      <RiskScoreSection attributes={riskData} entityType="contexts" entityId={contextId} authFetch={authFetch} />
    </FoldSection>
  );
}
