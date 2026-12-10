import { withFindResources } from './uploadMapping.helpers';

// "Find each unit's resources by its key": groups, sites and shares whose name
// holds the unit's key (PRJ-25026, prj_25026, or the number alone when every key
// shares a prefix) become the unit's resources, in a linked resources tree.
// Optionally also by name; every match by name is listed in the preview.
// The rules: app/api/src/contexts/upload/resourceKeys.js.

export default function UploadFindResources({ mapping, onChange }) {
  const on = !!mapping.findResources;
  const byName = !!mapping.findResources?.byName;
  return (
    <fieldset>
      <legend className="text-xs font-medium text-gray-700 dark:text-gray-300">Resources</legend>
      <label className="mt-1 flex items-start gap-1.5 text-xs text-gray-800 dark:text-gray-200">
        <input type="checkbox" aria-label="Find each unit's resources by its key" checked={on}
          onChange={e => onChange(withFindResources(mapping, e.target.checked, byName))} className="mt-0.5" />
        <span>
          Find each unit&apos;s resources by its key
          <span className="block text-[11px] text-gray-600 dark:text-gray-400">
            Groups, sites and shares whose name holds the key — “PRJ-25026”, “prj_25026” or “PRJ25026” — go into a linked resources tree.
          </span>
        </span>
      </label>
      {on && (
        <label className="ml-5 mt-1 flex items-start gap-1.5 text-xs text-gray-800 dark:text-gray-200">
          <input type="checkbox" aria-label="Also by name" checked={byName}
            onChange={e => onChange(withFindResources(mapping, true, e.target.checked))} className="mt-0.5" />
          <span>
            Also by name
            <span className="block text-[11px] text-gray-600 dark:text-gray-400">
              For resources without a key: every word of the resource name must be in the unit name. Each match is listed in the preview.
            </span>
          </span>
        </label>
      )}
    </fieldset>
  );
}
