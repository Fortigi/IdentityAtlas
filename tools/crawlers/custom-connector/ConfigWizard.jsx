import { useState } from 'react';
import WizardShell from '@ui/components/WizardShell';
import Button from '@ui/components/ui/Button';
import useDocsUrl from '@ui/hooks/useDocsUrl';

export default function ConfigWizard({ onComplete, onCancel, authFetch }) {
  const docsLink = useDocsUrl();
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [registering, setRegistering] = useState(false);
  const [apiKey, setApiKey] = useState(null);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(null); // track which field was copied

  const apiBaseUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/api`;

  const handleRegister = async () => {
    if (!name.trim()) return;
    setRegistering(true);
    setError(null);
    try {
      const r = await authFetch('/api/admin/crawlers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: name.trim(),
          description: description.trim() || null,
        }),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        throw new Error(err.error || `HTTP ${r.status}`);
      }
      const data = await r.json();
      setApiKey(data.apiKey);
      setStep(2);
    } catch (err) {
      setError(err.message);
    } finally {
      setRegistering(false);
    }
  };

  const copyToClipboard = (text, field) => {
    navigator.clipboard.writeText(text);
    setCopied(field);
    setTimeout(() => setCopied(null), 2000);
  };

  const curlExample = `curl -X POST ${apiBaseUrl}/ingest/systems \\
  -H "Authorization: Bearer ${apiKey || '<your-api-key>'}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "syncMode": "delta",
    "records": [{
      "displayName": "My System",
      "systemType": "Custom",
      "enabled": true,
      "syncEnabled": true
    }]
  }'`;

  const pythonExample = `import requests

API = "${apiBaseUrl}"
KEY = "${apiKey || '<your-api-key>'}"
headers = {"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"}

# 1. Register a system
r = requests.post(f"{API}/ingest/systems", headers=headers, json={
    "syncMode": "delta",
    "records": [{"displayName": "My System", "systemType": "Custom",
                 "enabled": True, "syncEnabled": True}]
})
system_id = r.json()["systemIds"][0]

# 2. Push users
requests.post(f"{API}/ingest/principals", headers=headers, json={
    "systemId": system_id, "syncMode": "delta",
    "records": [{"externalId": "user-1", "displayName": "Alice",
                 "principalType": "User", "accountEnabled": True}]
})

# 3. Push resources
requests.post(f"{API}/ingest/resources", headers=headers, json={
    "systemId": system_id, "syncMode": "delta",
    "records": [{"externalId": "role-1", "displayName": "Admin Role",
                 "resourceType": "Role", "enabled": True}]
})

# 4. Push assignments (who has access to what)
requests.post(f"{API}/ingest/resource-assignments", headers=headers, json={
    "systemId": system_id, "syncMode": "delta",
    "records": [{"principalExternalId": "user-1",
                 "resourceExternalId": "role-1",
                 "assignmentType": "Direct"}]
})`;

  const powershellExample = `$api = "${apiBaseUrl}"
$key = "${apiKey || '<your-api-key>'}"
$headers = @{ Authorization = "Bearer $key"; 'Content-Type' = 'application/json' }

# 1. Register a system
$r = Invoke-RestMethod -Uri "$api/ingest/systems" -Method Post -Headers $headers -Body (@{
    syncMode = 'delta'; records = @(@{
        displayName = 'My System'; systemType = 'Custom'; enabled = $true; syncEnabled = $true
    })
} | ConvertTo-Json -Depth 5)
$systemId = $r.systemIds[0]

# 2. Push users
Invoke-RestMethod -Uri "$api/ingest/principals" -Method Post -Headers $headers -Body (@{
    systemId = $systemId; syncMode = 'delta'; records = @(@{
        externalId = 'user-1'; displayName = 'Alice'; principalType = 'User'; accountEnabled = $true
    })
} | ConvertTo-Json -Depth 5)`;

  const connectorSteps = [
    { n: 1, label: 'Register' },
    { n: 2, label: 'API Key' },
    { n: 3, label: 'Getting started' },
  ];

  return (
    <WizardShell
      title="Custom Connector"
      onCancel={onCancel}
      steps={connectorSteps}
      currentStep={step}
      error={error}
    >

      {/* Step 1: Name + register */}
      {step === 1 && (
        <div className="space-y-4">
          <p className="text-sm text-text-muted">
            Register a custom connector to push data from any system into Identity Atlas using the Ingest API.
            You'll get an API key to authenticate your requests.
          </p>
          <div>
            <label className="block text-sm font-medium text-text mb-1">Connector name *</label>
            <input type="text" value={name} onChange={e => setName(e.target.value)}
              placeholder="e.g. SAP HR Export, ServiceNow CMDB, Okta Sync"
              className="w-full px-3 py-2 border border-border rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium text-text mb-1">Description (optional)</label>
            <input type="text" value={description} onChange={e => setDescription(e.target.value)}
              placeholder="What system does this connector pull data from?"
              className="w-full px-3 py-2 border border-border rounded-lg text-sm" />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="subtle" size="lg" onClick={onCancel}>Cancel</Button>
            <Button size="lg" onClick={handleRegister} disabled={!name.trim() || registering}>
              {registering ? 'Registering...' : 'Register Connector'}
            </Button>
          </div>
        </div>
      )}

      {/* Step 2: Show API key (one-time) */}
      {step === 2 && apiKey && (
        <div className="space-y-4">
          <div className="p-4 bg-warning/10 border border-warning/30 rounded-lg">
            <p className="text-sm font-medium text-warning mb-2">
              Save this API key now — it will not be shown again.
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-3 py-2 bg-surface border border-border rounded text-sm font-mono break-all">{apiKey}</code>
              <Button variant="warning" size="lg" onClick={() => copyToClipboard(apiKey, 'key')}
                ariaLabel="Copy API key" className="whitespace-nowrap">
                {copied === 'key' ? 'Copied!' : 'Copy'}
              </Button>
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-text mb-1">API Base URL</label>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-3 py-2 bg-surface-raised border border-border rounded text-sm font-mono">{apiBaseUrl}</code>
              <Button variant="subtle" size="lg" onClick={() => copyToClipboard(apiBaseUrl, 'url')}
                ariaLabel="Copy API base URL">
                {copied === 'url' ? 'Copied!' : 'Copy'}
              </Button>
            </div>
          </div>
          <div className="flex justify-end">
            <Button size="lg" onClick={() => setStep(3)}>
              Next: Getting Started
            </Button>
          </div>
        </div>
      )}

      {/* Step 3: Docs, spec download, code examples */}
      {step === 3 && (
        <div className="space-y-5">
          {/* Quick links */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <a href={`${apiBaseUrl}/docs`} target="_blank" rel="noopener noreferrer"
              className="flex flex-col items-center p-4 border-2 rounded-lg hover:border-primary hover:shadow-md transition-all text-center">
              <span className="text-2xl mb-1">📖</span>
              <span className="font-medium text-sm">Swagger UI</span>
              <span className="text-xs text-text-muted">Interactive API explorer</span>
            </a>
            <a href={`${apiBaseUrl}/openapi.json`} download="identity-atlas-openapi.json"
              className="flex flex-col items-center p-4 border-2 rounded-lg hover:border-primary hover:shadow-md transition-all text-center">
              <span className="text-2xl mb-1">📄</span>
              <span className="font-medium text-sm">Download OpenAPI Spec</span>
              <span className="text-xs text-text-muted">JSON format</span>
            </a>
            <a href={docsLink('/architecture/csv-import-schema/')} target="_blank" rel="noopener noreferrer"
              className="flex flex-col items-center p-4 border-2 rounded-lg hover:border-primary hover:shadow-md transition-all text-center">
              <span className="text-2xl mb-1">📋</span>
              <span className="font-medium text-sm">CSV Schema Reference</span>
              <span className="text-xs text-text-muted">Field definitions for all entity types</span>
            </a>
          </div>

          {/* Code examples */}
          <div>
            <h4 className="text-sm font-semibold text-text mb-2">Quick Start Examples</h4>
            <ExampleTabs examples={[
              { label: 'curl', code: curlExample },
              { label: 'Python', code: pythonExample },
              { label: 'PowerShell', code: powershellExample },
            ]} onCopy={copyToClipboard} copied={copied} />
          </div>

          {/* Ingest flow explanation */}
          <div className="p-4 bg-surface-raised border border-border rounded-lg text-sm text-text space-y-2">
            <p className="font-medium">How the Ingest API works:</p>
            <ol className="list-decimal list-inside space-y-1 text-text-muted">
              <li><strong>Systems</strong> — register your source system (once)</li>
              <li><strong>Principals</strong> — push user accounts (with systemId from step 1)</li>
              <li><strong>Resources</strong> — push groups, roles, apps, or any permission-granting entity</li>
              <li><strong>Resource Assignments</strong> — push who has access to what</li>
              <li><strong>Resource Relationships</strong> — push role-to-resource nesting (optional)</li>
              <li><strong>Identities + Identity Members</strong> — push cross-system account correlation (optional)</li>
              <li><strong>Refresh Views</strong> — call <code className="text-text">POST /ingest/refresh-views</code> after a full sync to update the matrix</li>
            </ol>
            <p className="mt-2">
              Use <code className="text-text">syncMode: "full"</code> to replace all data for a system, or <code className="text-text">"delta"</code> to upsert incrementally.
            </p>
          </div>

          <div className="flex justify-end">
            <Button size="lg" onClick={onComplete}>
              Done
            </Button>
          </div>
        </div>
      )}
    </WizardShell>
  );
}

// Tab switcher for code examples
function ExampleTabs({ examples, onCopy, copied }) {
  const [active, setActive] = useState(0);
  return (
    <div className="border border-border rounded-lg overflow-hidden">
      <div className="flex border-b bg-surface-raised">
        {examples.map((ex, i) => (
          <button key={ex.label} onClick={() => setActive(i)}
            className={`px-4 py-2 text-sm font-medium ${
              i === active ? 'bg-surface border-b-2 border-primary text-info' : 'text-text-muted hover:text-text'
            }`}>
            {ex.label}
          </button>
        ))}
        <div className="flex-1" />
        <Button variant="link" onClick={() => onCopy(examples[active].code, `example-${active}`)}
          ariaLabel="Copy example" className="self-center mr-2">
          {copied === `example-${active}` ? 'Copied!' : 'Copy'}
        </Button>
      </div>
      <pre className="p-4 text-xs font-mono overflow-x-auto bg-surface-raised text-text max-h-80">
        {examples[active].code}
      </pre>
    </div>
  );
}
