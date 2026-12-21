import { lazy } from 'react';

export default Object.freeze({
  key: 'roles',
  order: 80,
  tab: { label: 'Roles & Permissions', description: 'Map identity-provider roles to in-app permissions', requires: ['admin.auth'] },
  page: lazy(() => import('@ui/components/admin/RolesPermissionsTab')),
});
