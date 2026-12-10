import { useState } from 'react';
import ScheduleEditor from '@ui/components/ScheduleEditor';
import WizardShell from '@ui/components/WizardShell';
import useCrawlerSave from '@ui/components/crawler/useCrawlerSave';
import useCrawlerDiscovery from '@ui/components/crawler/useCrawlerDiscovery';
import { SECRET_PLACEHOLDER } from '@ui/utils/crawlerCredentials';
import {
  canSubmitSharePointCredentials, certificateKind, buildSharePointConfig, discoveryConfig, scopeFromForm, scopeToForm,
} from './wizardLogic.js';
import SiteScopeTree from './SiteScopeTree.jsx';

const labelCls = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1';
const inputCls = 'w-full border border-gray-200 rounded px-3 py-2 text-sm bg-white dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200';
const btnPrimary = 'px-4 py-2 bg-indigo-600 text-white rounded text-sm hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed';
const btnBack = 'px-4 py-2 bg-gray-100 text-gray-700 rounded text-sm hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300';

const CERT_HINT = {
  pem: 'PEM certificate with its private key.',
  pfx: 'Base64-encoded PFX.',
  'pem-incomplete': 'The PEM text needs both the CERTIFICATE and the PRIVATE KEY block.',
  unknown: 'Paste PEM text or a base64-encoded PFX.',
};

function Field({ label, children, hint }) {
  return (
    <div>
      <label className={labelCls}>{label}</label>
      {children}
      {hint && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{hint}</p>}
    </div>
  );
}

function Toggle({ checked, onChange, title, detail }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5" />
      <div>
        <span className="text-sm font-medium text-gray-800 dark:text-gray-200">{title}</span>
        <span className="text-xs text-gray-500 dark:text-gray-400 ml-2">{detail}</span>
      </div>
    </label>
  );
}

function initialForm(c) {
  return {
    displayName: c?.displayName || 'SharePoint Online',
    tenantId: c?.tenantId || '', tenantName: c?.tenantName || '', clientId: c?.clientId || '',
    certificate: '', password: '',
    siteUrls: (c?.siteUrls || []).join('\n'), excludeUrls: (c?.excludeUrls || []).join('\n'),
    includeSubsites: c?.includeSubsites !== false, includeLists: c?.includeLists !== false,
    includeLimitedAccess: !!c?.includeLimitedAccess, schedules: c?.schedules || [],
  };
}

function AppStep({ form, set, isEdit, onNext }) {
  const kind = certificateKind(form.certificate);
  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-500 dark:text-gray-400">
        An app registration with a <strong>certificate</strong> (SharePoint Online refuses app-only tokens from a client secret),
        granted the SharePoint application permission <strong>Sites.FullControl.All</strong> — reading who has access needs it —
        and the Microsoft Graph application permissions <strong>Sites.Read.All</strong> and <strong>User.Read.All</strong>. The crawler only reads.
      </p>
      <Field label="Crawler Name"><input value={form.displayName} onChange={(e) => set('displayName', e.target.value)} className={inputCls} /></Field>
      <Field label="Tenant ID"><input value={form.tenantId} onChange={(e) => set('tenantId', e.target.value)} className={`${inputCls} font-mono`} placeholder="00000000-0000-0000-0000-000000000000" /></Field>
      <Field label="SharePoint tenant" hint="contoso, contoso.sharepoint.com or its URL">
        <input value={form.tenantName} onChange={(e) => set('tenantName', e.target.value)} className={`${inputCls} font-mono`} placeholder="contoso" />
      </Field>
      <Field label="Client ID"><input value={form.clientId} onChange={(e) => set('clientId', e.target.value)} className={`${inputCls} font-mono`} placeholder="application (client) ID" /></Field>
      <Field label="Certificate with private key" hint={kind ? CERT_HINT[kind] : (isEdit ? 'Leave blank to keep the stored certificate.' : CERT_HINT.unknown)}>
        <textarea rows={4} value={form.certificate} onChange={(e) => set('certificate', e.target.value)} className={`${inputCls} font-mono text-xs`}
          placeholder={isEdit ? SECRET_PLACEHOLDER : '-----BEGIN CERTIFICATE-----'} />
      </Field>
      <Field label="Certificate password" hint="Only for a PFX or an encrypted private key.">
        <input type="password" value={form.password} onChange={(e) => set('password', e.target.value)} className={inputCls} placeholder={isEdit ? SECRET_PLACEHOLDER : ''} />
      </Field>
      <div className="flex justify-end">
        <button onClick={onNext} disabled={!canSubmitSharePointCredentials(form, isEdit)} className={btnPrimary}>Next →</button>
      </div>
    </div>
  );
}

function ManualScope({ form, set }) {
  return (
    <>
      <Field label="Only these sites" hint="One URL per line: a site collection or a subsite; a URL also covers the subsites below it. Empty = every site collection, Teams sites included. OneDrive is never read.">
        <textarea rows={3} value={form.siteUrls} onChange={(e) => set('siteUrls', e.target.value)} className={`${inputCls} font-mono text-xs`} placeholder="https://contoso.sharepoint.com/sites/finance" />
      </Field>
      <Field label="Leave out" hint="One URL per line: a site collection or a subsite, with the subsites below it.">
        <textarea rows={2} value={form.excludeUrls} onChange={(e) => set('excludeUrls', e.target.value)} className={`${inputCls} font-mono text-xs`} />
      </Field>
    </>
  );
}

function SitesStep({ form, set, discovery, onBack, onNext }) {
  const [manual, setManual] = useState(false);
  const { disco, discoLoading, discoError, fetchDiscovery } = discovery;
  const sites = disco?.sites || [];
  const setScope = (scope) => { const f = scopeToForm(scope); set('siteUrls', f.siteUrls); set('excludeUrls', f.excludeUrls); };
  const showTree = sites.length > 0 && !manual;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className={labelCls + ' mb-0'}>Which sites should this crawler read?</span>
        <div className="flex gap-3 text-xs">
          {sites.length > 0 && (
            <button type="button" onClick={() => setManual(!manual)} className="text-blue-600 dark:text-blue-400 hover:underline">{manual ? 'Pick from the list' : 'Edit URLs by hand'}</button>
          )}
          <button type="button" onClick={() => fetchDiscovery({ force: true })} disabled={discoLoading} className="text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50">
            {discoLoading ? 'Loading…' : '↻ Refresh'}
          </button>
        </div>
      </div>
      {discoLoading && <p className="text-xs text-gray-500 dark:text-gray-400 italic">Signing in and listing site collections and subsites…</p>}
      {discoError && <p className="text-xs text-amber-600 dark:text-amber-400">Live discovery unavailable ({discoError}). You can still enter site URLs by hand below.</p>}
      {disco?.note && <p className="text-xs text-amber-600 dark:text-amber-400">{disco.note}</p>}
      {showTree
        ? <SiteScopeTree sites={sites} truncated={disco.truncated} scope={scopeFromForm(form)} onChange={setScope} />
        : <ManualScope form={form} set={set} />}
      <div className="space-y-2 border-t border-gray-200 dark:border-gray-700 pt-4">
        <Toggle checked={form.includeSubsites} onChange={(v) => set('includeSubsites', v)} title="Subsites" detail="read the subsites below each site collection" />
        <Toggle checked={form.includeLists} onChange={(v) => set('includeLists', v)} title="Lists and libraries" detail="and the permissions of those that break inheritance" />
        <Toggle checked={form.includeLimitedAccess} onChange={(v) => set('includeLimitedAccess', v)} title="Limited Access" detail="SharePoint's own plumbing permission; off by default" />
      </div>
      <div className="flex justify-between">
        <button onClick={onBack} className={btnBack}>← Back</button>
        <button onClick={onNext} className={btnPrimary}>Next →</button>
      </div>
    </div>
  );
}

function ScheduleStep({ form, set, onBack, onSave, saving, isEdit }) {
  const schedules = form.schedules;
  return (
    <div className="space-y-4">
      {schedules.length === 0 && (
        <div className="p-4 bg-gray-50 border border-gray-200 rounded text-center text-sm text-gray-500 dark:bg-gray-700/50 dark:border-gray-600 dark:text-gray-400">
          No schedules configured. The crawler will only run when you click &quot;Run&quot;.
        </div>
      )}
      {schedules.map((s, i) => (
        <ScheduleEditor key={i} schedule={{ enabled: true, ...s }}
          onChange={(u) => set('schedules', schedules.map((x, idx) => (idx === i ? { ...u, enabled: true } : x)))}
          onRemove={() => set('schedules', schedules.filter((_, idx) => idx !== i))} />
      ))}
      <button onClick={() => set('schedules', [...schedules, { enabled: true, syncMode: 'full', frequency: 'daily', hour: 3, minute: 0 }])}
        className="px-3 py-1.5 text-xs bg-gray-200 rounded hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600">+ Add Schedule</button>
      <div className="flex justify-between">
        <button onClick={onBack} className={btnBack}>← Back</button>
        <button onClick={onSave} disabled={saving} className="px-4 py-2 bg-green-600 text-white rounded text-sm hover:bg-green-700 disabled:opacity-50">
          {saving ? 'Saving…' : isEdit ? 'Save Changes' : 'Add Crawler'}
        </button>
      </div>
    </div>
  );
}

export default function SharePointConfigWizard({ onComplete, onCancel, initialConfig, isEdit, authFetch }) {
  const [step, setStep] = useState(1);
  const [form, setForm] = useState(() => initialForm(initialConfig));
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const { save, saving, error } = useCrawlerSave({ authFetch, crawlerType: 'sharepoint', configId: initialConfig?.id, onComplete });
  const handleSave = () => save(form.displayName, buildSharePointConfig(form));
  // On edit without a newly typed certificate the server signs in with the stored one.
  const discovery = useCrawlerDiscovery({
    authFetch, crawlerType: 'sharepoint', configId: isEdit && !form.certificate.trim() ? initialConfig?.id : null,
    buildConfig: () => discoveryConfig(form), emptyResult: { sites: [] }, errorHint: 'could not reach SharePoint',
  });
  const goTo = (n) => { setStep(n); if (n === 2) discovery.fetchDiscovery(); };

  const steps = [{ n: 1, label: 'App registration' }, { n: 2, label: 'Sites & Options' }, { n: 3, label: 'Schedule' }];
  return (
    <WizardShell title={`${isEdit ? 'Edit' : 'Add'} SharePoint Online Crawler`} onCancel={onCancel} steps={steps}
      currentStep={step} onStepClick={goTo} allowAllSteps={isEdit} error={error}>
      {step === 1 && <AppStep form={form} set={set} isEdit={isEdit} onNext={() => goTo(2)} />}
      {step === 2 && <SitesStep form={form} set={set} discovery={discovery} onBack={() => setStep(1)} onNext={() => setStep(3)} />}
      {step === 3 && <ScheduleStep form={form} set={set} onBack={() => setStep(2)} onSave={handleSave} saving={saving} isEdit={isEdit} />}
    </WizardShell>
  );
}
