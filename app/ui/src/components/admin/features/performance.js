import { lazy } from 'react';

// No `requires`: the performance metrics are open to any signed-in user, so this
// tab does not by itself put the Admin entry in the top nav.
export default Object.freeze({
  key: 'performance',
  order: 60,
  tab: { label: 'Performance', description: 'API and SQL performance metrics' },
  page: lazy(() => import('@ui/components/PerfPage')),
});
