import { useDialog } from '@ui/components/dialogContext';
import { frequencies, impactSummary, roleDelta } from './workbench.model';
import { IMPACT } from './workbench.cells';
import { activeDraft } from './useWorkbench';
import { BusinessRoleBadge } from '@ui/components/matrix/MatrixBadges';
import Badge from '@ui/components/ui/Badge';
import Button from '@ui/components/ui/Button';
import { inputClass } from '@ui/components/ui/inputStyles';
import RoleRuleEditor, { KindPicker } from './RoleRuleEditor';
import { roleProblems, roleNotes } from './workbench.rule';

// ─── The proposed roles ──────────────────────────────────────────────────
// The session's proposed roles, each a Draft column in the role band in its own
// colour: the list at the top picks the one to edit (so does its band header);
// "New candidate role" starts another; "Update an existing role" starts one from
// a role the unit holds (what it Contains and who holds it — the role itself is
// never changed). The active one is edited here — members and entitlements chosen
// separately — entitlements only as the analyst selects them in the grid (the
// list shows how many members hold each) — its impact, and it can be removed when
// it is not right. An existing role clicked in the band shows here read-only, with
// "Propose update". Saved only with the investigation (Save in the strip above;
// saveLabel says which state it is in).

export default function CandidatePanel({
  draft, dispatch, data, cellIndex, cellsByResource, peopleByKey, columnsById, roles = [], color = () => undefined,
  candidate = null, unitName = '', onUseAsRule = () => {}, saveLabel = 'Draft · not saved',
  // Optional: the actions at the end of the role (a screen that saves passes "Save role" here).
  roleActions = null,
  // Optional: the resources the permission filters show — the impact counts only those.
  visible = null,
}) {
  const existing = data.columns.filter(c => c.isRole);
  const colorOf = (id) => { const r = roles.find(x => x.id === id); return r ? color(r.idx) : undefined; };
  // How many hold a proposed role: its band role's holders (computed from its rule), else those chosen by hand.
  const countOf = (d) => roles.find(r => r.id === d.id)?.holders.size ?? d.members.size;
  const viewed = draft.viewRoleId ? columnsById.get(draft.viewRoleId) : null;
  // The page passes the active role with its members resolved (by rule, or by hand).
  const active = candidate ?? activeDraft(draft);
  return (
    <aside aria-label="Candidate role" className="space-y-3 rounded-lg border border-border bg-surface p-4 text-sm">
      <DraftList draft={draft} dispatch={dispatch} existing={existing} cellsByResource={cellsByResource} colorOf={colorOf} countOf={countOf} saveLabel={saveLabel} />
      {viewed && <ExistingRole role={viewed} dispatch={dispatch} cellsByResource={cellsByResource} peopleByKey={peopleByKey} columnsById={columnsById} color={colorOf(viewed.id)} />}
      {!viewed && active.id && (
        <DraftEditor candidate={active} draft={draft} dispatch={dispatch} data={data} cellIndex={cellIndex} peopleByKey={peopleByKey}
          columnsById={columnsById} draftColor={colorOf(active.id) ?? color(roles.length)}
          rule={{ unitName, accountable: data.unit?.accountable ?? null, onUseAsRule }} roleActions={roleActions} visible={visible} />
      )}
      {!viewed && !active.id && (
        <p className="text-xs text-text-muted">No proposed role yet. Filter or select people and cells, then <span className="font-medium">Add to candidate</span> — or start one here.</p>
      )}
      <Button variant="ghostDanger" size="sm" onClick={() => dispatch({ type: 'reset' })}>Reset everything (selection, marks and all proposed roles)</Button>
    </aside>
  );
}

// What the role still needs (blocks a save) and what is worth knowing (does not), above its actions.
function RoleChecks({ candidate, children }) {
  const problems = roleProblems(candidate);
  const notes = roleNotes(candidate);
  return (
    <div className="space-y-1 border-t border-border pt-2">
      {problems.length > 0 && (
        <ul aria-label="Before saving" className="list-disc pl-4 text-xs text-danger">{problems.map(p => <li key={p}>{p}</li>)}</ul>
      )}
      {notes.map(n => <p key={n} className="text-xs text-text-muted">{n}</p>)}
      {children}
    </div>
  );
}

function ColorSwatch({ color }) {
  return <span aria-hidden="true" className="inline-block h-3 w-3 shrink-0 rounded-sm border border-border" style={{ backgroundColor: color }} />;
}

function DraftList({ draft, dispatch, existing, cellsByResource, colorOf, countOf, saveLabel }) {
  const startFrom = (id) => {
    const role = existing.find(r => r.id === id);
    if (role) dispatch({ type: 'fromRole', role, cellsByResource });
  };
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Proposed roles</h3>
        <Badge variant="warning" className="uppercase tracking-wide">{saveLabel}</Badge>
      </div>
      <ul aria-label="Proposed roles" className="mt-1 space-y-0.5">
        {draft.drafts.map(d => (
          <li key={d.id}>
            <button type="button" onClick={() => dispatch({ type: 'selectDraft', id: d.id })} aria-current={d.id === draft.activeId && !draft.viewRoleId ? 'true' : undefined}
              className={`flex w-full items-center gap-2 rounded px-1 py-0.5 text-left text-xs ${d.id === draft.activeId && !draft.viewRoleId ? 'bg-info/10 font-medium text-info' : 'text-text hover:bg-surface-raised'}`}>
              <ColorSwatch color={colorOf(d.id)} />
              <span className="truncate">{d.name || 'Unnamed'}</span>
              <span className="ml-auto shrink-0 text-text-muted" title="people · entitlements">{countOf(d)} · {d.entitlements.size}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => dispatch({ type: 'newCandidate' })}>New candidate role</Button>
        {existing.length > 0 && (
          <select value="" onChange={e => startFrom(e.target.value)} aria-label="Update an existing role"
            className={inputClass('sm', 'min-w-0 flex-1')}>
            <option value="">Update an existing role…</option>
            {existing.map(r => <option key={r.id} value={r.id}>{r.displayName} ({r.holders})</option>)}
          </select>
        )}
      </div>
    </div>
  );
}

// An existing business role, read-only: who holds it here and what it Contains.
function ExistingRole({ role, dispatch, cellsByResource, peopleByKey, columnsById, color }) {
  const holders = (cellsByResource.get(role.id) || []).map(c => peopleByKey.get(c.person)?.displayName ?? c.person);
  return (
    <section aria-label="Existing business role" className="space-y-2 border-t border-border pt-2">
      <div className="flex items-center gap-2">
        <ColorSwatch color={color} /><BusinessRoleBadge />
        <h3 className="min-w-0 truncate font-semibold text-text">{role.displayName}</h3>
      </div>
      <p className="text-2xs text-text-muted">Business role from the source · read-only here</p>
      <Section title={`Held here by (${holders.length})`} empty="Nobody in this unit holds it.">
        {holders.map(n => <span key={n} className="rounded-full bg-surface-raised px-2 py-0.5 text-xs text-text">{n}</span>)}
      </Section>
      <Section title={`Contains (${role.contains.length})`} empty="It contains nothing." list>
        {role.contains.map(id => <li key={id} className="py-0.5 text-xs text-text">{columnsById.get(id)?.displayName ?? 'Not held in this unit'}</li>)}
      </Section>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => dispatch({ type: 'fromRole', role, cellsByResource })}>Propose update</Button>
        <Button variant="ghost" size="sm" onClick={() => dispatch({ type: 'closeRole' })}>Close</Button>
      </div>
    </section>
  );
}

// The members list's title: how they were chosen.
function membersTitle(candidate) {
  const n = candidate.members.size;
  if (candidate.kind === 'requestable') return `Expected initial holders (${n})`;
  if (candidate.kind === 'rule' && candidate.rule) return `Members by rule (${n})`;
  return `Members chosen by hand (${n})`;
}

function DraftEditor({ candidate, draft, dispatch, data, cellIndex, peopleByKey, columnsById, draftColor, rule, roleActions, visible }) {
  const dialog = useDialog();
  const baseRole = candidate.baseBusinessRoleId ? columnsById.get(candidate.baseBusinessRoleId) : null;
  const impact = impactSummary(candidate, data.people, cellIndex, draft.marks, visible);
  const share = new Map(frequencies(candidate.members, data.columns, cellIndex).map(f => [f.resourceId, f]));
  const n = candidate.members.size;
  const remove = async () => {
    const ok = await dialog.confirm({
      title: 'Remove proposed role',
      message: `Remove the proposed role “${candidate.name || 'Unnamed'}”? Its column and colours go; nothing else changes.`,
      confirmLabel: 'Remove', danger: true,
    });
    if (ok) dispatch({ type: 'removeDraft', id: candidate.id });
  };
  return (
    <section aria-label="Proposed role" className="space-y-3 border-t border-border pt-2">
      <div className="flex items-center gap-2">
        <ColorSwatch color={draftColor} />
        <h3 className="font-semibold text-text">{baseRole ? 'Proposed update to a role' : 'Candidate role'}</h3>
      </div>
      <label className="block">
        <span className="text-xs text-text-muted">Name</span>
        <input value={candidate.name} onChange={e => dispatch({ type: 'edit', field: 'name', value: e.target.value })} placeholder="e.g. Claims handler — motor"
          className={inputClass('md', 'mt-0.5 w-full')} />
      </label>

      {candidate.kind
        ? <RoleRuleEditor candidate={candidate} dispatch={dispatch} unitName={rule.unitName} accountable={rule.accountable} people={data.people}
            peopleByKey={peopleByKey} onUseAsRule={rule.onUseAsRule} />
        : <KindPicker onPick={(kind) => dispatch({ type: 'setKind', kind })} suggested={baseRole?.policyKind} />}

      <Section title={membersTitle(candidate)} empty="Select people in the grid, then Add to candidate or Members only — or give it a rule.">
        {[...candidate.members].map(k => (
          <Pill key={k} label={peopleByKey.get(k)?.displayName ?? k} onRemove={() => dispatch({ type: 'removeMember', person: k })} />
        ))}
      </Section>

      <Section title={`Entitlements (${candidate.entitlements.size})`} empty="Select cells, a range or a column header in the grid, then Add to candidate." list>
        {[...candidate.entitlements].map(id => {
          const col = columnsById.get(id);
          const f = share.get(id);
          return (
            <li key={id} className="flex items-center justify-between gap-2 py-0.5">
              <span className="min-w-0 truncate text-text" title={col ? [col.displayName, col.systemName].filter(Boolean).join(' · ') : id}>
                {col?.isRole && <span className="mr-1"><BusinessRoleBadge /></span>}
                {col?.displayName ?? 'Not held in this unit'}
              </span>
              <span className="shrink-0 text-xs text-text-muted">{n ? `${f?.held ?? 0}/${n}` : ''}</span>
              <Button variant="quietDanger" size="glyph" className="shrink-0" onClick={() => dispatch({ type: 'removeEntitlement', resourceId: id })} ariaLabel={`Remove ${col?.displayName ?? id}`}>✕</Button>
            </li>
          );
        })}
      </Section>

      {baseRole && <RoleDelta delta={roleDelta(candidate, baseRole)} columnsById={columnsById} />}
      <ImpactBlock impact={impact} peopleByKey={peopleByKey} dispatch={dispatch} draftColor={draftColor} />
      <p className="text-2xs leading-snug text-text-muted">
        Nothing here changes access or is saved. “Outside the candidate” is not a removal: the person may keep it through
        other grants, and removing access is not modelled yet — its impact is unknown.
      </p>
      {roleActions && <RoleChecks candidate={candidate}>{roleActions({ candidate, problems: roleProblems(candidate) })}</RoleChecks>}
      <Button variant="danger" size="sm" onClick={remove}>Remove this proposed role</Button>
    </section>
  );
}
function Section({ title, empty, list = false, children }) {
  const items = Array.isArray(children) ? children : [children];
  const has = items.filter(Boolean).length > 0;
  return (
    <div>
      <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">{title}</h4>
      {!has && <p className="mt-0.5 text-xs text-text-muted">{empty}</p>}
      {has && (list
        ? <ul className="mt-1 max-h-48 overflow-auto">{children}</ul>
        : <div className="mt-1 flex max-h-32 flex-wrap gap-1 overflow-auto">{children}</div>)}
    </div>
  );
}

function Pill({ label, onRemove }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-xs text-success">
      {label}
      <Button variant="quietDanger" size="glyph" onClick={onRemove} ariaLabel={`Remove ${label}`}>✕</Button>
    </span>
  );
}

function RoleDelta({ delta, columnsById }) {
  const name = (id) => columnsById.get(id)?.displayName ?? 'not held in this unit';
  return (
    <div className="rounded border border-border p-2 text-xs">
      <div className="font-semibold text-text">Compared with the role today</div>
      <div className="mt-0.5 text-text">Adds: {delta.added.length ? delta.added.map(name).join(', ') : 'nothing'}</div>
      <div className="text-text">Leaves out of the role: {delta.leftOut.length ? delta.leftOut.map(name).join(', ') : 'nothing'}</div>
      {delta.leftOut.length > 0 && <div className="mt-0.5 text-text-muted">Holders may keep these through other grants — impact unknown.</div>}
    </div>
  );
}

const IMPACT_ROWS = ['covered', 'gain', 'outside', 'other', 'unrelated', 'investigate'];

// The swatch of each row as the grid shows it: the draft's colour, the matrix's
// amber provisioning-gap marker, a plain cell, or the workbench's own mark.
function Swatch({ kind, draftColor }) {
  if (kind === 'covered') return <span aria-hidden="true" className="inline-block h-4 w-4 rounded-sm border border-border" style={{ backgroundColor: draftColor }} />;
  if (kind === 'gain') return <span aria-hidden="true" className="inline-flex h-4 w-4 items-center justify-center"><span className="flex h-2 w-2 items-center justify-center rounded-full bg-warning text-6xs font-bold text-surface">!</span></span>;
  if (kind === 'outside') return <span aria-hidden="true" className="inline-block h-4 w-4 rounded-sm border border-border bg-surface" />;
  return <span aria-hidden="true" className={`inline-flex h-4 w-4 items-center justify-center rounded-sm text-3xs font-bold ${IMPACT[kind].mark}`}>{IMPACT[kind].glyph}</span>;
}

function ImpactBlock({ impact, peopleByKey, dispatch, draftColor }) {
  const { counts, gainers, hidden, possibleMembers } = impact;
  return (
    <div>
      <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Impact for the members</h4>
      <ul className="mt-1 space-y-0.5 text-xs">
        {IMPACT_ROWS.map(k => (
          <li key={k} className="flex items-center gap-2">
            <Swatch kind={k} draftColor={draftColor} />
            <span className="flex-1 text-text">{IMPACT[k].label}</span>
            <span className="font-semibold text-text">{counts[k]}</span>
          </li>
        ))}
      </ul>
      {hidden > 0 && <p className="mt-1 text-xs text-text-muted">{hidden} {hidden === 1 ? 'permission' : 'permissions'} hidden by filters — not counted.</p>}
      {gainers > 0 && <p className="mt-1 text-xs text-warning">{gainers} {gainers === 1 ? 'person' : 'people'} would gain access they do not have today.</p>}
      {possibleMembers.length > 0 && (
        <div className="mt-1 text-xs text-text">
          Already hold all of it, not members: {possibleMembers.map(k => peopleByKey.get(k)?.displayName ?? k).join(', ')}
          <Button variant="link" size="sm" className="ml-1" onClick={() => dispatch({ type: 'addMembers', people: possibleMembers })}>Add them</Button>
        </div>
      )}
    </div>
  );
}
