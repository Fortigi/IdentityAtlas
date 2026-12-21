import { lazy } from 'react';

export default Object.freeze({
  key: 'account-linking',
  order: 30,
  tab: { label: 'Account Linking', description: 'Rules for linking orphan accounts to existing identities', requires: ['admin.crawlers'] },
  page: lazy(() => import('@ui/components/AccountLinkingSettings')),
});
