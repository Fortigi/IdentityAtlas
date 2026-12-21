import { lazy } from 'react';

export default Object.freeze({
  key: 'shares',
  order: 100,
  tab: {
    label: 'Shared Matrices',
    description: 'Matrices shared by link: who they are for, who opened them, and revoking',
    requires: ['data.share'],
    feature: 'matrixSharing',
  },
  page: lazy(() => import('@ui/components/SharedMatricesPage')),
});
