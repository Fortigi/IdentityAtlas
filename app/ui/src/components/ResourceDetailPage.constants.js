// Resource-type badge colours for ResourceDetailPage.
//
// Keys are resourceType values as the crawlers actually emit them. App roles were
// keyed as 'EntraAppRole', which only the demo dataset ever produced — the Entra
// crawler emits the unprefixed 'AppRole' (EntraIDCrawler.Phases.ps1), so against a
// real tenant every app role fell through to the grey default and rendered
// uncoloured. The fixture hid the bug from the product. Migration 058 renames the
// demo dataset's type to match (#719).
//
// Not exhaustive by design: resourceType is an OPEN vocabulary (CSV /
// custom-connector / OData / Omada / midPoint / Azure all supply their own
// names), so an unknown type is legal and the caller's grey default is correct.
// The classes name the `restype-*` entries of the categorical palette in
// index.css (#1906) — one theme-aware token each, so no `dark:` twin.
export const RESOURCE_TYPE_COLORS = {
  Group:               'bg-restype-group-soft text-restype-group-ink',
  AppRole:             'bg-restype-approle-soft text-restype-approle-ink',
  EntraDirectoryRole:  'bg-restype-directoryrole-soft text-restype-directoryrole-ink',
  EntraAdminUnit:      'bg-restype-adminunit-soft text-restype-adminunit-ink',
};
