// Model / Deployment picker — a discovered-model dropdown once the provider has
// returned a list, otherwise a free-text input. The "Discover models" button
// fetches the list; discovery errors and empty results render below.
export default function LLMModelField({
  isAzure,
  models,
  modelsLoading,
  modelsError,
  model,
  placeholderModel,
  apiKeyAvailable,
  onRefresh,
  onModelChange,
}) {
  const buttonLabel = modelsLoading ? 'Loading…' : models ? 'Refresh' : 'Discover models';
  const placeholder = placeholderModel || (isAzure ? 'e.g. gpt-4o-prod' : '');
  const inputClass =
    'w-full px-3 py-1.5 text-sm border border-border rounded font-mono';

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <label className="block text-xs font-medium text-text">
          {isAzure ? 'Deployment' : 'Model'}
        </label>
        <button
          type="button"
          onClick={onRefresh}
          disabled={modelsLoading || !apiKeyAvailable}
          className="text-xs text-info hover:text-info disabled:text-text-muted"
          title={apiKeyAvailable ? 'Fetch available models from the provider' : 'Enter an API key first'}
        >
          {buttonLabel}
        </button>
      </div>
      {models && models.length > 0 ? (
        <select
          value={model || ''}
          onChange={e => onModelChange(e.target.value)}
          className={inputClass}
        >
          <option value="">— select a model —</option>
          {models.map(m => (
            <option key={m.id} value={m.id}>{m.label || m.id}</option>
          ))}
        </select>
      ) : (
        <input
          type="text"
          value={model}
          onChange={e => onModelChange(e.target.value)}
          placeholder={placeholder}
          className={`${inputClass} `}
        />
      )}
      {modelsError && (
        <div className="text-xs text-danger mt-1">Model discovery failed: {modelsError}</div>
      )}
      {models && models.length === 0 && (
        <div className="text-xs text-warning mt-1">No models returned — check your API key permissions.</div>
      )}
    </div>
  );
}
