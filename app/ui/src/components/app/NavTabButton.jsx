// One primary navigation tab in the app header.
export default function NavTabButton({ tab, active, onClick }) {
  return (
    <button
      onClick={onClick}
      className={`px-4 py-2 text-sm font-medium rounded-t-lg border border-b-0 transition-colors whitespace-nowrap ${
        active
          ? 'bg-canvas text-info border-border'
          : 'bg-transparent text-text-muted border-transparent hover:text-text hover:bg-surface-raised'
      }`}
    >
      {tab.label}
    </button>
  );
}
