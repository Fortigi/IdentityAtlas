// The Matrix wizard's Subjects and Resources steps (#1202).
//
// Each opens with the one choice that decides what that side of the matrix IS —
// user accounts or identities; resources alone or with business roles — and
// then narrows it with the same Include / Exclude condition lists. The two steps
// differed only in wording and in which contexts they accept, so they share one
// condition component (the duplication check caught them as two copies once).
//
// Extracted from MatrixFilterWizard.jsx, which may only shrink.

import { useState } from 'react';
import ContextPicker from '@ui/components/contexts/ContextPicker';
import Button from '@ui/components/ui/Button';
import Chip from '@ui/components/ui/Chip';
import { variantMeta, targetTypeMeta } from '@ui/utils/contextStyles';
import AttributePicker from './AttributePicker';
import ContextRolePicker from './ContextRolePicker';
import { axisHeadings } from './MatrixFilterWizard.helpers';
import { ChoiceGroup, CheckboxToggle, Disclosure } from './wizardControls';

const ROW_TYPE_OPTIONS = [
  { key: 'principal', title: 'User accounts', description: 'One subject per account. Best for clean-up sweeps and per-account audits.' },
  { key: 'identity',  title: 'Identities',    description: 'One subject per person, across all their accounts. Best for role mining and birthright analysis.' },
];

const RESOURCE_SHAPE_OPTIONS = [
  { key: 'resources', title: 'Resources', description: 'Groups, roles, apps and sites. Business roles appear as columns of their own.' },
  { key: 'with-roles', title: 'Resources and business roles', description: 'Also give each business role a foldable row, with the resources it grants underneath it.' },
];

// ─── Subjects ──────────────────────────────────────────────────────

export function WizardSubjectsStep({ filter, onRowTypeChange, ...conditionProps }) {
  const identities = filter.rowType === 'identity';
  return (
    <div className="space-y-4">
      <ChoiceGroup
        heading={axisHeadings(filter.orientation).subjects}
        options={ROW_TYPE_OPTIONS}
        value={filter.rowType}
        onChange={onRowTypeChange}
      />
      <ConditionStep
        intro={`Narrow down the ${identities ? 'identities' : 'users'} in the matrix. Includes are AND'd; excludes negate.`}
        block={filter.subject}
        allowedTargets={identities ? ['Identity'] : ['Principal']}
        entity={identities ? 'Identity' : 'Principal'}
        includeHint={`No include filters — every ${identities ? 'identity' : 'user'} matches.`}
        {...conditionProps}
      />
    </div>
  );
}

// ─── Resources ─────────────────────────────────────────────────────

export function WizardResourcesStep({ filter, onFlagChange, ...conditionProps }) {
  return (
    <div className="space-y-4">
      <ChoiceGroup
        heading={axisHeadings(filter.orientation).resources}
        options={RESOURCE_SHAPE_OPTIONS}
        value={filter.includeBusinessRoles ? 'with-roles' : 'resources'}
        onChange={(key) => onFlagChange('includeBusinessRoles', key === 'with-roles')}
      />
      <ConditionStep
        intro="Narrow down the resources in the matrix. Includes are AND'd; excludes negate."
        block={filter.resource}
        allowedTargets={['Resource', 'System']}
        entity="Resource"
        includeHint="No include filters — every resource matches."
        {...conditionProps}
      />
      <RelatedAccessOptions filter={filter} onFlagChange={onFlagChange} />
      {/* Open when the option is already on, so a setting that changes the
          matrix is never hidden behind a closed disclosure. */}
      <Disclosure label="More options" defaultOpen={!!filter.includeInheritedAccess}>
        <CheckboxToggle
          label="Include inherited access"
          checked={!!filter.includeInheritedAccess}
          onChange={(v) => onFlagChange('includeInheritedAccess', v)}
        >
          Also show access inherited from higher scopes — e.g. Owner on a subscription appears as
          an <strong>Indirect</strong> grant on every resource beneath it. Computed on demand, so
          it&apos;s slower; only meaningful once you&apos;ve scoped to a set of resources above.
        </CheckboxToggle>
      </Disclosure>
    </div>
  );
}

// The resource conditions are AND'd, so they can name "the Azure roles" but not
// "the Azure roles and the groups that give access to them" — and a group is
// the only row its members' access through it shows on. These widen the axis
// along group grants instead (app/api/src/matrix/relatedAccess.js).
function RelatedAccessOptions({ filter, onFlagChange }) {
  const on = filter.includeGrantingGroups || filter.includeGrantedResources;
  const unscoped = filter.resource.include.length === 0 && filter.resource.exclude.length === 0;
  return (
    <fieldset className="space-y-2">
      <legend className="text-xs font-medium text-text mb-1">Related access</legend>
      <CheckboxToggle
        label="Also show the groups that grant this access"
        checked={!!filter.includeGrantingGroups}
        onChange={(v) => onFlagChange('includeGrantingGroups', v)}
      >
        Adds every group that holds one of the resources above, including groups nested inside
        it. Each group&apos;s row shows who gets the access through it.
      </CheckboxToggle>
      <CheckboxToggle
        label="Also show what these groups grant"
        checked={!!filter.includeGrantedResources}
        onChange={(v) => onFlagChange('includeGrantedResources', v)}
      >
        Adds every resource that a group above holds, directly or through the groups it is a
        member of.
      </CheckboxToggle>
      {on && unscoped && (
        <p className="text-2xs text-warning">
          Add a resource filter first — without one every resource is already shown.
        </p>
      )}
    </fieldset>
  );
}

// ─── Include / Exclude ─────────────────────────────────────────────

function ConditionStep({ intro, block, allowedTargets, entity, contextMeta, columns, onContextResolved, onAdd, onRemove, onUpdate, includeHint }) {
  return (
    <div className="space-y-3">
      <p className="text-xs text-text-muted">{intro}</p>
      {[
        { title: 'Include', side: 'include', emptyHint: includeHint },
        { title: 'Exclude', side: 'exclude', emptyHint: 'No exclude filters.' },
      ].map(({ title, side, emptyHint }) => (
        <ConditionList
          key={side}
          title={title}
          conditions={block[side]}
          allowedTargets={allowedTargets}
          contextMeta={contextMeta}
          columns={columns}
          entity={entity}
          onContextResolved={onContextResolved}
          onAdd={(c) => onAdd(side, c)}
          onRemove={(idx) => onRemove(side, idx)}
          onUpdate={(idx, patch) => onUpdate(side, idx, patch)}
          emptyHint={emptyHint}
        />
      ))}
    </div>
  );
}

function ConditionList({ title, conditions, contextMeta, columns, entity, onContextResolved, onAdd, onRemove, onUpdate, emptyHint, allowedTargets }) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [attrOpen, setAttrOpen] = useState(false);

  return (
    <div className="border border-border rounded">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-surface-raised border-b border-border">
        <span className="text-xs font-medium text-text">{title}</span>
        <div className="flex items-center gap-1">
          <Button variant="dashed" size="sm" onClick={() => setPickerOpen(true)}>+ Context</Button>
          <Button variant="dashed" size="sm" onClick={() => setAttrOpen(true)}>+ Attribute</Button>
        </div>
      </div>
      <div className="p-2 space-y-1.5">
        {conditions.length === 0 ? (
          <p className="text-2xs text-text-muted italic">{emptyHint}</p>
        ) : (
          conditions.map((cond, idx) => (
            <ConditionRow
              key={idx}
              cond={cond}
              contextMeta={contextMeta}
              onRemove={() => onRemove(idx)}
              onUpdate={(patch) => onUpdate(idx, patch)}
            />
          ))
        )}
      </div>

      <ContextPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        targetTypes={allowedTargets}
        onPick={(node) => {
          onAdd({ kind: 'context', contextId: node.id, includeChildren: true });
          if (node) onContextResolved(node);
          setPickerOpen(false);
        }}
        title={`Pick a context for ${title.toLowerCase()}`}
        subtitle="Resource and System contexts apply to the resource side; Identity, Principal contexts to the subject side."
      />
      {attrOpen && (
        <AttributePicker
          entity={entity}
          columns={columns}
          onPick={(field, values) => {
            onAdd({ kind: 'attribute', field, values });
            setAttrOpen(false);
          }}
          onClose={() => setAttrOpen(false)}
        />
      )}
    </div>
  );
}

function RemoveButton({ onClick }) {
  return <Button variant="quietDanger" size="icon" onClick={onClick} ariaLabel="Remove">×</Button>;
}

function ContextConditionRow({ cond, contextMeta, onRemove, onUpdate }) {
  const meta = contextMeta.get(cond.contextId);
  const variant = meta ? variantMeta(meta.variant) : null;
  const target = meta ? targetTypeMeta(meta.targetType) : null;
  return (
    <div className="flex items-center gap-2 text-xs">
      <Chip size="md" className="flex-1 min-w-0">
        {variant && <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${variant.dotClass}`} aria-hidden="true" />}
        <span className="text-text-muted font-medium uppercase text-3xs">Context</span>
        <span className="truncate" title={meta ? meta.displayName : cond.contextId}>
          {meta ? meta.displayName : cond.contextId.slice(0, 8)}
        </span>
        {target && <span className={`text-4xs px-1 rounded border flex-shrink-0 ${target.badgeClass}`}>{target.label}</span>}
        <label className="inline-flex items-center gap-1 text-text-muted cursor-pointer ml-auto text-3xs">
          <input
            type="checkbox"
            checked={!!cond.includeChildren}
            onChange={() => onUpdate({ includeChildren: !cond.includeChildren })}
            className="w-3 h-3 accent-primary"
          />
          <span>incl. descendants</span>
        </label>
        <ContextRolePicker contextId={cond.contextId} includeChildren={cond.includeChildren} value={cond.roleNames}
          onChange={(roleNames) => onUpdate({ roleNames })} />
      </Chip>
      <RemoveButton onClick={onRemove} />
    </div>
  );
}

function ConditionRow({ cond, contextMeta, onRemove, onUpdate }) {
  if (cond.kind === 'context') {
    return <ContextConditionRow cond={cond} contextMeta={contextMeta} onRemove={onRemove} onUpdate={onUpdate} />;
  }
  if (cond.kind !== 'attribute') return null;
  return (
    <div className="flex items-center gap-2 text-xs">
      <Chip size="md" className="flex-1 min-w-0">
        <span className="text-text-muted font-medium uppercase text-3xs">{cond.field}</span>
        <span className="text-text-muted">in</span>
        <span className="truncate flex-1">
          {(cond.values || []).join(', ')}
        </span>
      </Chip>
      <RemoveButton onClick={onRemove} />
    </div>
  );
}
