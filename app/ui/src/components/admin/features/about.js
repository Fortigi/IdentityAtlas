import { lazy } from 'react';

// No `requires`: the licence, version and SBOM are open to any signed-in user.
export default Object.freeze({
  key: 'about',
  order: 140,
  tab: { label: 'About', description: 'License, version, and software bill of materials' },
  page: lazy(() => import('@ui/components/AboutPage')),
});
