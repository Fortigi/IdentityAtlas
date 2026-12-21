import { lazy } from 'react';

// Lazy because it pulls the crawler-metadata glob that no other admin tab needs.
export default Object.freeze({
  key: 'experimental',
  order: 120,
  tab: {
    label: 'Experimental',
    description: 'Preview features that are built and tested, but not yet proven in the field',
    requires: ['admin.feature-flags'],
  },
  page: lazy(() => import('@ui/components/admin/ExperimentalFeaturesSection')),
});
