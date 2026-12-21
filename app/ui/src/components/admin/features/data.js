// Eager: the Data page composes four sections that each gate themselves on the
// caller's permissions, and it mounts synchronously (#2023 D3).
import DataTabPage from '@ui/components/admin/DataTabPage';

export default Object.freeze({
  key: 'data',
  order: 90,
  tab: {
    label: 'Data',
    description: 'Power Query export, history retention and cleaning the database',
    requires: ['data.export.ui', 'admin.systems', 'admin.read-tokens', 'data.export.apikey'],
  },
  page: DataTabPage,
});
