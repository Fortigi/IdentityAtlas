import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';
import ConfigWizard from './ConfigWizard.jsx';
import Summary from './Summary.jsx';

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
    expect(html).toContain('2 site collections');
    expect(html).toContain('Lists and libraries left out');
  });
  it('renders nothing without a config', () => {
    expect(renderToStaticMarkup(h(Summary, { cfg: null }))).toBe('');
  });
});
