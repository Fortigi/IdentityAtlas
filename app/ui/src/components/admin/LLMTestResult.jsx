// Result panel for a "Test connection" attempt — green on success (with model,
// latency and an optional sample), red with the error otherwise.
export default function LLMTestResult({ result }) {
  const base = 'mt-3 text-sm rounded border p-3 ';
  if (!result.ok) {
    return (
      <div className={`${base}bg-danger/10 border-danger/30 text-danger`}>
        <div className="font-medium">Connection failed</div>
        <div className="text-xs mt-1">{result.error}</div>
      </div>
    );
  }
  return (
    <div className={`${base}bg-success/10 border-success/30 text-success`}>
      <div className="font-medium">Connection OK</div>
      <div className="text-xs mt-1">model: <code>{result.model}</code> · {result.latencyMs}ms</div>
      {result.sample && <div className="text-xs mt-1">sample: <code>{result.sample}</code></div>}
    </div>
  );
}
