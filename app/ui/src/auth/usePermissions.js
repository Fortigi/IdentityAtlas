// Permission helper hooks. The server is the source of truth — these just
// read what /api/auth-me returned and apply boolean logic so component code
// reads like the underlying intent ("show the Excel button only if the user
// can export").
//
// Backwards-compat: until /api/auth-me responds OR when auth is disabled,
// hasWildcard=true and every check returns true. Components don't have to
// special-case "before permissions loaded."

import { ADMIN_TABS, visibleAdminTabs } from '@ui/components/admin/adminTabs';

import { useAuth } from './AuthGate';
import { hasPermission } from './permissionCheck';

// The pure check lives in auth/permissionCheck.js (adminTabs.js needs it and
// this module needs adminTabs.js back). Re-exported so every existing
// `import { hasPermission } from '@ui/auth/usePermissions'` keeps working.
export { hasPermission };

// True if the user has at least one of the listed permissions, OR if they
// have the wildcard ('*' → "everything"). Variadic so call sites read naturally:
//   useHasPermission('data.export.ui')
//   useHasPermission('admin.crawlers', 'admin.systems')
export function useHasPermission(...required) {
  const { hasWildcard, permissions } = useAuth();
  return hasPermission(permissions, hasWildcard, ...required);
}

// Convenience helpers — give component code the verbs it cares about, with
// the catalog-permission-string mapping in one place.
export function useIsAdmin()                 { return useHasPermission('admin.auth'); }
export function useCanExportUi()             { return useHasPermission('data.export.ui'); }
export function useCanExportApiKey()         { return useHasPermission('data.export.apikey'); }
export function useCanWriteTags()            { return useHasPermission('data.write.tags'); }
export function useCanWriteRisk()            { return useHasPermission('data.write.risk'); }
export function useCanWriteCertifications()  { return useHasPermission('data.write.certifications'); }
export function useCanManageCrawlers()       { return useHasPermission('admin.crawlers'); }
export function useCanManageSystems()        { return useHasPermission('admin.systems'); }
export function useCanManageLlm()            { return useHasPermission('admin.llm'); }
export function useCanManageContextPlugins() { return useHasPermission('admin.context-plugins'); }
export function useCanCsvImport()            { return useHasPermission('admin.csv-import'); }
export function useCanManageReadTokens()     { return useHasPermission('admin.read-tokens'); }
export function useCanManageFeatureFlags()   { return useHasPermission('admin.feature-flags'); }

// Composite for the "Admin tab" gating: the top-nav Admin entry is shown when
// at least one permission-gated sub-tab is actually visible to this user —
// derived from the SAME check the sub-tab bar uses, feature flags included
// (#2023). A hand-kept list of admin.* permissions got this wrong in both
// directions: a RoleMiner with only data.share could not reach the Shared
// Matrices sub-tab, and an admin.csv-import-only user was given the entry and
// then an empty page, because no sub-tab accepts that permission.
//
// Tabs with no `requires` (Performance, About) are excluded on purpose: they
// are open to everyone, so counting them would show the entry to every user.
//
// `features` is a parameter, not read from FeaturesContext: App.jsx calls this
// hook above the provider it renders, so it hands its own flags in. Flags fail
// closed — before /api/features answers, a tab needing one stays hidden and the
// entry appears once the flag reports true.
export function useCanSeeAdminTab(features) {
  const { hasWildcard, permissions } = useAuth();
  return visibleAdminTabs(permissions, hasWildcard, ADMIN_TABS, features).some(t => t.requires);
}
