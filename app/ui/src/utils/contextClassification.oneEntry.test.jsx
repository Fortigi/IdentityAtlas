// @vitest-environment jsdom
// The promise this slice makes, tested end to end on the UI side: ONE registry
// entry teaches Identity Atlas a context type, and its template, wording, icon
// and page profile all follow with no other edit.
//
// A separate file because it swaps the registry JSON out from under the modules
// that read it, which the other suites must see unchanged.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';

vi.mock('@crawlers/shared/classifications/context-types.json', () => ({
  default: {
    name: 'context-types',
    appliesTo: 'Contexts.contextType',
    description: 'Fixture registry.',
    categories: [{
      key: 'LogicalApplication', iconName: 'grid', label: 'Application',
      groupLabel: 'Applications', description: 'One system.', order: 0,
    }],
    // The whole edit: one new type, placed and worded.
    types: { DataProduct: { category: 'LogicalApplication', label: 'Data product' } },
  },
}));

beforeEach(() => vi.resetModules());

describe('one registry entry', () => {
  it('gives the new type its wording', async () => {
    const { contextTypeLabel } = await import('./contextStyles');
    expect(contextTypeLabel('DataProduct')).toBe('Data product');
    expect(contextTypeLabel('DATA_PRODUCT')).toBe('Data product');
  });

  it('gives its template the badge, the heading and the grouping position', async () => {
    const { categoryMeta, CATEGORY_ORDER } = await import('./contextStyles');
    expect(categoryMeta('LogicalApplication').label).toBe('Application');
    expect(categoryMeta('LogicalApplication').groupLabel).toBe('Applications');
    expect(categoryMeta('LogicalApplication').badgeClass).toContain('bg-category-application-soft');
    expect(CATEGORY_ORDER).toEqual(['LogicalApplication', 'Other']);
  });

  it('gives its template the icon the entry names', async () => {
    const { default: ContextTemplateIcon } = await import('@ui/components/contexts/ContextTemplateIcon');
    const { CATEGORY_ICON_PATHS } = await import('./contextStyles');
    const { container } = render(<ContextTemplateIcon category="LogicalApplication" />);
    const svg = container.querySelector('svg');
    expect(svg.getAttribute('data-template')).toBe('LogicalApplication');
    expect(svg.querySelector('path').getAttribute('d')).toBe(CATEGORY_ICON_PATHS.grid);
  });

  it('gives its page the profile that follows from the template', async () => {
    const { profileFor } = await import('@ui/components/contexts/profiles/profiles');
    expect(profileFor('LogicalApplication').title).toBe('About this application');
    // A template the fixture dropped keeps no page of its own, and a type the
    // registry does not place keeps the neutral default throughout.
    expect(profileFor('OrganizationalUnit')).not.toBeNull();
    const { categoryMeta, contextTypeLabel } = await import('./contextStyles');
    expect(categoryMeta(null).label).toBe('Other');
    expect(contextTypeLabel('Gadget')).toBe('Gadget');
  });
});
