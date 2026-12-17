// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createElement as h } from 'react';
import CrawlersPage from './CrawlersPage';
import { renderWithProviders, makeAuthFetch, screen } from '@ui/test-utils/renderWithProviders';

const configs = [
  { id: 1, displayName: 'Contoso Entra', crawlerType: 'EntraID', config: {} },
  { id: 2, displayName: 'HR CSV Import', crawlerType: 'CSV', config: {} },
];

function routes() {
  return makeAuthFetch({
    '/api/admin/status': { hasData: true },
    '/api/admin/crawler-configs': configs,
    '/api/admin/crawler-jobs': [],
  });
}

describe('CrawlersPage (mounted)', () => {
  it('uses the full width and shows up to three crawler cards side by side, like Systems', async () => {
    const { container } = renderWithProviders(h(CrawlersPage, { features: {} }), { auth: { authFetch: routes() } });
    await screen.findByText('Contoso Entra');
    expect(screen.getByText('HR CSV Import')).toBeInTheDocument();
    expect([...container.querySelectorAll('[class]')].some(el => /\bmax-w-(5xl|6xl|7xl)\b/.test(el.getAttribute('class')))).toBe(false);
    const grid = screen.getByText('Contoso Entra').closest('.grid');
    expect(grid.className).toMatch(/\bgrid-cols-1\b/);
    expect(grid.className).toMatch(/\bmd:grid-cols-2\b/);
    expect(grid.className).toMatch(/\bxl:grid-cols-3\b/);
    // Both cards share the one grid.
    expect(screen.getByText('HR CSV Import').closest('.grid')).toBe(grid);
  });
});
