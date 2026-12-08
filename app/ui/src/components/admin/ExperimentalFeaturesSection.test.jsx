// @vitest-environment jsdom
//
// Admin → Experimental. What this pins down:
//   • the flag renders from the features prop App.jsx passes down (OFF is the
//     state a fresh install sees)
//   • the experimental crawlers shipping in this build are listed by name
//   • the switch POSTs the right feature name and the flipped value
//   • the copy tells the operator that turning it off keeps existing crawlers
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createElement as h } from 'react';

// Which shipped types are experimental changes over time — at times none are —
// so the list is driven from a fixture registry the tests can swap, with the
// REAL selector doing the filtering. Neutral ids: app/ui/ carries no type literals.
const PREVIEW = { id: 'preview-one', name: 'Preview One', description: 'not yet proven', experimental: true };
const STABLE = { id: 'stable-one', name: 'Stable One', description: 'an ordinary type' };
const registry = vi.hoisted(() => ({ types: [] }));
vi.mock('@ui/utils/crawlerMetaRegistry', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, experimentalCrawlerTypes: (types) => real.experimentalCrawlerTypes(types ?? registry.types) };
});

import ExperimentalFeaturesSection from './ExperimentalFeaturesSection';
import {
  renderWithProviders,
  makeAuthFetch,
  jsonResponse,
  screen,
  userEvent,
  waitFor,
} from '@ui/test-utils/renderWithProviders';

let reload;
afterEach(() => { registry.types = []; });
beforeEach(() => {
  // The toggle hard-reloads so the Crawlers tab re-reads the flag; jsdom can't navigate.
  reload = vi.fn();
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...window.location, reload, hash: '' },
  });
});

// features/version arrive as props from App.jsx — the component fetches nothing.
const EDGE_VERSION = '5.649.20260908.1151';

// matrixSharing defaults to the OPPOSITE of experimentalCrawlers, so the two
// cards never agree: a switch wired to the wrong flag shows the wrong state.
// customReports, contextAssistant, mcpServer, orgKnowledge, compositionReview, riskScoring and the two source-owner settings follow matrixSharing for the same reason.
// `overrides` sets a flag apart from both, for tests that need it to disagree with matrixSharing too.
function render(experimentalCrawlers, toggleResponse, matrixSharing = !experimentalCrawlers, overrides = {}, auth = {}) {
  return renderWithProviders(
    h(ExperimentalFeaturesSection, {
      features: { riskScoring: matrixSharing, accountLinking: true, experimentalCrawlers, matrixSharing, customReports: matrixSharing, contextAssistant: matrixSharing, mcpServer: matrixSharing, sourceOwnerAccountables: matrixSharing, sourceOwnerNameMatch: matrixSharing, orgKnowledge: matrixSharing, compositionReview: matrixSharing, accessGraph: matrixSharing, ...overrides },
      version: EDGE_VERSION,
    }),
    { auth: { authFetch: makeAuthFetch({ '/api/admin/features/toggle': toggleResponse ?? {}, ...auth.routes }), ...auth.user } },
  );
}

describe('ExperimentalFeaturesSection', () => {
  it('shows the flag as Disabled and the switch as off when the feature is off', async () => {
    render(false);
    const toggle = await screen.findByRole('switch', { name: 'Experimental crawlers' });
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));
    // Eleven cards: experimental crawlers off; matrix sharing, custom reports, the context assistant, the MCP server, organisation knowledge, composition review, the access graph, risk scoring and both source-owner settings on.
    expect(screen.getAllByText('Disabled')).toHaveLength(1);
    expect(screen.getAllByText('Enabled')).toHaveLength(10);
  });

  it('shows the flag as Enabled when the feature is on', async () => {
    render(true);
    const toggle = await screen.findByRole('switch', { name: 'Experimental crawlers' });
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    expect(screen.getAllByText('Enabled')).toHaveLength(1);
    expect(screen.getAllByText('Disabled')).toHaveLength(10);
  });

  it('lists the experimental crawlers this build ships, by name — so the switch says what it covers', async () => {
    registry.types = [STABLE, PREVIEW];
    render(false);
    expect(await screen.findByText(PREVIEW.name)).toBeInTheDocument();
    expect(screen.getByText(PREVIEW.description)).toBeInTheDocument();
    // Only the experimental one — an ordinary type is not "covered by the switch".
    expect(screen.queryByText(STABLE.name)).not.toBeInTheDocument();
    expect(screen.queryByText(/ships no experimental crawlers/i)).not.toBeInTheDocument();
  });

  it('says the build ships no experimental crawlers when none are flagged', async () => {
    registry.types = [STABLE];
    render(false);
    expect(await screen.findByText('This build ships no experimental crawlers.')).toBeInTheDocument();
    expect(screen.queryByText(STABLE.name)).not.toBeInTheDocument();
  });

  it('explains that turning the flag off leaves an already-configured crawler running', async () => {
    render(true);
    expect(await screen.findByText(/does not disable an experimental crawler you already configured/i))
      .toBeInTheDocument();
  });

  it('turns the flag ON by posting experimentalCrawlers:true, then reloads', async () => {
    const { authFetch } = render(false);
    const toggle = await screen.findByRole('switch', { name: 'Experimental crawlers' });
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));
    await userEvent.click(toggle);
    await waitFor(() => expect(reload).toHaveBeenCalled());
    const [url, opts] = authFetch.mock.calls.find(([u]) => String(u).includes('/features/toggle'));
    expect(url).toContain('/api/admin/features/toggle');
    expect(JSON.parse(opts.body)).toEqual({ feature: 'experimentalCrawlers', enabled: true });
  });

  it('turns the flag OFF again by posting enabled:false', async () => {
    const { authFetch } = render(true);
    const toggle = await screen.findByRole('switch', { name: 'Experimental crawlers' });
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    await userEvent.click(toggle);
    await waitFor(() => expect(reload).toHaveBeenCalled());
    const [, opts] = authFetch.mock.calls.find(([u]) => String(u).includes('/features/toggle'));
    expect(JSON.parse(opts.body)).toEqual({ feature: 'experimentalCrawlers', enabled: false });
  });

  it('surfaces a failed toggle and does not reload', async () => {
    render(false, jsonResponse({ error: 'Feature toggle failed' }, { ok: false, status: 500 }));
    const toggle = await screen.findByRole('switch', { name: 'Experimental crawlers' });
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));
    await userEvent.click(toggle);
    expect(await screen.findByText('Feature toggle failed')).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });

  describe('Matrix sharing (#1166)', () => {
    it('reads its own flag, not the crawler one', async () => {
      render(true, undefined, false);
      const sharing = await screen.findByRole('switch', { name: 'Matrix sharing' });
      const crawlers = screen.getByRole('switch', { name: 'Experimental crawlers' });
      await waitFor(() => expect(sharing).toHaveAttribute('aria-checked', 'false'));
      expect(crawlers).toHaveAttribute('aria-checked', 'true');
    });

    it('turns sharing ON by posting matrixSharing:true, then reloads', async () => {
      const { authFetch } = render(true, undefined, false);
      await userEvent.click(await screen.findByRole('switch', { name: 'Matrix sharing' }));
      await waitFor(() => expect(reload).toHaveBeenCalled());
      const [, opts] = authFetch.mock.calls.find(([u]) => String(u).includes('/features/toggle'));
      expect(JSON.parse(opts.body)).toEqual({ feature: 'matrixSharing', enabled: true });
    });

    it('turns sharing OFF by posting matrixSharing:false', async () => {
      const { authFetch } = render(false, undefined, true);
      await userEvent.click(await screen.findByRole('switch', { name: 'Matrix sharing' }));
      await waitFor(() => expect(reload).toHaveBeenCalled());
      const [, opts] = authFetch.mock.calls.find(([u]) => String(u).includes('/features/toggle'));
      expect(JSON.parse(opts.body)).toEqual({ feature: 'matrixSharing', enabled: false });
    });

    it('surfaces a failed toggle and does not reload', async () => {
      render(true, jsonResponse({ error: 'Sharing toggle failed' }, { ok: false, status: 500 }), false);
      await userEvent.click(await screen.findByRole('switch', { name: 'Matrix sharing' }));
      expect(await screen.findByText('Sharing toggle failed')).toBeInTheDocument();
      expect(reload).not.toHaveBeenCalled();
    });

    it('tells the operator that switching off stops sent links but keeps the shares', async () => {
      render(false);
      expect(await screen.findByText(/stops existing share links from opening; the shares themselves are kept/i))
        .toBeInTheDocument();
    });

    it('cannot be flipped before the flags have loaded', async () => {
      renderWithProviders(h(ExperimentalFeaturesSection, { features: null, version: EDGE_VERSION }),
        { auth: { authFetch: makeAuthFetch({}) } });
      expect(await screen.findByRole('switch', { name: 'Matrix sharing' })).toBeDisabled();
    });
  });

  // Risk scoring is frozen as experimental: its switch moved here from the Risk
  // Scoring tab. Its flag is set apart from every other one (crawlers on,
  // matrixSharing and friends off, or the reverse), so a card wired to another
  // flag shows the wrong state.
  describe('Risk scoring', () => {
    it('reads its own flag — and says what off guarantees', async () => {
      render(false, undefined, true, { riskScoring: false });
      const sw = await screen.findByRole('switch', { name: 'Risk scoring' });
      await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'false'));
      expect(screen.getByText(/not certified per release/)).toBeInTheDocument();
      expect(screen.getByText(/makes the API refuse every\s+risk endpoint/)).toBeInTheDocument();
    });

    it('turns it ON by posting riskScoring:true, then reloads', async () => {
      const { authFetch } = render(true, undefined, true, { riskScoring: false });
      await userEvent.click(await screen.findByRole('switch', { name: 'Risk scoring' }));
      await waitFor(() => expect(reload).toHaveBeenCalled());
      const [, opts] = authFetch.mock.calls.find(([u]) => String(u).includes('/features/toggle'));
      expect(JSON.parse(opts.body)).toEqual({ feature: 'riskScoring', enabled: true });
    });

    it('turns it OFF by posting riskScoring:false', async () => {
      const { authFetch } = render(false, undefined, false, { riskScoring: true });
      const sw = await screen.findByRole('switch', { name: 'Risk scoring' });
      await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'true'));
      await userEvent.click(sw);
      await waitFor(() => expect(reload).toHaveBeenCalled());
      const [, opts] = authFetch.mock.calls.find(([u]) => String(u).includes('/features/toggle'));
      expect(JSON.parse(opts.body)).toEqual({ feature: 'riskScoring', enabled: false });
    });
  });

  // The local model behind custom reports moved here from the old LLM tab, which
  // is now the risk-scoring provider only and disappears with that flag.
  describe('Local model status (under Custom reports)', () => {
    const MODEL = { '/api/admin/nl-reports/config': { reachable: true, model: 'local-model-x', fixed: true } };

    it('is shown while custom reports are on, to a user with admin.llm', async () => {
      render(true, undefined, false, { customReports: true }, {
        routes: MODEL, user: { hasWildcard: false, permissions: new Set(['admin.feature-flags', 'admin.llm']) },
      });
      expect(await screen.findByText('local-model-x')).toBeInTheDocument();
      expect(screen.getByText('Model server reachable')).toBeInTheDocument();
    });

    it('is not shown while custom reports are off, and is not even fetched', async () => {
      const { authFetch } = render(true, undefined, false, { customReports: false }, { routes: MODEL });
      await screen.findByRole('switch', { name: 'Custom reports' });
      expect(screen.queryByText(/Local LLM for report generator/)).toBeNull();
      expect(authFetch.mock.calls.some(([u]) => String(u).includes('/nl-reports/config'))).toBe(false);
    });

    it('is not shown to a user without admin.llm — its endpoint would refuse them', async () => {
      const { authFetch } = render(true, undefined, false, { customReports: true }, {
        routes: MODEL, user: { hasWildcard: false, permissions: new Set(['admin.feature-flags']) },
      });
      await screen.findByRole('switch', { name: 'Custom reports' });
      expect(screen.queryByText(/Local LLM for report generator/)).toBeNull();
      expect(authFetch.mock.calls.some(([u]) => String(u).includes('/nl-reports/config'))).toBe(false);
    });
  });

  describe('Organisation knowledge', () => {
    it('turns it ON by posting orgKnowledge:true, and says the text goes to the model', async () => {
      const { authFetch } = render(true, undefined, false);
      const sw = await screen.findByRole('switch', { name: 'Organisation knowledge' });
      await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'false'));
      expect(screen.getByText(/the text of what is uploaded is sent/)).toBeInTheDocument();
      await userEvent.click(sw);
      await waitFor(() => expect(reload).toHaveBeenCalled());
      const [, opts] = authFetch.mock.calls.find(([u]) => String(u).includes('/features/toggle'));
      expect(JSON.parse(opts.body)).toEqual({ feature: 'orgKnowledge', enabled: true });
    });
  });

  describe('Composition review', () => {
    it('turns it ON by posting compositionReview:true, and says saved reviews are kept', async () => {
      const { authFetch } = render(true, undefined, false);
      const sw = await screen.findByRole('switch', { name: 'Composition review' });
      await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'false'));
      expect(screen.getByText(/reviews and campaigns already saved are kept/)).toBeInTheDocument();
      await userEvent.click(sw);
      await waitFor(() => expect(reload).toHaveBeenCalled());
      const [, opts] = authFetch.mock.calls.find(([u]) => String(u).includes('/features/toggle'));
      expect(JSON.parse(opts.body)).toEqual({ feature: 'compositionReview', enabled: true });
    });
  });

  describe('Access graph', () => {
    it('turns it ON by posting accessGraph:true, and says turning it off brings the old graph back', async () => {
      const { authFetch } = render(true, undefined, false);
      const sw = await screen.findByRole('switch', { name: 'Access graph' });
      await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'false'));
      expect(screen.getByText(/turning it off brings the previous graph back/)).toBeInTheDocument();
      await userEvent.click(sw);
      await waitFor(() => expect(reload).toHaveBeenCalled());
      const [, opts] = authFetch.mock.calls.find(([u]) => String(u).includes('/features/toggle'));
      expect(JSON.parse(opts.body)).toEqual({ feature: 'accessGraph', enabled: true });
    });
  });

  describe('Accountables from source owners', () => {
    it('reads its own flag and turns it OFF by posting sourceOwnerAccountables:false', async () => {
      const { authFetch } = render(true, undefined, true);
      const sw = await screen.findByRole('switch', { name: 'Accountables from source owners' });
      await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'true'));
      await userEvent.click(sw);
      await waitFor(() => expect(reload).toHaveBeenCalled());
      const [, opts] = authFetch.mock.calls.find(([u]) => String(u).includes('/features/toggle'));
      expect(JSON.parse(opts.body)).toEqual({ feature: 'sourceOwnerAccountables', enabled: false });
    });

    it('the name match is its own switch: turning it ON posts sourceOwnerNameMatch:true', async () => {
      const { authFetch } = render(false, undefined, false);
      const sw = await screen.findByRole('switch', { name: '…also match owners by name' });
      await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'false'));
      await userEvent.click(sw);
      await waitFor(() => expect(reload).toHaveBeenCalled());
      const [, opts] = authFetch.mock.calls.find(([u]) => String(u).includes('/features/toggle'));
      expect(JSON.parse(opts.body)).toEqual({ feature: 'sourceOwnerNameMatch', enabled: true });
    });

    it('says that switching it off leaves every Accountable as it is', async () => {
      render(false);
      expect(await screen.findByText(/Turning this off leaves every Accountable as it is/)).toBeInTheDocument();
    });
  });

  it('links to the experimental-features docs for the running build', async () => {
    render(false);
    const link = await screen.findByRole('link', { name: /Read more in the documentation/ });
    // An edge build (8-digit date segment) must link to /edge/, not /stable/.
    expect(link).toHaveAttribute(
      'href',
      'https://docs.identityatlas.io/edge/reference/experimental-features/'
    );
  });
});
