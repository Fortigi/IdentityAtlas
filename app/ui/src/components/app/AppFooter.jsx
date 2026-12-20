// App shell footer: version button + an "edge" badge for dev-build versions.
const EDGE_VERSION_RE = /^\d+\.\d+\.\d{8}\.\d{4}$/;

export default function AppFooter({ moduleVersion, navigate }) {
  return (
    <footer className="border-t border-border bg-surface px-6 py-2 text-xs text-text-muted text-center flex items-center justify-center gap-2">
      <button
        onClick={() => navigate('admin?sub=about')}
        className="hover:text-text hover:underline focus:outline-none"
      >
        Identity Atlas{moduleVersion ? ` v${moduleVersion}` : ''}
      </button>
      {EDGE_VERSION_RE.test(moduleVersion) && (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-semibold bg-warning/20 text-warning border border-warning/40">
          edge
        </span>
      )}
    </footer>
  );
}
