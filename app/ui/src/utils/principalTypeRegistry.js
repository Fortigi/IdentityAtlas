// Principal types, as the UI shows them — ONE registry, read from the closed
// vocabulary (#1887).
//
// Adding a principal type used to mean editing a per-type list or map in each
// of four places: the Users-page tabs, the detail-page badge, the plain word a
// members table prints, and the access graph's icon + chip. They disagreed with
// each other for months at a time. Each of those surfaces now asks this module,
// and the answers come from `tools/crawlers/shared/vocabularies/principal-types.json`
// — the same file the ingest validates against, so a type cannot exist in the
// data and be unknown to the UI.
//
// What an entry carries is a KEY, never a class string: `badge` and `chip` name
// a colour family, `icon` an icon path. The recipes stay in the files that own
// them (utils/principalTypeStyles.js, accessGraph/accessGraphPresentation.js)
// because Tailwind can only emit class names it can see in the source —
// `bg-principal-${family}-soft` composed here would compile to nothing at all.
//
// An entry with no presentation fields is not an error: it gets the neutral
// default — its raw value as both label and word, no colour family (so the grey
// unknown pill and the generic account icon/chip its reader falls back to), and
// a tab of its own unless `tab: false` says otherwise.

import principalTypes from '@crawlers/shared/vocabularies/principal-types.json';

/** Every principal type, in vocabulary order, with its semantic + presentation fields. */
export const PRINCIPAL_TYPE_ENTRIES = Object.freeze(
  principalTypes.values.map(entry => Object.freeze({ ...entry })),
);

/** The accepted `principalType` values, in vocabulary order. */
export const PRINCIPAL_TYPES = Object.freeze(PRINCIPAL_TYPE_ENTRIES.map(e => e.value));

const BY_VALUE = new Map(PRINCIPAL_TYPE_ENTRIES.map(e => [e.value, e]));

/**
 * The entry for one principal type, or `undefined` for anything else — a type a
 * source that is ahead of us delivered, or a legacy spelling (`Member`,
 * `Guest`, `Deleted`) still stored on an old row. Every reader below treats
 * both the same way: as "no presentation for this", not as an error.
 */
export const principalTypeEntry = (principalType) => BY_VALUE.get(principalType);

/** The human-readable name of a principal type; its raw value when it has none. */
export const principalTypeLabel = (principalType) =>
  principalTypeEntry(principalType)?.label ?? principalType;

/** The kind of account in plain words ("Service account"); the raw value otherwise. */
export const principalTypeWord = (principalType) =>
  principalTypeEntry(principalType)?.word ?? principalType;

/** The badge colour family of a principal type, or undefined for the grey pill. */
export const principalTypeBadge = (principalType) =>
  principalTypeEntry(principalType)?.badge;

/** The access graph's icon + chip keys for a principal type; either may be undefined. */
export const principalTypeGraphKeys = (principalType) => {
  const entry = principalTypeEntry(principalType);
  return { icon: entry?.icon, chip: entry?.chip };
};

/**
 * Whether an account of this type is nobody's — a service principal, a managed
 * identity, a server's own machine account. The same `nonHuman` flag the API's
 * orphan filter derives from, so the graph and account linking cannot disagree
 * about it again.
 */
export const isNonHumanPrincipalType = (principalType) =>
  principalTypeEntry(principalType)?.nonHuman === true;

/** The non-human types, in vocabulary order. */
export const NON_HUMAN_PRINCIPAL_TYPES = Object.freeze(
  PRINCIPAL_TYPE_ENTRIES.filter(e => e.nonHuman).map(e => e.value),
);

/** The "All" tab every per-type tab bar starts with. */
export const ALL_TYPES_TAB = Object.freeze({ key: 'all', label: 'All' });

/**
 * The sub-tabs of a principal list page: All, then every type that does not opt
 * out with `tab: false`. Opting out is how the page stays a list of the types a
 * reader actually browses by — the three left out are types no built-in crawler
 * emits, which would be three permanently empty tabs.
 */
export function principalTypeTabs() {
  return [
    ALL_TYPES_TAB,
    ...PRINCIPAL_TYPE_ENTRIES
      .filter(e => e.tab !== false)
      .map(e => ({ key: e.value, label: principalTypeLabel(e.value) })),
  ];
}
