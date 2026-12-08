import { describe, it, expect, vi } from 'vitest';
import {
  LINKED_ACCOUNT_FIELDS, linkedFieldOf, linkedValueSql, linkedCellValue, fetchLinkedAccounts,
} from './linkedFields.js';

const P1 = '11111111-1111-1111-1111-111111111111';
const P2 = '22222222-2222-2222-2222-222222222222';

describe('linked account fields', () => {
  it('names a field only from its own list', () => {
    expect(linkedFieldOf('department')).toEqual({ field: 'department', label: 'Department' });
    expect(linkedFieldOf('extendedAttributes')).toBeNull();
    expect(linkedFieldOf('__proto__')).toBeNull();
    expect(LINKED_ACCOUNT_FIELDS.map(f => f.field)).toContain('email');
  });

  it('reads a field on the alias, and a yes/no field as Yes / No', () => {
    expect(linkedValueSql('jobTitle', 'rp')).toBe('rp."jobTitle"');
    expect(linkedValueSql('accountEnabled', 'mgr'))
      .toBe(`(CASE mgr."accountEnabled" WHEN true THEN 'Yes' WHEN false THEN 'No' END)`);
  });

  it('refuses a field off the list and an alias that is not a plain name', () => {
    expect(linkedValueSql('photo', 'rp')).toBeNull();
    expect(linkedValueSql('department', 'rp"; --')).toBeNull();
    expect(linkedValueSql('department', 'Rp')).toBeNull();
  });

  it('shows a cell value as text, a boolean as Yes / No, and nothing as null', () => {
    expect(linkedCellValue('department', 'Finance')).toBe('Finance');
    expect(linkedCellValue('accountEnabled', true)).toBe('Yes');
    expect(linkedCellValue('accountEnabled', false)).toBe('No');
    expect(linkedCellValue('employeeId', 4410)).toBe('4410');
    expect(linkedCellValue('department', '')).toBeNull();
    expect(linkedCellValue('department', null)).toBeNull();
    expect(linkedCellValue('department', undefined)).toBeNull();
  });
});

describe('fetchLinkedAccounts', () => {
  it('reads every listed field of the accounts in one statement, each id once', async () => {
    const conn = { query: vi.fn().mockResolvedValue({ rows: [{ id: P1, department: 'Finance' }, { id: P2, department: 'IT' }] }) };
    const map = await fetchLinkedAccounts(conn, [P1, P2, P1, 'source:Grace', null]);
    expect(conn.query).toHaveBeenCalledTimes(1);
    const [sql, params] = conn.query.mock.calls[0];
    expect(params).toEqual([[P1, P2]]);
    for (const { field } of LINKED_ACCOUNT_FIELDS) expect(sql).toContain(`p."${field}"`);
    expect(sql).toContain('p.id = ANY($1::uuid[])');
    expect(map.get(P2)).toEqual({ id: P2, department: 'IT' });
  });

  it('asks nothing when no id names an account', async () => {
    const conn = { query: vi.fn() };
    expect(await fetchLinkedAccounts(conn, ['source:Gone', 42])).toEqual(new Map());
    expect(await fetchLinkedAccounts(conn, undefined)).toEqual(new Map());
    expect(conn.query).not.toHaveBeenCalled();
  });
});
