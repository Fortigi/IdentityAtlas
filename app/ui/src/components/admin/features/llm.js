// Eager, like the other two risk-scoring sections (#2023 D3).
import LLMSettingsSection from '@ui/components/admin/LLMSettingsSection';

export default Object.freeze({
  key: 'llm',
  order: 50,
  tab: {
    label: 'Risk Scoring LLM',
    description: 'The LLM provider risk scoring uses — and nothing else',
    requires: ['admin.llm'],
    feature: 'riskScoring',
    leaveTo: 'experimental',
  },
  page: LLMSettingsSection,
});
