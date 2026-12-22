// Completeness guard for the principal-types vocabulary's SEMANTIC fields (#1887).
//
// `nonHuman` and `riskClass` are what account linking, the access graph and risk
// scoring now read instead of three hand-kept lists that disagreed with each
// other: the orphan filter lacked WorkloadIdentity, the graph's twin lacked
// MachineAccount, and the risk engine kept a fifth spelling inline. Deriving
// from the entry fixes that only while every entry HAS them — a missing flag
// would read as `undefined`, i.e. "human, and fine to correlate to a person",
// which is the silent default the issue was written to prevent.
//
// So each field is asserted per entry, naming the entry and the field, and the
// flags' meanings are pinned per type rather than counted: a flag flipped by
// accident is the whole failure mode.

import { describe, it, expect } from 'vitest';
import { PRINCIPAL_TYPES, PRINCIPAL_TYPE_ENTRIES } from './validation.js';

const RISK_CLASSES = ['human', 'agent'];

describe('every principal type carries its semantic fields', () => {
  it('has one entry per value, in vocabulary order', () => {
    expect(PRINCIPAL_TYPE_ENTRIES.map(e => e.value)).toEqual(PRINCIPAL_TYPES);
  });

  it.each(PRINCIPAL_TYPE_ENTRIES.map(e => [e.value, e]))('%s declares nonHuman', (value, entry) => {
    expect(
      typeof entry.nonHuman,
      `principal-types.json: the "${value}" entry is missing the required "nonHuman" field. `
      + 'Account linking and the access graph derive from it; leaving it out would quietly make '
      + `${value} a person's account that linking should attach.`,
    ).toBe('boolean');
  });

  it.each(PRINCIPAL_TYPE_ENTRIES.map(e => [e.value, e]))('%s declares riskClass', (value, entry) => {
    expect(
      RISK_CLASSES,
      `principal-types.json: the "${value}" entry is missing the required "riskClass" field `
      + `(one of ${RISK_CLASSES.join(', ')}). Risk scoring picks its classifier set from it.`,
    ).toContain(entry.riskClass);
  });

  // The two fields answer different questions, so they are allowed to disagree —
  // but today they do not, and a future entry where they diverge must be a
  // decision somebody made, not a copy-paste slip. Asserted as the per-type
  // table rather than as `nonHuman === (riskClass === 'agent')`, which would
  // make them one flag with two names.
  it('says which accounts are nobody\'s, and which risk class each is scored in', () => {
    const table = Object.fromEntries(PRINCIPAL_TYPE_ENTRIES.map(e => [e.value, [e.nonHuman, e.riskClass]]));
    expect(table).toEqual({
      User:             [false, 'human'],
      ServicePrincipal: [true, 'agent'],
      ManagedIdentity:  [true, 'agent'],
      WorkloadIdentity: [true, 'agent'],
      AIAgent:          [true, 'agent'],
      ExternalUser:     [false, 'human'],
      SharedMailbox:    [false, 'human'],
      MachineAccount:   [true, 'agent'],
    });
  });

  it('freezes the entries, so a consumer cannot edit what every other one reads', () => {
    expect(Object.isFrozen(PRINCIPAL_TYPE_ENTRIES[0])).toBe(true);
    expect(() => { PRINCIPAL_TYPE_ENTRIES[0].nonHuman = true; }).toThrow();
  });
});
