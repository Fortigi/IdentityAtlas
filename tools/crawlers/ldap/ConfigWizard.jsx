import { useState } from 'react';
import { canSubmitCredentials, buildCredentialFields } from '@ui/utils/crawlerCredentials';
import useCredentialFields from '@ui/components/crawler/useCredentialFields';
import useCrawlerSave from '@ui/components/crawler/useCrawlerSave';
import { CrawlerField, OptionList, WizardNav } from '@ui/components/crawler/wizardFields';
import { BindCrawlerWizard } from '@ui/components/crawler/wizardSteps';
import {
  OBJECT_OPTIONS, SECURITY_MODES, buildLdapConfigPayload, canSubmitConnection, defaultPort,
  isValidBaseDn, isValidCaPem, isValidPort, objectSelectionWarning, seedWizardState,
} from './wizardLogic.js';

const CRAWLER_TYPE = 'ldap';

// A simple bind is a name + password — the pair the shared BasicAuth credential
// set collects and vaults. The config has no authMethod field.
const AUTH_METHOD = 'BasicAuth';

const STEP_LABELS = ['Connection', 'Bind account', 'Objects', 'Schedule'];

const SKIP_CERT_OPTION = [
  { key: 'skipCertificateValidation', label: 'Accept any server certificate', description: 'still encrypted, but no longer proves it is your domain controller — labs only' },
];

// ─── Step 1 — Connection ──────────────────────────────────────────────────────

export function ConnectionStep({ fields: f, onNext, nextDisabled }) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const tls = f.security !== 'none';
  return (
    <div className="space-y-4">
      <CrawlerField label="Crawler Name" value={f.displayName} onChange={f.setDisplayName} placeholder="Active Directory" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="md:col-span-2">
          <CrawlerField
            label="Domain controller" mono value={f.host} onChange={f.setHost} placeholder="dc01.corp.local"
            hint="Use the name on the domain controller's certificate for LDAPS"
          />
        </div>
        <CrawlerField
          label="Port" optional mono value={f.port} onChange={f.setPort} placeholder={String(defaultPort(f.security))}
          hint={isValidPort(f.port) ? `Blank = ${defaultPort(f.security)}` : 'Enter a port between 1 and 65535'}
        />
      </div>
      <CrawlerField
        label="Base DN" mono value={f.baseDn} onChange={f.setBaseDn} placeholder="DC=corp,DC=local"
        hint={!f.baseDn || isValidBaseDn(f.baseDn) ? 'Everything below this point is read' : 'Write it as DC=corp,DC=local or OU=Staff,DC=corp,DC=local'}
      />
      <div>
        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Connection security</label>
        <OptionList options={SECURITY_MODES} name="security" selected={f.security} onSelect={key => f.setSecurity(key)} />
      </div>
      {tls && (
        <>
          <CrawlerField
            label="CA certificate" optional mono rows={5} value={f.caCertificate} onChange={f.setCaCertificate}
            placeholder="-----BEGIN CERTIFICATE-----"
            hint={isValidCaPem(f.caCertificate)
              ? 'PEM of the CA that issued the domain controller certificate (an enterprise CA the worker does not already trust)'
              : 'Paste a PEM certificate: -----BEGIN CERTIFICATE----- … -----END CERTIFICATE-----'}
          />
          <OptionList
            options={SKIP_CERT_OPTION} type="checkbox" name="certificateOptions"
            selected={{ skipCertificateValidation: f.skipCertificateValidation }}
            onSelect={(_, checked) => f.setSkipCertificateValidation(checked)}
          />
        </>
      )}

      <div className="border-t border-gray-200 dark:border-gray-700 pt-4">
        <button type="button" onClick={() => setShowAdvanced(a => !a)} className="text-sm text-indigo-600 dark:text-indigo-400 hover:underline">
          {showAdvanced ? '▲ Hide' : '▶ Advanced (paging, timeout, system name)'}
        </button>
        {showAdvanced && (
          <div className="mt-3 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <CrawlerField label="Page size" type="number" value={f.pageSize} onChange={f.setPageSize} hint="Objects per LDAP page (default 500; AD allows up to 1000)" />
              <CrawlerField label="Timeout (seconds)" type="number" value={f.timeoutSeconds} onChange={f.setTimeoutSeconds} hint="Per LDAP request (default 120)" />
            </div>
            <CrawlerField
              label="System name" optional value={f.systemName} onChange={f.setSystemName} placeholder="Corp AD"
              hint="How this directory is labelled in Identity Atlas. Leave blank to use the crawler name above."
            />
          </div>
        )}
      </div>
      <WizardNav onNext={onNext} nextDisabled={nextDisabled} />
    </div>
  );
}

// ─── Wizard ───────────────────────────────────────────────────────────────────

export default function LdapConfigWizard({ onComplete, onCancel, initialConfig, isEdit, authFetch }) {
  // The password starts blank on edit — blank = keep the vaulted value.
  const seed = seedWizardState(initialConfig);
  const [step, setStep] = useState(1);
  const [displayName, setDisplayName] = useState(seed.displayName);
  const [host, setHost] = useState(seed.host);
  const [port, setPort] = useState(seed.port);
  const [security, setSecurity] = useState(seed.security);
  const [baseDn, setBaseDn] = useState(seed.baseDn);
  const [caCertificate, setCaCertificate] = useState(seed.caCertificate);
  const [skipCertificateValidation, setSkipCertificateValidation] = useState(seed.skipCertificateValidation);
  const [systemName, setSystemName] = useState(seed.systemName);
  const [pageSize, setPageSize] = useState(seed.pageSize);
  const [timeoutSeconds, setTimeoutSeconds] = useState(seed.timeoutSeconds);
  const [selectedObjects, setSelectedObjects] = useState(seed.selectedObjects);
  const [schedules, setSchedules] = useState(seed.schedules);
  const { creds, setCred } = useCredentialFields(initialConfig);
  const connectionFields = {
    displayName, setDisplayName, host, setHost, port, setPort, security, setSecurity, baseDn, setBaseDn,
    caCertificate, setCaCertificate, skipCertificateValidation, setSkipCertificateValidation,
    systemName, setSystemName, pageSize, setPageSize, timeoutSeconds, setTimeoutSeconds,
  };

  const { save, saving, error } = useCrawlerSave({
    authFetch, crawlerType: CRAWLER_TYPE, configId: initialConfig?.id, onComplete,
  });

  const canStep1 = canSubmitConnection({ displayName, host, port, baseDn, caCertificate });
  const canStep2 = canSubmitCredentials(AUTH_METHOD, creds, isEdit);
  const selectionWarning = objectSelectionWarning(selectedObjects);
  const canStep3 = !(selectionWarning && selectionWarning.startsWith('Select'));

  const handleSave = async () => {
    const configPayload = buildLdapConfigPayload({
      host, port, security, baseDn, caCertificate, skipCertificateValidation,
      systemName, pageSize, timeoutSeconds, selectedObjects, schedules,
    });
    Object.assign(configPayload, buildCredentialFields(AUTH_METHOD, creds));
    await save(displayName, configPayload);
  };

  return (
    <BindCrawlerWizard
      title={`${isEdit ? 'Edit' : 'Add'} Active Directory (LDAP) Crawler`}
      stepLabels={STEP_LABELS} step={step} setStep={setStep} isEdit={isEdit} error={error} onCancel={onCancel}
      connection={<ConnectionStep fields={connectionFields} onNext={() => setStep(2)} nextDisabled={!canStep1} />}
      credentials={{
        intro: <>A read-only account is enough: any domain user can read users, groups and memberships.
          Give the name as <code>reader@corp.local</code>, <code>CORPeader</code> or a distinguished name.</>,
        authMethod: AUTH_METHOD, values: creds, onChange: setCred,
        placeholders: { username: 'svc-identityatlas@corp.local' }, nextDisabled: !canStep2,
      }}
      schedule={{
        intro: 'Schedule automatic syncs. Every run is a full read of the directory.',
        schedules, onChange: setSchedules, saving, onSave: handleSave,
      }}
    >
      <div className="space-y-4">
        <p className="text-sm text-gray-500 dark:text-gray-400">
          What to read. Every run reads the selection in full and removes what the directory no longer has.
        </p>
        <OptionList
          options={OBJECT_OPTIONS} type="checkbox" name="selectedObjects" selected={selectedObjects}
          onSelect={(key, checked) => setSelectedObjects(prev => ({ ...prev, [key]: checked }))}
        />
        {selectionWarning && <p className="text-xs text-amber-600 dark:text-amber-400">{selectionWarning}</p>}
        <WizardNav onBack={() => setStep(2)} onNext={() => setStep(4)} nextDisabled={!canStep3} />
      </div>
    </BindCrawlerWizard>
  );
}
