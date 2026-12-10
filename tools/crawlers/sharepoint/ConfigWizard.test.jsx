import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';
import ConfigWizard from './ConfigWizard.jsx';
import Summary from './Summary.jsx';
import SiteScopeTree from './SiteScopeTree.jsx';

const render = (props) => renderToStaticMarkup(h(ConfigWizard, { onComplete: () => {}, onCancel: () => {}, initialConfig: null, isEdit: false, authFetch: () => new Promise(() => {}), ...props }));

describe('SharePoint ConfigWizard', () => {
  it('renders the app registration step with the certificate field', () => {
    const html = render();
    expect(html).toContain('Add SharePoint Online Crawler');
    expect(html).toContain('Sites.FullControl.All');
    expect(html).toContain('Certificate with private key');
  });
  it('renders the edit title and keeps the stored certificate hint', () => {
    const html = render({ isEdit: true, initialConfig: { id: 1, tenantName: 'contoso', config: {} } });
    expect(html).toContain('Edit SharePoint Online Crawler');
    expect(html).toContain('Leave blank to keep the stored certificate.');
  });
});

describe('SharePoint Summary', () => {
  it('shows the tenant and the site scope', () => {
    const html = renderToStaticMarkup(h(Summary, { cfg: { tenantName: 'contoso', siteUrls: ['a', 'b'], includeLists: false } }));
    expect(html).toContain('contoso');
    expect(html).toContain('2 sites and the subsites below them');
    expect(html).toContain('Lists and libraries left out');
  });
  it('renders nothing without a config', () => {
    expect(renderToStaticMarkup(h(Summary, { cfg: null }))).toBe('');
  });
});

describe('SharePoint SiteScopeTree', () => {
  const S = 'https://c.sharepoint.com/sites';
  const sites = [
    { url: `${S}/hr`, title: 'HR', depth: 0 },
    { url: `${S}/hr/payroll`, title: 'Payroll', depth: 1 },
    { url: `${S}/hr/recruitment`, title: 'Recruitment', depth: 1, error: 'Subsites could not be listed (HTTP 500).' },
  ];
  const tree = (props) => renderToStaticMarkup(h(SiteScopeTree, { sites, truncated: false, scope: { include: [], exclude: [] }, onChange: () => {}, ...props }));
  it('indents subsites and shows what the crawler does with each', () => {
    const html = tree({ scope: { include: [`${S}/hr/payroll`], exclude: [] } });
    expect(html).toContain('padding-left:1.25rem');
    expect(html).toContain('permissions only');
    expect(html.match(/>read</g)).toHaveLength(1);
    expect(html.match(/left out/g)).toHaveLength(1);
    expect(html).toContain('Subsites could not be listed (HTTP 500).');
    expect(html).not.toContain('took too long');
  });
  it('says when the list is incomplete and names configured URLs it does not show', () => {
    const html = tree({ truncated: true, scope: { include: [], exclude: [`${S}/typed`] } });
    expect(html).toContain('took too long');
    expect(html).toContain(`${S}/typed`);
  });
});
