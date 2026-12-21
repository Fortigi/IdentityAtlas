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
// Keyed by COLOUR FAMILY, not by principal type (#1887): which family a type
// pills in is the `badge` key on its vocabulary entry, so adding a type is a
// vocabulary edit while adding a colour is an edit here. The recipes have to
// stay written out — Tailwind only emits class names it can see in the source,
// so a `bg-principal-${family}-soft` composed at run time would compile to
// nothing at all and the pill would silently lose its fill.
//
// A type whose entry names no family — most of them, and anything a source that
// is ahead of us delivers, and the legacy `Member` / `Guest` / `Deleted`
// spellings still on old rows — gets the grey `PRINCIPAL_TYPE_UNKNOWN` pill.
// That is the "we have no colour for this" state, not a type of its own.
//
// The classes name the `principal-*` entries of the categorical palette in
// index.css (#1906). Each is one theme-aware token, so a pill carries no
// `dark:` twin and a recolour happens there, not here.

import { principalTypeBadge } from '@ui/utils/principalTypeRegistry';

export const BADGE_CLASSES = {
  service: 'bg-principal-service-soft text-principal-service-ink border-principal-service-edge',
  managed: 'bg-principal-managed-soft text-principal-managed-ink border-principal-managed-edge',
  machine: 'bg-principal-machine-soft text-principal-machine-ink border-principal-machine-edge',
};

/** The grey pill of a principal type this UI has no colour for. */
export const PRINCIPAL_TYPE_UNKNOWN =
  'bg-principal-unknown-soft text-principal-unknown-ink border-principal-unknown-edge';

/** The badge classes for one principal type; the grey fallback for any other. */
export function principalTypeClass(principalType) {
  return BADGE_CLASSES[principalTypeBadge(principalType)] || PRINCIPAL_TYPE_UNKNOWN;
}
