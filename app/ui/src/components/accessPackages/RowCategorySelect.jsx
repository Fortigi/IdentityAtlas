import { tagPillStyle } from '@ui/utils/colors';
import { inputClass } from '@ui/components/ui/inputStyles';

// Per-row category dropdown — quick-assign or clear a business role's category.
export default function RowCategorySelect({ ap, categories, busy, isDark, onAssignCategoryToOne }) {
  return (
    <select
      aria-label={`Category for ${ap.displayName || ap.name || ap.id}`}
      value={ap.category?.id || ''}
      onChange={e => onAssignCategoryToOne(ap.id, e.target.value ? parseInt(e.target.value) : null)}
      disabled={busy}
      className={inputClass('sm')}
      style={ap.category ? tagPillStyle(ap.category.color, isDark) : {}}
    >
      <option value="">None</option>
      {categories.map(c => (
        <option key={c.id} value={c.id}>{c.name}</option>
      ))}
    </select>
  );
}
