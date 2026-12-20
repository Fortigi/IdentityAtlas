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
//
// The classes name the `principal-*` entries of the categorical palette in
// index.css (#1906). Each is one theme-aware token, so a pill carries no
// `dark:` twin and a recolour happens there, not here.

export const PRINCIPAL_TYPE_STYLES = {
  Member:           'bg-principal-member-soft text-principal-member-ink border-principal-member-edge',
  Guest:            'bg-principal-guest-soft text-principal-guest-ink border-principal-guest-edge',
  ServicePrincipal: 'bg-principal-service-soft text-principal-service-ink border-principal-service-edge',
  Application:      'bg-principal-service-soft text-principal-service-ink border-principal-service-edge',
  ManagedIdentity:  'bg-principal-managed-soft text-principal-managed-ink border-principal-managed-edge',
  MachineAccount:   'bg-principal-machine-soft text-principal-machine-ink border-principal-machine-edge',
  Deleted:          'bg-principal-deleted-soft text-principal-deleted-ink border-principal-deleted-edge',
};

/** The grey pill of a principal type this UI has no colour for. */
export const PRINCIPAL_TYPE_UNKNOWN =
  'bg-principal-unknown-soft text-principal-unknown-ink border-principal-unknown-edge';

/** The badge classes for one principal type; the grey fallback for any other. */
export function principalTypeClass(principalType) {
  return PRINCIPAL_TYPE_STYLES[principalType] || PRINCIPAL_TYPE_UNKNOWN;
}
