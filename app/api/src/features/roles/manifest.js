// Admin → Roles & Permissions: the role → permission matrix. Its own sub-tab
// (#786) but part of the Authentication feature's admin.auth permission and
// /api/admin/roles routes, so this manifest only registers the tab.

export default Object.freeze({
  key: 'roles',
  tab: true,
});
