// Shared in-page sub-tab bar (used by the entity detail pages; reusable by the
// Admin sub-pages later). Interactive = blue per the UI Style Guide, drawn from
// the design tokens so neither theme needs a `dark:` counterpart here (#1899):
// the open tab is the `info` token — underline and label the same colour, which
// is what made it read as one mark rather than as a blue word over a blue rule.
// Falsy entries in `tabs` are ignored so callers can express a conditional tab
// as `enabled && { key, label }`.
//
// Props:
//   tabs    [{ key, label, count? }]  — count renders as a muted suffix
//   active  string                     — key of the active tab
//   onChange (key) => void
export default function TabBar({ tabs, active, onChange }) {
  const visible = (tabs || []).filter(Boolean);
  return (
    <div className="flex gap-1 border-b border-border" role="tablist">
      {visible.map(({ key, label, count }) => {
        const isActive = key === active;
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(key)}
            className={`pb-2 px-3 text-sm font-medium border-b-2 -mb-px transition-colors ${
              isActive
                ? 'border-info text-info'
                : 'border-transparent text-text-muted hover:text-text'
            }`}
          >
            {label}
            {count != null && (
              <span className="ml-1.5 text-xs text-text-muted">{count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
