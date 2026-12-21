// Admin sub-tabs + visibility — COLLECTED, not listed here.
//
// Each admin feature declares its own sub-tab and page in one file next to the
// UI code, app/ui/src/components/admin/features/<key>.js (#2023); this module
// globs those halves and sorts them by their explicit `order`, so adding a tab
// is a new file in that folder and no edit here or in AdminPage.jsx. The API
// half of the same feature (its permission, routes, router and tables) lives at
// app/api/src/features/<key>/manifest.js; features.guard.test.js fails when the
// two halves disagree.
//
// `requires` lists permissions any one of which (logical OR) grants access to
// that sub-tab. Tabs without `requires` are visible to any authenticated user
// (read-only stuff: Performance / About) and — by the same token — do not by
// themselves put the Admin entry in the top nav (see useCanSeeAdminTab).
//
// NOTE: visibility is permission-driven ONLY. It must NOT depend on the
// deployment platform — Roles & Permissions is its own admin.auth-gated tab so
// hiding it on (e.g.) Azure App Service would lock admins out of managing roles.
// Platform-specific guidance (the Docker CLI walkthrough) is hidden inside
// AuthSettingsPage instead, leaving Roles & Permissions reachable everywhere.
//
// `feature` names an optional-feature flag the tab additionally needs. That is
// not a platform check: a switched-off feature has no page to manage.
//
// `leaveTo` names the tab to land on when this one is hidden, instead of the
// first visible one: a #admin?sub=llm link followed while risk scoring is off
// lands on Experimental, where the switch that brings the tab back lives.

import { hasPermission } from '@ui/auth/permissionCheck';

// Eager so ADMIN_TABS is a plain array every consumer can read synchronously.
// A half is a small data module; the heavy page behind it is still code-split
// wherever it is declared with lazy().
const featureHalves = import.meta.glob('./features/*.js', { eager: true });

/** Every admin feature's UI half, in tab order. */
export const ADMIN_FEATURES = Object.freeze(
  Object.values(featureHalves)
    .map(mod => mod.default)
    .sort((a, b) => a.order - b.order));

export const ADMIN_TABS = Object.freeze(
  ADMIN_FEATURES.filter(f => f.tab).map(f => Object.freeze({ key: f.key, ...f.tab })));

/** The page component of one sub-tab (eager component or lazy wrapper), or null. */
export function adminTabPage(key) {
  return ADMIN_FEATURES.find(f => f.key === key)?.page ?? null;
}

// Filter the admin sub-tabs to the ones the current user may use. A tab with a
// `feature` also needs that flag on in `features` (/api/features).
export function visibleAdminTabs(permissions, hasWildcard, tabs = ADMIN_TABS, features = {}) {
  return tabs.filter(t =>
    (!t.feature || features[t.feature] === true)
    && (!t.requires || hasPermission(permissions, hasWildcard, ...t.requires)));
}

// Should the page move the user off `activeTab` because they can't see it?
// Not while the tab's feature flag is still unreported: /api/features answers
// after the first render, and a flag it hasn't reported yet is unknown, not
// off. Bouncing on "unknown" sent a `#admin?sub=shares` deep link (and the
// legacy #shared-matrices link) to Crawlers whenever the page won that race.
export function shouldLeaveTab(activeTab, visibleTabs, features = {}) {
  if (!visibleTabs.length || visibleTabs.some(t => t.key === activeTab)) return false;
  const def = ADMIN_TABS.find(t => t.key === activeTab);
  return !(def?.feature && !Object.hasOwn(features || {}, def.feature));
}

// Where to go when leaving `activeTab`: its `leaveTo` tab when the user can see
// that one, otherwise the first visible tab.
export function leaveTarget(activeTab, visibleTabs) {
  const to = ADMIN_TABS.find(t => t.key === activeTab)?.leaveTo;
  return visibleTabs.some(t => t.key === to) ? to : (visibleTabs[0]?.key || 'crawlers');
}
