import { lazy } from 'react';

export default Object.freeze({
  key: 'updates',
  order: 130,
  tab: { label: 'Updates', description: 'Automatic updates and version history', requires: ['admin.systems'] },
  page: lazy(() => import('@ui/components/UpdatesSettings')),
});
