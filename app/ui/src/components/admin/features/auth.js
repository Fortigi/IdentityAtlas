import { lazy } from 'react';

export default Object.freeze({
  key: 'auth',
  order: 70,
  tab: { label: 'Authentication', description: 'Single sign-on configuration', requires: ['admin.auth'] },
  page: lazy(() => import('@ui/components/AuthSettingsPage')),
});
