// Former members from the employment history — the pure parts and the read's
// contract with the database (the SQL itself runs in
// contract-tests/contextFormerEmployment.contract.test.js).
import { describe, it, expect, vi } from 'vitest';
import {
  loadFormerEmployment, formerEmploymentRow, employmentKey, FORMER_EMPLOYMENT_SQL, FORMER_EMPLOYMENT_LIMIT,
} from './employmentHistory.js';

const ANN = 'aaaaaaaa-0000-4000-8000-000000000001';
const row = (over = {}) => ({
  identityId: ANN, displayName: 'Ann Moved', email: 'ann@example.test', currentJobTitle: 'Account Manager', currentDepartment: 'Sales',
  from: '2020-01-01', to: '2024-01-01', stints: 2, jobTitle: 'Support Engineer',
  nextDepartment: 'Sales', nextContextId: 'cccccccc-0000-4000-8000-000000000009',
  nextManagerIdentityId: 'bbbbbbbb-0000-4000-8000-000000000002', nextManagerName: 'Noa Next', hasNext: true, ...over,
});

describe('formerEmploymentRow', () => {
  it('splits who the person is now from what the record says of their time here', () => {
    expect(formerEmploymentRow(row())).toEqual({
      identityId: ANN, displayName: 'Ann Moved', email: 'ann@example.test', jobTitle: 'Account Manager', department: 'Sales',
      employment: {
        from: '2020-01-01', to: '2024-01-01', stints: 2, jobTitle: 'Support Engineer', by: 'unit',
        next: { department: 'Sales', contextId: 'cccccccc-0000-4000-8000-000000000009', managerIdentityId: 'bbbbbbbb-0000-4000-8000-000000000002', managerName: 'Noa Next' },
      },
    });
  });

  it('next is null when the record ends here, whatever the empty next columns hold', () => {
    const r = formerEmploymentRow(row({ hasNext: false, nextDepartment: null, nextContextId: null, nextManagerIdentityId: null, nextManagerName: null }));
    expect(r.employment.next).toBeNull();
  });

  it('says which rule made them a member: the period\'s unit, or its manager', () => {
    expect(formerEmploymentRow(row({ byManager: true })).employment.by).toBe('manager');
    expect(formerEmploymentRow(row({ byManager: false })).employment.by).toBe('unit');
  });

  it('a next period without department or manager is still a next period', () => {
    const r = formerEmploymentRow(row({ nextDepartment: null, nextContextId: null, nextManagerIdentityId: null, nextManagerName: null }));
    expect(r.employment.next).toEqual({ department: null, contextId: null, managerIdentityId: null, managerName: null });
  });

  it('missing name, mail and titles become empty or null, never undefined', () => {
    const r = formerEmploymentRow(row({ displayName: null, email: undefined, currentJobTitle: undefined, currentDepartment: undefined, jobTitle: undefined }));
    expect(r).toMatchObject({ displayName: '', email: null, jobTitle: null, department: null });
    expect(r.employment.jobTitle).toBeNull();
  });
});

describe('loadFormerEmployment', () => {
  it('reads once, for the context, and keys each person as the People overview does', async () => {
    const db = { query: vi.fn(async () => ({ rows: [row(), row({ identityId: 'aaaaaaaa-0000-4000-8000-000000000002', displayName: 'Ben Twice' })] })) };
    const out = await loadFormerEmployment(db, { id: 'ctx-1', targetType: 'Identity' });
    expect(db.query).toHaveBeenCalledTimes(1);
    expect(db.query).toHaveBeenCalledWith(FORMER_EMPLOYMENT_SQL, ['ctx-1', 'person-manager-hierarchy']);
    expect([...out.keys()]).toEqual([`identityId:${ANN}`, 'identityId:aaaaaaaa-0000-4000-8000-000000000002']);
    expect(out.get(employmentKey(ANN)).employment.stints).toBe(2);
  });

  it.each(['Principal', 'Resource', 'System'])('a context of %s members is not read at all', async (targetType) => {
    const db = { query: vi.fn() };
    const out = await loadFormerEmployment(db, { id: 'ctx-1', targetType });
    expect(out.size).toBe(0);
    expect(db.query).not.toHaveBeenCalled();
  });
});

describe('FORMER_EMPLOYMENT_SQL', () => {
  it('is capped, and leaves out whoever the context lists now', () => {
    expect(FORMER_EMPLOYMENT_SQL).toContain(`LIMIT ${FORMER_EMPLOYMENT_LIMIT}`);
    expect(FORMER_EMPLOYMENT_SQL).toMatch(/NOT EXISTS \(SELECT 1 FROM "ContextMembers" cm WHERE cm."contextId" = \$1/);
    expect(FORMER_EMPLOYMENT_LIMIT).toBe(5000);
    // The manager rule is keyed to the plugin that built the node (a bind), never to a contextType literal.
    expect(FORMER_EMPLOYMENT_SQL).toContain('a.name = $2');
    expect(FORMER_EMPLOYMENT_SQL).not.toMatch(/"contextType"/);
  });
});
