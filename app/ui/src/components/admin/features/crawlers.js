import { lazy } from 'react';

export default Object.freeze({
  key: 'crawlers',
  order: 10,
  tab: { label: 'Crawlers', description: 'Add, configure and run identity data crawlers', requires: ['admin.crawlers'] },
  page: lazy(() => import('@ui/components/CrawlersPage')),
});
