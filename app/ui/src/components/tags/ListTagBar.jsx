import { useState } from 'react';
import TagBar from './TagBar';
import TagManager from './TagManager';
import ConvertTagWizard from './ConvertTagWizard';
import InlineCreateForm from '@ui/components/InlineCreateForm';
import { tagPillStyle } from '@ui/utils/colors';
import { useIsDark } from '@ui/contexts/ThemeContext';

/**
 * Everything tag-related above a list: the tag row, "Manage tags", turning a
 * tag into a unit or application, and the "+ New Tag" form. `tagState` comes
 * from useListTags; the page owns the filter (activeTagName, onToggleTag).
 */
export default function ListTagBar({ tagState, activeTagName, label, onToggleTag }) {
  const [showTagManager, setShowTagManager] = useState(false);
  const [convertingTag, setConvertingTag] = useState(null);
  return (
    <>
      <TagBar
        tags={tagState.tags}
        activeTagName={activeTagName}
        label={label}
        onToggle={onToggleTag}
        onDelete={tagState.deleteTag}
        onNewTag={() => tagState.setShowCreateTag(!tagState.showCreateTag)}
        onManage={() => setShowTagManager(true)}
      />
      {showTagManager && (
        <TagManager tags={tagState.tags} label={label} busy={tagState.busy} onDelete={tagState.deleteTag} onConvert={setConvertingTag} onClose={() => setShowTagManager(false)} />
      )}
      {convertingTag && (
        <ConvertTagWizard
          tag={convertingTag}
          onClose={() => setConvertingTag(null)}
          onConverted={(result) => { setConvertingTag(null); tagState.tagConverted(convertingTag, result); }}
        />
      )}
      {tagState.showCreateTag && (
        <InlineCreateForm
          noun="Tag"
          name={tagState.newTagName}
          color={tagState.newTagColor}
          busy={tagState.busy}
          onNameChange={tagState.setNewTagName}
          onColorChange={tagState.setNewTagColor}
          onCreate={tagState.createTag}
          onCancel={() => tagState.setShowCreateTag(false)}
        />
      )}
    </>
  );
}

/** The selection bar's tag controls: pick a tag, then assign it to or remove it from the selected rows. */
export function TagSelectionActions({ tagState }) {
  return (
    <>
      <select
        aria-label="Tag for the selected rows"
        value={tagState.actionTag}
        onChange={e => tagState.setActionTag(e.target.value)}
        className="px-2 py-1 border border-gray-300 dark:border-gray-600 rounded text-sm dark:bg-gray-700 dark:text-gray-200"
      >
        <option value="">Select tag...</option>
        {tagState.tags.map(t => (
          <option key={t.id} value={t.id}>{t.name}</option>
        ))}
      </select>
      <button
        onClick={tagState.assignTag}
        disabled={!tagState.actionTag || tagState.busy}
        className="px-3 py-1 rounded text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-700 dark:hover:bg-blue-600 disabled:opacity-50"
      >
        Assign Tag
      </button>
      <button
        onClick={tagState.removeTagFromSelected}
        disabled={!tagState.actionTag || tagState.busy}
        className="px-3 py-1 rounded text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 border border-red-200 dark:border-red-700 disabled:opacity-50"
      >
        Remove Tag
      </button>
    </>
  );
}

/** A row's tags as coloured pills. */
export function TagPills({ tags, isDark }) {
  return (
    <div className="flex flex-wrap gap-1">
      {(tags || []).map(t => (
        <span
          key={t.id}
          className="inline-block px-1.5 py-0.5 rounded-full text-[10px] font-medium border"
          style={tagPillStyle(t.color, isDark)}
        >
          {t.name}
        </span>
      ))}
    </div>
  );
}

/** TagPills in the current theme, for a table cell that has no isDark of its own. */
export function ThemedTagPills({ tags }) {
  return <TagPills tags={tags} isDark={useIsDark()} />;
}
