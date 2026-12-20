// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createElement as h } from 'react';
import GovernancePage from './GovernancePage';
import { renderWithProviders, makeAuthFetch, jsonResponse, screen, userEvent } from '@ui/test-utils/renderWithProviders';

const summary = { totalAPs: 10, compliant: 6, overdue: 2, reviewedLate: 1, inProgress: 1 };
const complianceRows = [
  {
    accessPackageId: 'ap1',
    accessPackageName: 'Payroll Access',
    catalogName: 'HR Catalog',
    complianceStatus: 'Overdue',
    deadline: '2026-01-01T00:00:00Z',
    daysOverdue: 30,
    totalDecisions: 5,
    notReviewed: 2,
    lastReviewedBy: 'alice',
  },
];

function routes(overrides = {}) {
  return makeAuthFetch({
    'governance/summary': summary,
    'governance/review-compliance': complianceRows,
    ...overrides,
  });
}

describe('GovernancePage (mounted)', () => {
  it('renders the compliance summary cards after load', async () => {
    renderWithProviders(h(GovernancePage), { auth: { authFetch: routes() } });

    expect(await screen.findByText('Certification Compliance')).toBeInTheDocument();
    expect(screen.getByText('Business Roles')).toBeInTheDocument();
    // compliantPct = 60% on time
    expect(screen.getByText('60% on time')).toBeInTheDocument();
    // Business roles have tags now, not categories: no category filter.
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByText(/categor/i)).not.toBeInTheDocument();
  });

  it('shows an error panel when the summary fetch fails', async () => {
    renderWithProviders(h(GovernancePage), {
      auth: { authFetch: routes({ 'governance/summary': jsonResponse({}, { ok: false, status: 503 }) }) },
    });
    expect(await screen.findByText('Error loading certification data')).toBeInTheDocument();
    expect(screen.getByText('HTTP 503')).toBeInTheDocument();
  });

  it('drills down into a compliance bucket when a stat tile is clicked', async () => {
    const authFetch = routes();
    renderWithProviders(h(GovernancePage), { auth: { authFetch } });
    const user = userEvent.setup();

    // The "Overdue" card is clickable because overdue > 0.
    await user.click(await screen.findByRole('button', { name: /deadline passed/i }));

    expect(await screen.findByText('Payroll Access')).toBeInTheDocument();
    expect(screen.getByText('HR Catalog')).toBeInTheDocument();
    expect(screen.getByText('30d')).toBeInTheDocument();
    expect(authFetch).toHaveBeenCalledWith('/api/governance/review-compliance?filter=overdue');
    expect(authFetch).not.toHaveBeenCalledWith(expect.stringContaining('categor'));
  });

  it('opens a tile from the keyboard, says so when its list cannot be read, and folds the list away', async () => {
    const authFetch = routes({ 'governance/review-compliance': jsonResponse('not json', { ok: false, status: 500 }) });
    authFetch.mockImplementation(async (url) => {
      if (String(url).includes('review-compliance')) throw new Error('network down');
      return jsonResponse(summary);
    });
    renderWithProviders(h(GovernancePage), { auth: { authFetch } });
    const user = userEvent.setup();
    const tile = await screen.findByRole('button', { name: /deadline passed/i });
    tile.focus();
    await user.keyboard('{Enter}');
    expect(authFetch).toHaveBeenCalledWith('/api/governance/review-compliance?filter=overdue');
    expect(await screen.findByText('No business roles found')).toBeInTheDocument();
    // The drill-down header folds the list away again.
    await user.click(screen.getByRole('button', { name: /^▼/ }));
    expect(screen.getByRole('button', { name: /^▶/ })).toBeInTheDocument();
    expect(screen.queryByText('No business roles found')).not.toBeInTheDocument();
  });

  it('with no business roles at all, shows 0% and no compliance bar', async () => {
    renderWithProviders(h(GovernancePage), {
      auth: { authFetch: routes({ 'governance/summary': { totalAPs: 0, compliant: 0, overdue: 0, reviewedLate: 0, inProgress: 0 } }) },
    });
    expect(await screen.findByText('Certification Compliance')).toBeInTheDocument();
    expect(screen.getByText('0% on time')).toBeInTheDocument();
    // Nothing overdue: the tile is not a button.
    expect(screen.queryByRole('button', { name: /deadline passed/i })).not.toBeInTheDocument();
  });
});
