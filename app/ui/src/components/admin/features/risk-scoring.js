// Eager, not lazy: the Risk Scoring page is a section of the Admin bundle that
// mounts synchronously, so switching to the tab shows its content rather than a
// loading line (#2023 D3).
import RiskScoringSection from '@ui/components/admin/RiskScoringSection';

export default Object.freeze({
  key: 'risk-scoring',
  order: 40,
  tab: {
    label: 'Risk Scoring',
    description: 'Risk profile, classifiers and on-demand scoring runs (experimental)',
    requires: ['admin.llm', 'admin.crawlers'],
    feature: 'riskScoring',
    leaveTo: 'experimental',
  },
  page: RiskScoringSection,
});
