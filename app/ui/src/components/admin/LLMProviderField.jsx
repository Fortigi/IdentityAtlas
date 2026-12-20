import { providerLabel } from './LLMSettingsSection.helpers';

// Provider picker — one grid cell in the LLM settings form.
export default function LLMProviderField({ provider, providers, onChange }) {
  return (
    <div>
      <label className="block text-xs font-medium text-text mb-1">Provider</label>
      <select
        aria-label="LLM provider"
        value={provider}
        onChange={e => onChange(e.target.value)}
        className="w-full px-3 py-1.5 text-sm border border-border rounded"
      >
        {providers.map(p => (
          <option key={p} value={p}>{providerLabel(p)}</option>
        ))}
      </select>
    </div>
  );
}
