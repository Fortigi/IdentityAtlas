// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';
import AccessPackageGovernance from './AccessPackageGovernance';
import { renderWithProviders, screen, userEvent } from '@ui/test-utils/renderWithProviders';

// renderToStaticMarkup doesn't run effects, so the component renders its
// initial (pre-fetch) state — the three reference sections with a loading
// placeholder. That's enough to assert the governance records are surfaced.
describe('AccessPackageGovernance', () => {
  const html = renderToStaticMarkup(h(AccessPackageGovernance, { accessPackageId: 'ap-1', authFetch: () => Promise.resolve({ ok: true, json: () => [] }) }));

  it('surfaces policies, access reviews and requests as reference sections', () => {
    expect(html).toContain('Assignment Policies');
    expect(html).toContain('Access Reviews');
    expect(html).toContain('Pending Requests');
  });
});

describe('AccessPackageGovernance review instance table (#758)', () => {
  const decision = {
    id: 'd1',
    certificationCampaignId: 'camp-1',
    campaignDisplayName: 'Q1 review',
    campaignStartDateTime: '2026-01-01T00:00:00Z',
    campaignEndDateTime: '2026-01-08T00:00:00Z',
    campaignStatus: 'Completed',
    principalDisplayName: 'Alice Engineer',
    decision: 'Approve',
  };

  function makeAuthFetch(decisions = [decision]) {
    return vi.fn((url) => {
      const s = String(url);
      if (s.includes('/reviews')) return Promise.resolve({ ok: true, json: () => Promise.resolve(decisions) });
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
    });
  }

  it('shows one row per campaign, named, with how many of its items were decided', async () => {
    const decisions = [
      decision,
      { ...decision, id: 'd2', principalDisplayName: 'Bob', decision: 'NotReviewed' },
      { ...decision, id: 'd3', certificationCampaignId: 'camp-2', campaignDisplayName: 'Q2 review',
        campaignStartDateTime: '2026-04-01T00:00:00Z', campaignEndDateTime: '2026-04-08T00:00:00Z', campaignStatus: 'InProgress', decision: 'NotReviewed' },
      // No campaign: stands on its own, with a neutral label.
      { id: 'd4', principalDisplayName: 'Carol', decision: 'Approve' },
    ];
    renderWithProviders(h(AccessPackageGovernance, { accessPackageId: 'ap-1', authFetch: makeAuthFetch(decisions) }));

    const rows = await screen.findAllByRole('button', { name: /decided/i });
    // Newest deadline first; the campaign-less decision (no deadline) last.
    expect(rows.map(r => r.textContent.replace(/[▶▼]/g, '').trim())).toEqual([
      expect.stringMatching(/^Q2 review · .*InProgress.*0\/1 decided$/),
      expect.stringMatching(/^Q1 review · .*Completed.*1\/2 decided$/),
      expect.stringMatching(/^Access review.*1\/1 decided$/),
    ]);
    expect(screen.getByText('3 campaigns')).toBeInTheDocument();
  });

  it('renders no table while the review instance is collapsed', async () => {
    const { container } = renderWithProviders(h(AccessPackageGovernance, { accessPackageId: 'ap-1', authFetch: makeAuthFetch() }));

    await screen.findByRole('button', { name: /decided/i });
    expect(container.querySelector('table')).toBeNull();
  });

  it('wraps the decisions table in overflow-x-auto once expanded', async () => {
    const { container } = renderWithProviders(h(AccessPackageGovernance, { accessPackageId: 'ap-1', authFetch: makeAuthFetch() }));
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: /decided/i }));

    expect(await screen.findByText('Alice Engineer')).toBeInTheDocument();
    const wrapper = container.querySelector('table').closest('.overflow-x-auto');
    expect(wrapper).toBeTruthy();
  });
});
