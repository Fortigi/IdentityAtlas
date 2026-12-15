/**
 * Unit tests for the Odoo wizard's extracted pure logic — the "sync something"
 * gate and the saved-config builder. These are the branches a render smoke test
 * can't reach (no handlers fire), where a regression would let a sync-nothing
 * config through or drop a setting on save. Runs under the UI's vitest.
 */
import { describe, it, expect } from 'vitest';
import { canSubmitObjects, buildOdooConfig } from './ConfigWizard.jsx';

describe('canSubmitObjects', () => {
  it('needs employees or departments', () => {
    expect(canSubmitObjects({ employees: true })).toBe(true);
    expect(canSubmitObjects({ departments: true })).toBe(true);
  });
  it('refuses former employees alone, nothing at all, and no selection', () => {
    expect(canSubmitObjects({ formerEmployees: true })).toBe(false);
    expect(canSubmitObjects({ employmentHistory: true })).toBe(false);
    expect(canSubmitObjects({})).toBe(false);
    expect(canSubmitObjects(null)).toBe(false);
  });
});

describe('buildOdooConfig', () => {
  const base = {
    baseUrl: ' https://hr.example.com// ', database: '', systemName: '', employeeIdField: '', pageSize: '',
    selectedObjects: { employees: true, formerEmployees: true, departments: false }, schedules: [], network: {},
  };

  it('trims the URL, defaults the field and page size, and omits blank optional keys', () => {
    const c = buildOdooConfig(base);
    expect(c.baseUrl).toBe('https://hr.example.com');
    expect(c.employeeIdField).toBe('barcode');
    expect(c.pageSize).toBe(500);
    expect(c).not.toHaveProperty('database');
    expect(c).not.toHaveProperty('systemName');
    expect(c).not.toHaveProperty('schedules');
  });

  it('always writes both network opt-ins, so switching one off on edit sticks', () => {
    expect(buildOdooConfig(base)).toMatchObject({ allowPrivateNetwork: false, allowInsecureHttp: false });
    expect(buildOdooConfig({ ...base, network: { allowPrivateNetwork: true } }).allowPrivateNetwork).toBe(true);
  });

  it('keeps former employees off when employees are off — they only widen the employee read', () => {
    const c = buildOdooConfig({ ...base, selectedObjects: { employees: false, formerEmployees: true, departments: true } });
    expect(c.selectedObjects).toEqual({ employees: false, formerEmployees: false, departments: true, employmentHistory: false });
  });

  it('keeps employment history only with employees: it is their history', () => {
    const on = { employees: true, formerEmployees: false, departments: false, employmentHistory: true };
    expect(buildOdooConfig({ ...base, selectedObjects: on }).selectedObjects.employmentHistory).toBe(true);
    expect(buildOdooConfig({ ...base, selectedObjects: { ...on, employees: false } }).selectedObjects.employmentHistory).toBe(false);
    expect(buildOdooConfig({ ...base, selectedObjects: { ...on, employmentHistory: false } }).selectedObjects.employmentHistory).toBe(false);
  });

  it('names the manager field on versions: the default when not given, the trimmed name, or none when blanked', () => {
    expect(buildOdooConfig(base).versionManagerField).toBe('x_manager_id');
    expect(buildOdooConfig({ ...base, versionManagerField: ' x_studio_manager ' }).versionManagerField).toBe('x_studio_manager');
    expect(buildOdooConfig({ ...base, versionManagerField: '  ' }).versionManagerField).toBe('');
  });

  it('writes the optional settings when given', () => {
    const c = buildOdooConfig({
      ...base, database: ' iidemos ', systemName: ' HR ', employeeIdField: ' identification_id ', pageSize: '200',
      schedules: [{ frequency: 'daily', hour: 3 }],
    });
    expect(c).toMatchObject({ database: 'iidemos', systemName: 'HR', employeeIdField: 'identification_id', pageSize: 200 });
    expect(c.schedules).toHaveLength(1);
  });
});
