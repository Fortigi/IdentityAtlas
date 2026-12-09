import { useState } from 'react';
import { canSubmitCredentials, buildCredentialFields } from '@ui/utils/crawlerCredentials';
import useCredentialFields from '@ui/components/crawler/useCredentialFields';
import useCrawlerSave from '@ui/components/crawler/useCrawlerSave';
import { CrawlerField, OptionList, WizardNav } from '@ui/components/crawler/wizardFields';
import { BindCrawlerWizard } from '@ui/components/crawler/wizardSteps';
import {
  buildFileShareConfigPayload, canSubmitConnection, canSubmitScope, deriveBaseDn, isValidBaseDn,
  isValidSidList, seedWizardState,
} from './wizardLogic.js';

const CRAWLER_TYPE = 'fileshare';

// An SMB logon is a name + password — the pair the shared BasicAuth credential
// set collects and vaults.
const AUTH_METHOD = 'BasicAuth';

const STEP_LABELS = ['Server', 'Account', 'Shares', 'Schedule'];

const HIDDEN_OPTION = [
  { key: 'includeHiddenShares', label: 'Include hidden shares', description: 'shares whose name ends in $, including C$ and ADMIN$' },
];

// ─── Step 1 — Server ──────────────────────────────────────────────────────────

export function ServerStep({ fields: f, onNext, nextDisabled }) {
  const derived = deriveBaseDn(f.host);
  let dnHint = 'Base DN of your Active Directory crawler, e.g. DC=corp,DC=local';
  if (!isValidBaseDn(f.directoryBaseDn)) dnHint = 'Write it as DC=corp,DC=local';
  else if (derived) dnHint = `Blank = ${derived}, from the host name`;
  else if (f.host) dnHint = 'Required: the host name does not carry a domain';
  return (
    <div className="space-y-4">
      <CrawlerField label="Crawler Name" value={f.displayName} onChange={f.setDisplayName} placeholder="File shares" />
      <CrawlerField
        label="File server" mono value={f.host} onChange={f.setHost} placeholder="fs01.corp.local"
        hint="Host name of the Windows (or Samba) server whose shares are read over SMB"
      />
      <CrawlerField
        label="Active Directory" optional={!!derived} mono value={f.directoryBaseDn} onChange={f.setDirectoryBaseDn}
        placeholder={derived || 'DC=corp,DC=local'} hint={dnHint}
      />
      <p className="text-xs text-gray-500 dark:text-gray-400">
        Permissions name accounts by SID. They are matched to the accounts and groups the Active Directory crawler
        loaded, so set that crawler up first.
      </p>
      <CrawlerField
        label="System name" optional value={f.systemName} onChange={f.setSystemName} placeholder="FS01"
        hint="How this file server is labelled in Identity Atlas. Leave blank to use the crawler name above."
      />
      <WizardNav onNext={onNext} nextDisabled={nextDisabled} />
    </div>
  );
}

// ─── Step 3 — Shares ──────────────────────────────────────────────────────────

export function SharesStep({ fields: f, onBack, onNext, nextDisabled }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <CrawlerField label="Only these shares" optional mono rows={4} value={f.includeShares} onChange={f.setIncludeShares} hint="One per line. Blank = every disk share" />
        <CrawlerField label="Skip these shares" optional mono rows={4} value={f.excludeShares} onChange={f.setExcludeShares} hint="One per line" />
      </div>
      <OptionList
        options={HIDDEN_OPTION} type="checkbox" name="hiddenShares" selected={{ includeHiddenShares: f.includeHiddenShares }}
        onSelect={(_, checked) => f.setIncludeHiddenShares(checked)}
      />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <CrawlerField label="Folder depth" type="number" value={f.maxDepth} onChange={f.setMaxDepth} hint="Levels below each share (0 = share root only)" />
        <CrawlerField label="Folder limit" type="number" value={f.maxFolders} onChange={f.setMaxFolders} hint="A server with more folders fails the run instead of loading half of it" />
      </div>
      <CrawlerField
        label="Ignore these accounts (SIDs)" optional mono rows={2} value={f.excludeTrusteeSids} onChange={f.setExcludeTrusteeSids}
        hint={isValidSidList(f.excludeTrusteeSids) ? 'Typically the read account itself, if it was given access to every folder' : 'One SID per line, like S-1-5-21-…-1105'}
      />
      <WizardNav onBack={onBack} onNext={onNext} nextDisabled={nextDisabled} />
    </div>
  );
}

// ─── Wizard ───────────────────────────────────────────────────────────────────

export default function FileShareConfigWizard({ onComplete, onCancel, initialConfig, isEdit, authFetch }) {
  const seed = seedWizardState(initialConfig);
  const [step, setStep] = useState(1);
  const [displayName, setDisplayName] = useState(seed.displayName);
  const [host, setHost] = useState(seed.host);
  const domain = seed.domain;
  const [directoryBaseDn, setDirectoryBaseDn] = useState(seed.directoryBaseDn);
  const [systemName, setSystemName] = useState(seed.systemName);
  const [includeShares, setIncludeShares] = useState(seed.includeShares);
  const [excludeShares, setExcludeShares] = useState(seed.excludeShares);
  const [includeHiddenShares, setIncludeHiddenShares] = useState(seed.includeHiddenShares);
  const [maxDepth, setMaxDepth] = useState(seed.maxDepth);
  const [maxFolders, setMaxFolders] = useState(seed.maxFolders);
  const [excludeTrusteeSids, setExcludeTrusteeSids] = useState(seed.excludeTrusteeSids);
  const [schedules, setSchedules] = useState(seed.schedules);
  const { creds, setCred } = useCredentialFields(initialConfig);

  const serverFields = { displayName, setDisplayName, host, setHost, directoryBaseDn, setDirectoryBaseDn, systemName, setSystemName };
  const shareFields = {
    includeShares, setIncludeShares, excludeShares, setExcludeShares, includeHiddenShares, setIncludeHiddenShares,
    maxDepth, setMaxDepth, maxFolders, setMaxFolders, excludeTrusteeSids, setExcludeTrusteeSids,
  };

  const { save, saving, error } = useCrawlerSave({ authFetch, crawlerType: CRAWLER_TYPE, configId: initialConfig?.id, onComplete });

  const handleSave = async () => {
    const configPayload = buildFileShareConfigPayload({
      host, domain, directoryBaseDn, includeShares, excludeShares, includeHiddenShares,
      maxDepth, maxFolders, excludeTrusteeSids, systemName, schedules,
    });
    Object.assign(configPayload, buildCredentialFields(AUTH_METHOD, creds));
    await save(displayName, configPayload);
  };

  return (
    <BindCrawlerWizard
      title={`${isEdit ? 'Edit' : 'Add'} File Shares (SMB) Crawler`}
      stepLabels={STEP_LABELS} step={step} setStep={setStep} isEdit={isEdit} error={error} onCancel={onCancel}
      connection={<ServerStep fields={serverFields} onNext={() => setStep(2)} nextDisabled={!canSubmitConnection({ displayName, host, directoryBaseDn })} />}
      credentials={{
        intro: <>Share permissions can only be read by a local administrator of the server (on a domain controller:
          a member of Server Operators). NTFS permissions need <em>Read permissions</em> and <em>List folder</em> on every
          folder. Give the name as <code>CORP\reader</code> or <code>reader@corp.local</code>.</>,
        authMethod: AUTH_METHOD, values: creds, onChange: setCred,
        placeholders: { username: 'CORP\\svc-identityatlas-fs' }, nextDisabled: !canSubmitCredentials(AUTH_METHOD, creds, isEdit),
      }}
      schedule={{
        intro: 'Schedule automatic syncs. Every run reads the selected shares in full.',
        schedules, onChange: setSchedules, saving, onSave: handleSave,
      }}
    >
      <SharesStep
        fields={shareFields} onBack={() => setStep(2)} onNext={() => setStep(4)}
        nextDisabled={!canSubmitScope({ maxDepth, maxFolders, excludeTrusteeSids })}
      />
    </BindCrawlerWizard>
  );
}
