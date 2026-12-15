import { useState } from 'react';
import WizardShell from '@ui/components/WizardShell';
import { CrawlerField, FIELD_LABEL_CLS, OptionList, WizardNav } from '@ui/components/crawler/wizardFields';
import { ScheduleSaveStep } from '@ui/components/crawler/wizardSteps';
import useCrawlerSave from '@ui/components/crawler/useCrawlerSave';
import useCrawlerDiscovery from '@ui/components/crawler/useCrawlerDiscovery';
import { SECRET_PLACEHOLDER } from '@ui/utils/crawlerCredentials';
import {
  canSubmitSharePointCredentials, certificateKind, buildSharePointConfig, discoveryConfig, scopeFromForm, scopeToForm,
} from './wizardLogic.js';
import SiteScopeTree from './SiteScopeTree.jsx';

const CERT_HINT = {
  pem: 'PEM certificate with its private key.',
  pfx: 'Base64-encoded PFX.',
  'pem-incomplete': 'The PEM text needs both the CERTIFICATE and the PRIVATE KEY block.',
  unknown: 'Paste PEM text or a base64-encoded PFX.',
};

const SITE_OPTIONS = [
  { key: 'includeSubsites', label: 'Subsites', description: 'read the subsites below each site collection' },
  { key: 'includeLists', label: 'Lists and libraries', description: 'and the permissions of those that break inheritance' },
  { key: 'includeLimitedAccess', label: 'Limited Access', description: "SharePoint's own plumbing permission; off by default" },
];

// What + Add Schedule adds: a nightly full read at 03:00.
const DEFAULT_SCHEDULE = { hour: 3 };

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
      <CrawlerField label="Crawler Name" value={form.displayName} onChange={(v) => set('displayName', v)} />
      <CrawlerField label="Tenant ID" mono value={form.tenantId} onChange={(v) => set('tenantId', v)} placeholder="00000000-0000-0000-0000-000000000000" />
      <CrawlerField label="SharePoint tenant" mono hint="contoso, contoso.sharepoint.com or its URL"
        value={form.tenantName} onChange={(v) => set('tenantName', v)} placeholder="contoso" />
      <CrawlerField label="Client ID" mono value={form.clientId} onChange={(v) => set('clientId', v)} placeholder="application (client) ID" />
      <CrawlerField label="Certificate with private key" mono rows={4}
        hint={kind ? CERT_HINT[kind] : (isEdit ? 'Leave blank to keep the stored certificate.' : CERT_HINT.unknown)}
        value={form.certificate} onChange={(v) => set('certificate', v)} placeholder={isEdit ? SECRET_PLACEHOLDER : '-----BEGIN CERTIFICATE-----'} />
      <CrawlerField label="Certificate password" type="password" hint="Only for a PFX or an encrypted private key."
        value={form.password} onChange={(v) => set('password', v)} placeholder={isEdit ? SECRET_PLACEHOLDER : ''} />
      <WizardNav onNext={onNext} nextDisabled={!canSubmitSharePointCredentials(form, isEdit)} />
    </div>
  );
}

function ManualScope({ form, set }) {
  return (
    <>
      <CrawlerField label="Only these sites" mono rows={3} value={form.siteUrls} onChange={(v) => set('siteUrls', v)}
        placeholder="https://contoso.sharepoint.com/sites/finance"
        hint="One URL per line: a site collection or a subsite; a URL also covers the subsites below it. Empty = every site collection, Teams sites included. OneDrive is never read." />
      <CrawlerField label="Leave out" mono rows={2} value={form.excludeUrls} onChange={(v) => set('excludeUrls', v)}
        hint="One URL per line: a site collection or a subsite, with the subsites below it." />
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
        <span className={FIELD_LABEL_CLS + ' mb-0'}>Which sites should this crawler read?</span>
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
      <div className="border-t border-gray-200 dark:border-gray-700 pt-4">
        <OptionList options={SITE_OPTIONS} type="checkbox" name="siteOptions" selected={form} onSelect={(key, checked) => set(key, checked)} />
      </div>
      <WizardNav onBack={onBack} onNext={onNext} />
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
      {step === 3 && (
        <ScheduleSaveStep intro="Schedule automatic syncs. Every run reads the selected sites in full."
          schedules={form.schedules} onChange={(v) => set('schedules', v)} defaultSchedule={DEFAULT_SCHEDULE}
          onBack={() => setStep(2)} onSave={handleSave} saving={saving} isEdit={isEdit} />
      )}
    </WizardShell>
  );
}
