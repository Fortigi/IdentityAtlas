import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../db/columnCache.js', () => ({ discoverExtendedAttrKeys: vi.fn() }));
vi.mock('./attributeLabels.js', async (orig) => ({ ...(await orig()), getAttributeLabels: vi.fn(async () => ({})) }));
import { discoverExtendedAttrKeys } from '../db/columnCache.js';
import { getAttributeLabels } from './attributeLabels.js';
import {
  LINKED_ACCOUNT_FIELDS, linkedFieldOf, linkedValueSql, linkedCellValue, fetchLinkedAccounts,
  linkedAccountValue, linkedAccountFieldList, linkedFieldList, clearLinkedFieldCache,
  linkedCoreFields, LINKED_CONTEXT_FIELDS, LINKED_PERSON_FIELDS,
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

describe('linked person fields (an Identities row)', () => {
  beforeEach(() => { clearLinkedFieldCache(); vi.mocked(discoverExtendedAttrKeys).mockReset(); });

  it('names only the fields a person row has, and refuses an unknown target', () => {
    expect(linkedFieldOf('department', 'person')).toEqual({ field: 'department', label: 'Department' });
    expect(linkedFieldOf('accountEnabled', 'person')).toBeNull();
    expect(linkedFieldOf('principalType', 'person')).toBeNull();
    expect(linkedFieldOf('ext.hrGrade', 'person')).toEqual({ field: 'ext.hrGrade', label: 'hrGrade', extKey: 'hrGrade' });
    expect(linkedFieldOf('department', 'constructor')).toBeNull();
    expect(linkedValueSql('email', 'mi', 'person')).toBe('mi."email"');
    expect(linkedValueSql('accountEnabled', 'mi', 'person')).toBeNull();
  });

  it('discovers the persons\' own attributes, labelled as identity attributes, cached apart from the accounts\'', async () => {
    vi.mocked(discoverExtendedAttrKeys).mockImplementation(async (t) => (t === 'Identities' ? ['hrGrade'] : ['costCenter']));
    vi.mocked(getAttributeLabels).mockImplementation(async (target) => (target === 'identity' ? { hrGrade: 'HR grade' } : {}));
    const person = await linkedFieldList('person');
    expect(person.map(f => f.field)).toEqual(['displayName', 'email', 'department', 'jobTitle', 'companyName', 'employeeId', 'ext.hrGrade']);
    expect(person.at(-1).label).toBe('HR grade');
    expect((await linkedFieldList('account')).at(-1)).toEqual({ field: 'ext.costCenter', label: 'costCenter (ext)' });
    await linkedFieldList('person');
    expect(discoverExtendedAttrKeys).toHaveBeenCalledTimes(2);
    expect(await linkedFieldList('nope')).toEqual([]);
  });
});

describe('linked context and role-holder fields (no table of attributes of their own)', () => {
  beforeEach(() => { clearLinkedFieldCache(); vi.mocked(discoverExtendedAttrKeys).mockReset(); });

  it('offers a context its name, type and description, and a holder the person fields', () => {
    expect(linkedCoreFields('context').map(f => f.field)).toEqual(['displayName', 'contextType', 'description']);
    expect(linkedCoreFields('context')).toBe(LINKED_CONTEXT_FIELDS);
    expect(linkedCoreFields('holder')).toBe(LINKED_PERSON_FIELDS);
    expect(linkedCoreFields()).toBe(LINKED_ACCOUNT_FIELDS);
    expect(linkedCoreFields('nope')).toEqual([]);
  });

  it('lists only the core fields, without discovering attributes', async () => {
    vi.mocked(discoverExtendedAttrKeys).mockResolvedValue(['costCenter']);
    expect(await linkedFieldList('context')).toBe(LINKED_CONTEXT_FIELDS);
    expect(await linkedFieldList('holder')).toBe(LINKED_PERSON_FIELDS);
    expect(discoverExtendedAttrKeys).not.toHaveBeenCalled();
  });

  it('reads a context field on the alias and refuses an attribute or an account-only field', () => {
    expect(linkedValueSql('contextType', 'cx', 'context')).toBe('cx."contextType"');
    expect(linkedFieldOf('ext.costCenter', 'context')).toBeNull();
    expect(linkedValueSql('ext.costCenter', 'hop', 'holder')).toBeNull();
    expect(linkedValueSql('accountEnabled', 'hop', 'holder')).toBeNull();
    expect(linkedValueSql('email', 'hop', 'holder')).toBe('hop."email"');
  });
});
