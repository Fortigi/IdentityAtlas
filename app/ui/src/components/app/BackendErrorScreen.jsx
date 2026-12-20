// Full-screen fallback shown when the matrix data fetch can't reach the backend.
export default function BackendErrorScreen({ error }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-canvas">
      <div className="bg-danger/10 border border-danger/30 rounded-lg p-6 max-w-md">
        <h2 className="text-danger font-semibold text-lg">Backend not responding</h2>
        <p className="text-danger mt-2 text-sm">{error}</p>
        <p className="text-danger mt-2 text-xs">
          If a crawler is currently running, this page may be temporarily slow — wait a moment and refresh.
          Otherwise check that the web container is running: <code className="bg-danger/20 px-1 rounded">docker compose ps web</code> · <code className="bg-danger/20 px-1 rounded">docker compose logs web</code>
        </p>
      </div>
    </div>
  );
}
