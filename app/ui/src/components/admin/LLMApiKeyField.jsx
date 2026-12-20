// API key input. When a key is already stored the label shows a "• stored" badge
// and the field placeholder hints that leaving it blank keeps the existing key.
export default function LLMApiKeyField({ apiKey, apiKeySet, onChange }) {
  return (
    <div className="sm:col-span-2">
      <label className="block text-xs font-medium text-text mb-1">
        API key {apiKeySet && <span className="ml-2 text-success">• stored</span>}
      </label>
      <input
        type="password"
        value={apiKey}
        onChange={e => onChange(e.target.value)}
        placeholder={apiKeySet ? '••••••••  (leave blank to keep existing)' : 'sk-...'}
        autoComplete="new-password"
        className="w-full px-3 py-1.5 text-sm border border-border rounded font-mono"
      />
    </div>
  );
}
