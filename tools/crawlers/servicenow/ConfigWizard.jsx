import { useState } from 'react';
import WizardShell from '@ui/components/WizardShell';
import CredentialFields from '@ui/components/crawler/CredentialFields';
import useCredentialFields from '@ui/components/crawler/useCredentialFields';
import useCrawlerSave from '@ui/components/crawler/useCrawlerSave';
import useNetworkAccess from '@ui/components/crawler/useNetworkAccess';
import { CrawlerField, NetworkAccessOptions, OptionList, WizardNav } from '@ui/components/crawler/wizardFields';
import { ScheduleSaveStep } from '@ui/components/crawler/wizardSteps';
import { SECRET_PLACEHOLDER } from '@ui/utils/crawlerCredentials';
import {
  AUTH_METHODS, OBJECT_OPTIONS, buildServiceNowConfigPayload, buildServiceNowCredentialFields,
  canSubmitConnection, canSubmitEntraLink, canSubmitObjects, entraLinkNotice, isValidAnchorField,
  isValidTenantId, objectSelectionWarning, resolveInstanceUrl, seedWizardState,
} from './wizardLogic.js';

const CRAWLER_TYPE = 'servicenow';
const STEPS = [
  { n: 1, label: 'Connection' },
  { n: 2, label: 'Entra link' },
  { n: 3, label: 'What to read' },
  { n: 4, label: 'Schedule' },
];
const NOTICE_CLS = 'text-xs text-amber-600 dark:text-amber-400';

// The OAuth application's fields. The shared CredentialFields' OAuth2CC set also
// asks for a token endpoint, which ServiceNow fixes at <instance>/oauth_token.do.
function OAuthClientFields({ creds, setCred, isEdit }) {
  return (
    <>
      <CrawlerField label="Client ID" mono value={creds.clientId} onChange={v => setCred('clientId', v)} />
      <CrawlerField
        label="Client Secret" type="password" value={creds.clientSecret} onChange={v => setCred('clientSecret', v)}
        placeholder={isEdit ? SECRET_PLACEHOLDER : undefined}
        hint="The token is requested from the instance's /oauth_token.do"
      />
    </>
  );
}

// ─── Step 1 — Connection ──────────────────────────────────────────────────────

export function ConnectionStep({ fields: f, creds, setCred, network, setNetworkFlag, isEdit, onNext, nextDisabled }) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const resolved = resolveInstanceUrl(f.baseUrl);
  return (
    <div className="space-y-4">
      <CrawlerField label="Crawler Name" value={f.displayName} onChange={f.setDisplayName} placeholder="ServiceNow" />
      <CrawlerField
        label="Instance" mono value={f.baseUrl} onChange={f.setBaseUrl} placeholder="https://dev12345.service-now.com"
        hint={resolved ? <>Connects to <code>{resolved}</code></> : 'The instance URL, or just the instance name (dev12345)'}
      />
      <NetworkAccessOptions value={network} onChange={setNetworkFlag} />
      <div>
        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Authentication</label>
        <OptionList options={AUTH_METHODS} name="authMethod" selected={f.authMethod} onSelect={key => f.setAuthMethod(key)} />
      </div>
      <p className="text-sm text-gray-500 dark:text-gray-400">
        {f.authMethod === 'BasicAuth'
          ? <>Since the Brazil release ServiceNow only accepts basic auth for an account with the role{' '}
              <code>snc_basic_auth_api_access</code>, or a web-service-only account.</>
          : 'Register an OAuth application (client credentials) on the instance and give it a read account.'}
        {isEdit && <span className="ml-2 text-xs">(leave the secret blank to keep the stored value)</span>}
      </p>
      {f.authMethod === 'BasicAuth'
        ? <CredentialFields authMethod="BasicAuth" values={creds} onChange={setCred} isEdit={isEdit} placeholders={{ username: 'svc-identityatlas' }} />
        : <OAuthClientFields creds={creds} setCred={setCred} isEdit={isEdit} />}

      <div className="border-t border-gray-200 dark:border-gray-700 pt-4">
        <button type="button" onClick={() => setShowAdvanced(a => !a)} className="text-sm text-indigo-600 dark:text-indigo-400 hover:underline">
          {showAdvanced ? '▲ Hide' : '▶ Advanced (page size, system name)'}
        </button>
        {showAdvanced && (
          <div className="mt-3 space-y-4">
            <CrawlerField label="Page size" type="number" value={f.pageSize} onChange={f.setPageSize} hint="Records per Table API page (100–10000, default 1000)" />
            <CrawlerField
              label="System name" optional value={f.systemName} onChange={f.setSystemName} placeholder="ServiceNow"
              hint="How this instance is labelled in Identity Atlas. Leave blank to use the crawler name above."
            />
          </div>
        )}
      </div>
      <WizardNav onNext={onNext} nextDisabled={nextDisabled} />
    </div>
  );
}

// ─── Step 2 — Entra link ──────────────────────────────────────────────────────

export function EntraLinkStep({ fields: f, notice, onBack, onNext, nextDisabled }) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-500 dark:text-gray-400">
        Accounts and groups that Entra ID provisioned into ServiceNow can be linked to their Entra account or group.
        For that, ServiceNow must store the Entra object id on the user and the group, for example by mapping{' '}
        <code>objectId</code> to <code>u_entra_object_id</code> in the Entra provisioning settings. Only Entra
        accounts and groups Identity Atlas has already loaded are linked.
      </p>
      <CrawlerField
        label="Anchor field" optional mono value={f.entraAnchorField} onChange={f.setEntraAnchorField} placeholder="u_entra_object_id"
        hint={isValidAnchorField(f.entraAnchorField)
          ? 'The user and group field that holds the Entra object id. Leave blank to link nothing.'
          : 'A field name: letters, digits and _ only'}
      />
      <CrawlerField
        label="Entra tenant id" optional mono value={f.entraTenantId} onChange={f.setEntraTenantId}
        placeholder="00000000-0000-0000-0000-000000000000"
        hint={isValidTenantId(f.entraTenantId) ? 'The tenant the anchor field points at' : 'A tenant id is a GUID'}
      />
      {notice && <p className={NOTICE_CLS}>{notice}</p>}
      <WizardNav onBack={onBack} onNext={onNext} nextDisabled={nextDisabled} />
    </div>
  );
}

// ─── Wizard ───────────────────────────────────────────────────────────────────

export default function ServiceNowConfigWizard({ onComplete, onCancel, initialConfig, isEdit, authFetch }) {
  // Secrets start blank on edit — blank = keep the vaulted value.
  const seed = seedWizardState(initialConfig);
  const [step, setStep] = useState(1);
  const [displayName, setDisplayName] = useState(seed.displayName);
  const [baseUrl, setBaseUrl] = useState(seed.baseUrl);
  const [authMethod, setAuthMethod] = useState(seed.authMethod);
  const [entraAnchorField, setEntraAnchorField] = useState(seed.entraAnchorField);
  const [entraTenantId, setEntraTenantId] = useState(seed.entraTenantId);
  const [systemName, setSystemName] = useState(seed.systemName);
  const [pageSize, setPageSize] = useState(seed.pageSize);
  const [selectedObjects, setSelectedObjects] = useState(seed.selectedObjects);
  const [schedules, setSchedules] = useState(seed.schedules);
  const { creds, setCred } = useCredentialFields(initialConfig);
  const { network, setNetworkFlag } = useNetworkAccess(initialConfig);
  const fields = {
    displayName, setDisplayName, baseUrl, setBaseUrl, authMethod, setAuthMethod, systemName, setSystemName,
    pageSize, setPageSize, entraAnchorField, setEntraAnchorField, entraTenantId, setEntraTenantId,
  };

  const { save, saving, error } = useCrawlerSave({
    authFetch, crawlerType: CRAWLER_TYPE, configId: initialConfig?.id, onComplete,
  });

  const canStep1 = canSubmitConnection({ displayName, baseUrl, authMethod, creds, isEdit });
  const canStep2 = canSubmitEntraLink({ entraAnchorField, entraTenantId });
  const selectionWarning = objectSelectionWarning(selectedObjects);
  const linkNotice = entraLinkNotice({ entraAnchorField, entraTenantId, selectedObjects });

  const handleSave = async () => {
    const configPayload = buildServiceNowConfigPayload({
      baseUrl, authMethod, entraAnchorField, entraTenantId, systemName, pageSize, network, selectedObjects, schedules,
    });
    Object.assign(configPayload, buildServiceNowCredentialFields(authMethod, creds));
    await save(displayName, configPayload);
  };

  return (
    <WizardShell
      title={`${isEdit ? 'Edit' : 'Add'} ServiceNow Crawler`} onCancel={onCancel} steps={STEPS}
      currentStep={step} onStepClick={setStep} allowAllSteps={isEdit} error={error}
    >
      {step === 1 && (
        <ConnectionStep
          fields={fields} creds={creds} setCred={setCred} network={network} setNetworkFlag={setNetworkFlag}
          isEdit={isEdit} onNext={() => setStep(2)} nextDisabled={!canStep1}
        />
      )}
      {step === 2 && (
        <EntraLinkStep fields={fields} notice={linkNotice} onBack={() => setStep(1)} onNext={() => setStep(3)} nextDisabled={!canStep2} />
      )}
      {step === 3 && (
        <div className="space-y-4">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            What to read. Every run reads the selection in full and removes what the instance no longer has.
          </p>
          <OptionList
            options={OBJECT_OPTIONS} type="checkbox" name="selectedObjects" selected={selectedObjects}
            onSelect={(key, checked) => setSelectedObjects(prev => ({ ...prev, [key]: checked }))}
          />
          {selectionWarning && <p className={NOTICE_CLS}>{selectionWarning}</p>}
          <WizardNav onBack={() => setStep(2)} onNext={() => setStep(4)} nextDisabled={!canSubmitObjects(selectedObjects)} />
        </div>
      )}
      {step === 4 && (
        <ScheduleSaveStep
          intro="Schedule automatic syncs. Every run is a full read of the instance; a delta schedule runs a full read too."
          schedules={schedules} onChange={setSchedules} saving={saving} onSave={handleSave} isEdit={isEdit}
          onBack={() => setStep(3)}
        />
      )}
    </WizardShell>
  );
}
