import usePersistedState from '@ui/hooks/usePersistedState';
import { tagPillStyle } from '@ui/utils/colors';
import { useIsDark } from '@ui/contexts/ThemeContext';
import { splitTags } from './tagOverview';

// One tag as a pill: click filters the list on it. Only the viewer's own tags
// carry a delete cross here; anyone else's is deleted from "Manage tags",
// where it shows who made it and what still uses it.
function TagPill({ tag, active, label, onToggle, onDelete }) {
  const isDark = useIsDark();
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium cursor-pointer border ${
        active ? 'ring-2 ring-offset-1 ring-blue-400' : 'hover:opacity-80'
      }`}
      style={tagPillStyle(tag.color, isDark)}
      onClick={() => onToggle(tag)}
      title={`${tag.assignmentCount} ${label} tagged — click to filter`}
    >
      {tag.name}
      <span className="text-[10px] opacity-70">({tag.assignmentCount})</span>
      {onDelete && (
        <button
          onClick={(e) => { e.stopPropagation(); onDelete(tag.id); }}
          className="ml-0.5 hover:opacity-100 opacity-50"
          title="Delete tag"
          aria-label={`Delete tag ${tag.name}`}
        >
          &times;
        </button>
      )}
    </span>
  );
}

const LINK_BUTTON = 'px-2 py-0.5 rounded text-xs text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 border border-blue-200 dark:border-blue-700';

/**
 * The tag row above a list. Shows the viewer's own tags; tags made by others
 * sit behind "Tags by others (N)" so a long shared list does not bury the page.
 * The tag the list is filtered on is always shown, whoever made it.
 *
 * Props: tags, activeTagName, label (the list's noun, e.g. "resources"),
 * onToggle(tag), onDelete(tagId), onNewTag(), onManage().
 */
export default function TagBar({ tags, activeTagName, label, onToggle, onDelete, onNewTag, onManage }) {
  const [showOthers, setShowOthers] = usePersistedState('iatlas.tags.showOthers', false);
  const { mine, others } = splitTags(tags);
  const activeOther = showOthers ? null : others.find(t => t.name === activeTagName);
  const pill = (t, deletable) => (
    <TagPill key={t.id} tag={t} active={activeTagName === t.name} label={label} onToggle={onToggle} onDelete={deletable ? onDelete : null} />
  );

  return (
    <div className="mb-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-gray-600 dark:text-gray-400">{others.length > 0 ? 'My tags:' : 'Tags:'}</span>
        {mine.map(t => pill(t, true))}
        {activeOther && pill(activeOther, false)}
        {others.length > 0 && (
          <button onClick={() => setShowOthers(!showOthers)} aria-expanded={showOthers} className={LINK_BUTTON}>
            {showOthers ? 'Hide tags by others' : `Tags by others (${others.length})`}
          </button>
        )}
        <button onClick={onNewTag} className={`${LINK_BUTTON} border-dashed`}>+ New Tag</button>
        {tags.length > 0 && <button onClick={onManage} className={LINK_BUTTON}>Manage tags</button>}
      </div>
      {showOthers && others.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mt-2" role="group" aria-label="Tags by others">
          <span className="font-medium text-gray-600 dark:text-gray-400">By others:</span>
          {others.map(t => pill(t, false))}
        </div>
      )}
    </div>
  );
}
