// Context builder — header and scope settings. Presentational only; the page owns the draft.

import Badge from '@ui/components/ui/Badge';
import Button from '@ui/components/ui/Button';
import Card from '@ui/components/ui/Card';
import { inputClass } from '@ui/components/ui/inputStyles';
import ContextCategorySelect from '@ui/components/contexts/ContextCategorySelect';

// Every field of the builder is the shared control at the `lg` step, full width.
const INPUT = inputClass('lg', 'w-full');

export function BuilderHeader({ contextId, memberCount, evaluating, blocker, saving, message, onSave, onOpenContext }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="ctx-builder-heading" className="text-lg font-semibold text-text">
          {contextId ? 'Edit context' : 'New context'}
          <Badge variant="warning" className="ml-2 align-middle">experimental</Badge>
        </h2>
        <p className="text-xs text-text-muted" aria-live="polite">
          {evaluating ? 'Checking what the terms find…' : `${memberCount} objects in the context`}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {message && (
          <span role="status" className={message.kind === 'ok' ? 'text-sm text-success' : 'text-sm text-danger'}>{message.text}</span>
        )}
        {contextId && <Button variant="subtle" size="toolbar" onClick={onOpenContext}>Open context</Button>}
        <Button size="toolbar" disabled={saving || evaluating || !!blocker} title={blocker || undefined} onClick={onSave}>
          {saving ? 'Saving…' : contextId ? 'Save and refresh' : 'Create context'}
        </Button>
      </div>
    </div>
  );
}

function Toggles({ legend, values, selected, labelOf = v => v, onToggle }) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium text-text">{legend}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {values.map(v => (
          <label key={v} className="flex items-center gap-1.5 text-sm text-text">
            <input type="checkbox" checked={selected.includes(v)} onChange={() => onToggle(v)} className="h-4 w-4" />
            {labelOf(v)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// What the context is: the same template choice the new-context wizard offers.
// Describe only finds resources today, so an Organisation context made here is
// a unit's Resources tree, not a unit of people.
function TemplateChoice({ value, byModel, onChange }) {
  return (
    <div>
      <label htmlFor="ctx-template" className="mb-1 block text-sm font-medium text-text">
        This context is
        {byModel && <Badge variant="info" className="ml-2">suggested by the model</Badge>}
      </label>
      <ContextCategorySelect id="ctx-template" value={value} onChange={onChange} className={INPUT} />
      <p className="mt-1 text-xs text-text-muted">The assistant finds groups and other resources, so the context holds resources — for an organisation, its Resources tree.</p>
    </div>
  );
}

// The likely Accountable, shown before saving; it is offered to confirm on the context page.
function SuggestedOwner({ owner }) {
  if (!owner) return null;
  return (
    <p className="text-sm text-text" data-testid="suggested-owner">
      Suggested owner: <span className="font-medium">{owner.displayName}</span> — {owner.reason}.
      <span className="block text-xs text-text-muted">Confirm it on the context page after saving.</span>
    </p>
  );
}

/**
 * Name, template, structure, and where to search: which kinds of object, which of their fields.
 */
export function SettingsPanel({
  recipe, options, fieldLabels, onName, onStructure, onToggleType, onToggleField, templateByModel, onTemplate, suggestedOwner,
}) {
  const types = [...new Set([...(options?.resourceTypes || []), ...recipe.resourceTypes])];
  return (
    <Card className="grid gap-4 md:grid-cols-2">
      <div className="space-y-3">
        <div>
          <label htmlFor="ctx-name" className="mb-1 block text-sm font-medium text-text">Name</label>
          <input id="ctx-name" className={INPUT} value={recipe.name} onChange={e => onName(e.target.value)} placeholder="e.g. Inkoopproces" />
        </div>
        <TemplateChoice value={recipe.template} byModel={templateByModel} onChange={onTemplate} />
        <SuggestedOwner owner={suggestedOwner} />
        <div>
          <label htmlFor="ctx-structure" className="mb-1 block text-sm font-medium text-text">Structure</label>
          <select id="ctx-structure" className={INPUT} value={recipe.structure} onChange={e => onStructure(e.target.value)}>
            <option value="byTerm">A child context per term (shows why a group is in it)</option>
            <option value="flat">One context with every group</option>
          </select>
        </div>
      </div>
      <div className="space-y-3">
        <Toggles legend="Search in" values={Object.keys(fieldLabels)} selected={recipe.fields} labelOf={f => fieldLabels[f]} onToggle={onToggleField} />
        <Toggles legend="Kinds of object" values={types} selected={recipe.resourceTypes} onToggle={onToggleType} />
      </div>
    </Card>
  );
}
