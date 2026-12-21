import { lazy } from 'react';

export default Object.freeze({
  key: 'plugins',
  order: 20,
  tab: { label: 'Plugins', description: 'Context plugins: configured trees and ad-hoc runs', requires: ['admin.context-plugins'] },
  page: lazy(() => import('@ui/components/PluginsPage')),
});
