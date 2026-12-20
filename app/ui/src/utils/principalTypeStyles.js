// Principal-type badge colours — the pill beside a principal's name on its
// detail page ("User", "ServicePrincipal", "MachineAccount", …).
//
// A domain palette, like tierStyles.js and accessPackageStyles.js: the hue
// identifies the KIND of account, so it cannot collapse onto the four status
// tokens without losing the distinction it exists to draw (a managed identity
// and a machine account would both read as "info"). It lives here, beside the
// other domain palettes, rather than inside UserDetailPage, so a second surface
// that badges a principal type reads the map instead of copying it (#1899).
//
// Keys are `principalType` values as the ingest accepts them, plus `Deleted`
// for a principal gone from its source. The vocabulary is closed, but a source
// that is ahead of us can still deliver a type we do not know — hence the grey
// fallback in `principalTypeClass`, which is the "we have no colour for this"
// state and not a type of its own.

export const PRINCIPAL_TYPE_STYLES = {
  Member:           'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-700',
  Guest:            'bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-700',
  ServicePrincipal: 'bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300 border-purple-200 dark:border-purple-700',
  Application:      'bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300 border-purple-200 dark:border-purple-700',
  ManagedIdentity:  'bg-teal-100 dark:bg-teal-900/30 text-teal-800 dark:text-teal-300 border-teal-200 dark:border-teal-700',
  MachineAccount:   'bg-cyan-100 dark:bg-cyan-900/30 text-cyan-800 dark:text-cyan-300 border-cyan-200 dark:border-cyan-700',
  Deleted:          'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300 border-red-200 dark:border-red-700',
};

/** The grey pill of a principal type this UI has no colour for. */
export const PRINCIPAL_TYPE_UNKNOWN = 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700';

/** The badge classes for one principal type; the grey fallback for any other. */
export function principalTypeClass(principalType) {
  return PRINCIPAL_TYPE_STYLES[principalType] || PRINCIPAL_TYPE_UNKNOWN;
}
