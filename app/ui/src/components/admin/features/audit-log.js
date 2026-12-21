import { lazy } from 'react';

export default Object.freeze({
  key: 'audit-log',
  order: 110,
  tab: { label: 'Audit Log', description: 'Who signed in and what they did', requires: ['admin.audit-log'] },
  page: lazy(() => import('@ui/components/admin/AuditLogPage')),
});
