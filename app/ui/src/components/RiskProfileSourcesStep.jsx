// Step 1 of the Risk Profile wizard — the "tell us about the organisation"
// form: domain, org name, free-text hints, and an optional list of internal
// URLs to scrape. "Generate profile" kicks off the LLM research call.
import Button from '@ui/components/ui/Button';
import Field from '@ui/components/ui/Field';
import { inputClass } from '@ui/components/ui/inputStyles';
import RiskProfileProgressPanel from './RiskProfileProgressPanel';

const INPUT_CLS = inputClass('lg', 'w-full mt-1');

export default function RiskProfileSourcesStep({
  domain, setDomain, orgName, setOrgName, hints, setHints,
  urls, addUrl, updateUrl, removeUrl, credList,
  onClose, handleGenerate, generating, elapsedSec, genError,
}) {
  const urlCount = urls.filter(u => u.url).length;
  return (
    <div className="space-y-4">
      <h3 className="text-base font-semibold text-text">Tell us about the organisation</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Domain *">
          <input value={domain} onChange={e => setDomain(e.target.value)} placeholder="example.com" className={INPUT_CLS} />
        </Field>
        <Field label="Organisation name (optional)">
          <input value={orgName} onChange={e => setOrgName(e.target.value)} placeholder="Acme Corp" className={INPUT_CLS} />
        </Field>
      </div>
      <Field label="Free-text hints (optional)">
        <textarea value={hints} onChange={e => setHints(e.target.value)} rows={3} placeholder="e.g. We're focused on the medical-device division. Skip the consumer products business." className={INPUT_CLS} />
      </Field>

      <div>
        <div className="flex items-center justify-between mb-2">
          <label className="text-xs font-medium text-text">Internal URLs to scrape (optional)</label>
          <Button variant="secondary" size="filter" onClick={addUrl}>+ Add URL</Button>
        </div>
        {urls.length === 0 && (
          <div className="text-xs text-text-muted">Add wiki, ISMS, intranet pages here. Use credentials for auth-protected URLs (configure them on the Admin → Risk Scoring LLM page or below).</div>
        )}
        {urls.map((row, i) => (
          <div key={i} className="flex gap-2 mb-2">
            <input value={row.url} onChange={e => updateUrl(i, 'url', e.target.value)} placeholder="https://wiki.internal/about" className={inputClass('lg', 'flex-1 font-mono')} />
            <select value={row.credentialId} onChange={e => updateUrl(i, 'credentialId', e.target.value)} className={inputClass('lg')}>
              <option value="">no auth</option>
              {credList.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
            <Button variant="quietDanger" size="icon" onClick={() => removeUrl(i)} ariaLabel={`Remove URL ${i + 1}`}>×</Button>
          </div>
        ))}
      </div>

      <div className="flex justify-end gap-2 pt-2">
        <Button variant="secondary" size="lg" onClick={onClose}>Cancel</Button>
        <Button size="lg" onClick={handleGenerate} disabled={!domain || generating}>
          {generating ? `Generating… (${elapsedSec}s)` : 'Generate profile →'}
        </Button>
      </div>
      {generating && (
        <RiskProfileProgressPanel title="The AI is researching the organisation…" elapsedSec={elapsedSec}>
          <div>1. {urlCount > 0 ? `Scraping ${urlCount} URL${urlCount === 1 ? '' : 's'}` : 'Skipping URL scraping'}</div>
          <div>2. Calling the LLM to generate the profile JSON</div>
          <div className="opacity-70 mt-2">This typically takes 20–60 seconds depending on the model. Opus/GPT-4 are slower but produce better industry-specific profiles.</div>
        </RiskProfileProgressPanel>
      )}
      {genError && <div className="text-sm text-danger mt-2">{genError}</div>}
    </div>
  );
}
