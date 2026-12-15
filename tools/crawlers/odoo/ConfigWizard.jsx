import { useState } from 'react';
import useNetworkAccess from '@ui/components/crawler/useNetworkAccess';
import { CrawlerField, NetworkAccessOptions, OptionList, ScheduleList, WizardNav } from '@ui/components/crawler/wizardFields';
import WizardShell from '@ui/components/WizardShell';
import { canSubmitCredentials, buildCredentialFields } from '@ui/utils/crawlerCredentials';
import CredentialFields from '@ui/components/crawler/CredentialFields';
import useCredentialFields from '@ui/components/crawler/useCredentialFields';
import useCrawlerSave from '@ui/components/crawler/useCrawlerSave';

// ─── Constants ────────────────────────────────────────────────────────────────

// Odoo is reached with one API key (a bearer token), so the credential step is
// the shared ApiToken form.
const AUTH_METHOD = 'ApiToken';
const CRAWLER_TYPE = 'odoo';

const SYNC_OPTIONS = [
  { key: 'employees',       label: 'Employees',        description: 'Employees → persons (the HR source of who works here)' },
  { key: 'formerEmployees', label: 'Former employees', description: 'Archived employees → persons marked as former' },
  { key: 'departments',     label: 'Departments',      description: 'The department tree → contexts, with their members and managers' },
  { key: 'employmentHistory', label: 'Employment history', description: 'Earlier departments, job titles and managers of each person, with their dates' },
];

// ─── Pure logic (exported for unit tests) ────────────────────────────────────

// A crawler that syncs nothing would run, report success and quietly delete every
// row it previously wrote, so employees or departments has to be on. Former
// employees alone is not enough: it only widens the employees read. Neither is
// employment history: it is the history of the employees that are read.
export function canSubmitObjects(selectedObjects) {
  return !!(selectedObjects && (selectedObjects.employees || selectedObjects.departments));
}

// Build the saved config blob. The API key is merged in by the caller via
// buildCredentialFields so a blank key keeps the stored value on edit.
export function buildOdooConfig({ baseUrl, database, systemName, employeeIdField, versionManagerField, pageSize, selectedObjects, schedules, network }) {
  const config = {
    baseUrl: (baseUrl || '').trim().replace(/\/+$/, ''),
    // Connector-URL opt-ins — always written, so turning one off on edit sticks.
    allowPrivateNetwork: network?.allowPrivateNetwork === true,
    allowInsecureHttp: network?.allowInsecureHttp === true,
    employeeIdField: (employeeIdField || '').trim() || 'barcode',
    // Always written: a blank field means "this Odoo has no such field", which
    // is different from the default name.
    versionManagerField: (versionManagerField ?? 'x_manager_id').trim(),
    pageSize: parseInt(pageSize, 10) || 500,
    selectedObjects: {
      employees: !!selectedObjects?.employees,
      formerEmployees: !!selectedObjects?.employees && !!selectedObjects?.formerEmployees,
      departments: !!selectedObjects?.departments,
      employmentHistory: !!selectedObjects?.employees && !!selectedObjects?.employmentHistory,
    },
  };
  if (database && database.trim()) config.database = database.trim();
  // System name is an OVERRIDE, so a blank field omits the key entirely: the run
  // then names the system after the crawler.
  if (systemName && systemName.trim()) config.systemName = systemName.trim();
  if (schedules && schedules.length) config.schedules = schedules;
  return config;
}

// ─── Wizard ───────────────────────────────────────────────────────────────────

export default function OdooConfigWizard({ onComplete, onCancel, initialConfig, isEdit, authFetch }) {
  const [step, setStep] = useState(1);
  const [displayName, setDisplayName] = useState(initialConfig?.displayName || 'Odoo HR');
  const [baseUrl, setBaseUrl]         = useState(initialConfig?.baseUrl || '');
  const [database, setDatabase]       = useState(initialConfig?.database || '');
  const [systemName, setSystemName]   = useState(initialConfig?.systemName || '');
  const [employeeIdField, setEmployeeIdField] = useState(initialConfig?.employeeIdField || 'barcode');
  const [versionManagerField, setVersionManagerField] = useState(initialConfig?.versionManagerField ?? 'x_manager_id');
  const [pageSize, setPageSize]       = useState(initialConfig?.pageSize || 500);
  const { creds, setCred } = useCredentialFields(initialConfig);
  const { network, setNetworkFlag } = useNetworkAccess(initialConfig);
  const [selectedObjects, setSelectedObjects] = useState({
    employees: true, formerEmployees: true, departments: true, employmentHistory: true, ...(initialConfig?.selectedObjects || {}),
  });
  const [schedules, setSchedules] = useState(initialConfig?.schedules || []);
  const { save, saving, error } = useCrawlerSave({
    authFetch, crawlerType: CRAWLER_TYPE, configId: initialConfig?.id, onComplete,
  });

  const canStep1 = !!(displayName.trim() && baseUrl.trim());
  const canStep2 = canSubmitCredentials(AUTH_METHOD, creds, isEdit);
  const canStep3 = canSubmitObjects(selectedObjects);

  const handleSave = async () => {
    const configPayload = buildOdooConfig({ baseUrl, database, systemName, employeeIdField, versionManagerField, pageSize, selectedObjects, schedules, network });
    Object.assign(configPayload, buildCredentialFields(AUTH_METHOD, creds));
    await save(displayName, configPayload);
  };

  const steps = [
    { n: 1, label: 'Connection' },
    { n: 2, label: 'API key' },
    { n: 3, label: 'Objects' },
    { n: 4, label: 'Schedule' },
  ];

  return (
    <WizardShell
      title={`${isEdit ? 'Edit' : 'Add'} Odoo HR Crawler`}
      onCancel={onCancel}
      steps={steps}
      error={error}
      allowAllSteps={isEdit}
      currentStep={step}
      onStepClick={setStep}
    >
      {/* 1. Where Odoo runs */}
      {step === 1 && (
        <div className="space-y-4">
          <CrawlerField label="Crawler Name" value={displayName} onChange={setDisplayName} placeholder="Odoo HR" />
          <CrawlerField
            label="Odoo URL" mono value={baseUrl} onChange={setBaseUrl}
            placeholder="https://hr.example.com"
            hint="The address you open Odoo on. Odoo 19 or later is required (the crawler uses its JSON-2 API)."
          />
          <NetworkAccessOptions value={network} onChange={setNetworkFlag} />
          <CrawlerField
            label="Database" optional mono value={database} onChange={setDatabase} placeholder="odoo"
            hint="Only needed when one Odoo server hosts several databases."
          />
          <CrawlerField
            label="System name" optional value={systemName} onChange={setSystemName} placeholder="HR"
            hint="How this source is labelled in Identity Atlas. Leave blank to use the crawler name above."
          />
          <WizardNav onNext={() => setStep(2)} nextDisabled={!canStep1} />
        </div>
      )}

      {/* Step 2 — API key */}
      {step === 2 && (
        <div className="space-y-4">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Create an API key in Odoo under <em>Preferences → Account Security → New API Key</em>, for a user that can read
            Employees and Departments.
            {isEdit && <span className="ml-2 text-xs">(leave the key blank to keep the stored value)</span>}
          </p>
          <CredentialFields authMethod={AUTH_METHOD} values={creds} onChange={setCred} isEdit={isEdit} />
          <WizardNav onBack={() => setStep(1)} onNext={() => setStep(3)} nextDisabled={!canStep2} />
        </div>
      )}

      {/* Step 3 — Objects */}
      {step === 3 && (
        <div className="space-y-5">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Choose what to sync. Persons from Odoo become the people in Identity Atlas; accounts in Entra ID, Active
            Directory and other systems are attached to them by Account Linking, on the employee number.
          </p>
          <OptionList
            options={SYNC_OPTIONS} type="checkbox" grid selected={selectedObjects}
            onSelect={(key, checked) => setSelectedObjects(prev => ({ ...prev, [key]: checked }))}
          />
          {!canStep3 && <p className="text-xs text-amber-600 dark:text-amber-400">Select at least Employees or Departments.</p>}
          <CrawlerField
            label="Employee number field" mono value={employeeIdField} onChange={setEmployeeIdField} placeholder="barcode"
            hint="The Odoo employee field that holds the employee number your other systems store as employeeId. Badge ID (barcode) by default."
          />
          {selectedObjects.employmentHistory && (
            <CrawlerField
              label="Manager field on versions" mono value={versionManagerField} onChange={setVersionManagerField} placeholder="x_manager_id"
              hint="Odoo keeps only today's manager. To read earlier managers, add a field on the employee version (hr.version) that links to the manager of that period, and name it here. Leave empty if there is none."
            />
          )}
          <div className="flex items-center gap-2">
            <label className="text-sm text-gray-700 dark:text-gray-300">Page size</label>
            <input type="number" min="1" value={pageSize} onChange={e => setPageSize(e.target.value)}
              className="w-24 border border-gray-200 rounded px-2 py-1 text-sm bg-white dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200" />
            <span className="text-xs text-gray-500 dark:text-gray-400">records per request (default 500)</span>
          </div>
          <WizardNav onBack={() => setStep(2)} onNext={() => setStep(4)} nextDisabled={!canStep3} />
        </div>
      )}

      {/* Step 4 — Schedule & save */}
      {step === 4 && (
        <div className="space-y-4">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Schedule automatic syncs. Every run is a full sync.
          </p>
          <ScheduleList schedules={schedules} onChange={setSchedules} />
          <div className="border-t border-gray-200 dark:border-gray-700 pt-3 text-xs text-gray-500 dark:text-gray-400 space-y-1">
            <div>Odoo: <span className="font-mono text-gray-700 dark:text-gray-300">{baseUrl || '—'}</span></div>
            <div>Objects: {SYNC_OPTIONS.filter(o => selectedObjects[o.key]).map(o => o.label).join(', ') || 'none'}</div>
          </div>
          <WizardNav
            onBack={() => setStep(3)} onNext={handleSave} nextDisabled={saving}
            nextLabel={saving ? 'Saving…' : isEdit ? 'Save Changes' : 'Add Crawler'}
            nextCls="px-4 py-2 bg-green-600 text-white rounded text-sm hover:bg-green-700 disabled:opacity-50"
          />
        </div>
      )}
    </WizardShell>
  );
}
