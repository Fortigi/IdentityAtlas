import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../db/columnCache.js', () => ({ discoverExtendedAttrKeys: vi.fn() }));
vi.mock('./attributeLabels.js', async (orig) => ({ ...(await orig()), getAttributeLabels: vi.fn(async () => ({})) }));
import { discoverExtendedAttrKeys } from '../db/columnCache.js';
import { getAttributeLabels } from './attributeLabels.js';
import {
  LINKED_ACCOUNT_FIELDS, linkedFieldOf, linkedValueSql, linkedCellValue, fetchLinkedAccounts,
  linkedAccountValue, linkedAccountFieldList, clearLinkedFieldCache,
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
    expect(sql).toContain('p."extendedAttributes"');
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

describe('linked account attributes (ext.<key>)', () => {
  it('is a linked field when extKeys accepts the key, read from the account\'s attributes', () => {
    expect(linkedFieldOf('ext.Cost Center')).toEqual({ field: 'ext.Cost Center', label: 'Cost Center', extKey: 'Cost Center' });
    expect(linkedValueSql('ext.Cost Center', 'rp')).toBe(`(rp."extendedAttributes"->>'Cost Center')`);
    expect(linkedFieldOf("ext.a'b")).toBeNull();
    expect(linkedValueSql('ext.a"b', 'rp')).toBeNull();
  });

  it('reads an account row\'s value as a cell shows it', () => {
    const account = { department: 'IT', accountEnabled: false, extendedAttributes: { costCenter: ' 4410 ', n: 7, nested: { a: 1 }, blank: '' } };
    expect(linkedAccountValue(account, 'department')).toBe('IT');
    expect(linkedAccountValue(account, 'accountEnabled')).toBe('No');
    expect(linkedAccountValue(account, 'ext.costCenter')).toBe('4410');
    expect(linkedAccountValue(account, 'ext.n')).toBe('7');
    expect(linkedAccountValue(account, 'ext.nested')).toBe('{"a":1}');
    expect(linkedAccountValue(account, 'ext.blank')).toBeNull();
    expect(linkedAccountValue(account, 'ext.constructor')).toBeNull();
    expect(linkedAccountValue({ extendedAttributes: null }, 'ext.x')).toBeNull();
    expect(linkedAccountValue(account, 'photo')).toBeNull();
    expect(linkedAccountValue(null, 'department')).toBeNull();
  });
});

describe('linkedAccountFieldList', () => {
  beforeEach(() => { clearLinkedFieldCache(); vi.mocked(discoverExtendedAttrKeys).mockReset(); });

  it('offers the core fields, then the accounts\' attributes with their labels, and caches the discovery', async () => {
    vi.mocked(discoverExtendedAttrKeys).mockResolvedValue(['costCenter', 'extension_0123456789abcdef0123456789abcdef_badge']);
    vi.mocked(getAttributeLabels).mockResolvedValue({ costCenter: 'Cost center' });
    const list = await linkedAccountFieldList();
    expect(list.slice(0, LINKED_ACCOUNT_FIELDS.length)).toEqual(LINKED_ACCOUNT_FIELDS);
    expect(list.slice(LINKED_ACCOUNT_FIELDS.length)).toEqual([
      { field: 'ext.costCenter', label: 'Cost center' },
      { field: 'ext.extension_0123456789abcdef0123456789abcdef_badge', label: 'badge (ext)' },
    ]);
    await linkedAccountFieldList();
    expect(discoverExtendedAttrKeys).toHaveBeenCalledTimes(1);
    expect(discoverExtendedAttrKeys).toHaveBeenCalledWith('Principals');
  });

  it('still offers the core fields when discovery fails, and tries again next time', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(discoverExtendedAttrKeys).mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce([]);
    expect(await linkedAccountFieldList()).toEqual(LINKED_ACCOUNT_FIELDS);
    expect(await linkedAccountFieldList()).toEqual(LINKED_ACCOUNT_FIELDS);
    expect(discoverExtendedAttrKeys).toHaveBeenCalledTimes(2);
  });
});
