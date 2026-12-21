// The pure permission check — no React, so it's safe to call inside
// loops/filters where hooks can't be used (e.g. the admin tab .filter()).
//
// It lives in its own module rather than in usePermissions.js because
// components/admin/adminTabs.js needs it and usePermissions.js needs
// adminTabs.js back (useCanSeeAdminTab derives the Admin nav entry from the
// visible sub-tabs, #2023) — one of the two had to stop being a cycle.
// usePermissions.js re-exports it, so every existing import still works.

// True if the user has the wildcard ('*' → "everything") or at least one of the
// listed permissions. With no `required` args it returns false; callers that
// treat "no requirement" as "always allowed" should special-case that before
// calling.
export function hasPermission(permissions, hasWildcard, ...required) {
  if (hasWildcard) return true;
  if (!permissions || permissions.size === 0) return false;
  return required.some(p => permissions.has(p));
}
