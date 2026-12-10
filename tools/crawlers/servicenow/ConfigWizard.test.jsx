/**
 * Render smoke test for the ServiceNow wizard. renderToStaticMarkup attaches no
 * event handlers, so this catches import mistakes and the seeding of stored
 * values — wizardLogic.test.js covers the decisions.
 */
import { describe, it, expect } from 'vitest';
import ConfigWizard from './ConfigWizard.jsx';
import { makeWizardRenderer, networkAccessRenderTests } from '../shared/wizardTestKit.js';

const render = makeWizardRenderer(ConfigWizard);
const authRadios = html => [...html.matchAll(/<input[^>]*name="authMethod"[^>]*>/g)].map(m => m[0]);

describe('ServiceNow ConfigWizard render', () => {
  networkAccessRenderTests(render, { title: 'Add ServiceNow Crawler', field: 'Instance' });

  it('renders the add-mode connection step with basic auth and its fields', () => {
    const html = render();
    const radios = authRadios(html);
    expect(radios).toHaveLength(2);
    expect(radios[0]).toContain('value="BasicAuth"');
    expect(radios[0]).toContain('checked');
    expect(radios[1]).not.toContain('checked');
    expect(html).toContain('snc_basic_auth_api_access');
    expect(html).toContain('Username');
    expect(html).toContain('Password');
    expect(html).not.toContain('Client ID');
  });

  it('shows the OAuth client fields, without a token endpoint, for a stored OAuth config', () => {
    const html = render({
      isEdit: true,
      initialConfig: { id: 4, displayName: 'Prod SN', baseUrl: 'prod1', authMethod: 'OAuth2CC', clientId: 'client-123' },
    });
    expect(html).toContain('Edit ServiceNow Crawler');
    expect(authRadios(html)[1]).toContain('checked');
    expect(html).toContain('value="client-123"');
    expect(html).toContain('Client Secret');
    expect(html).not.toContain('Token Endpoint');
    expect(html).not.toContain('Username');
  });

  it('edit mode seeds the stored values and shows where a bare instance name connects to', () => {
    const html = render({
      isEdit: true,
      initialConfig: { id: 7, displayName: 'Prod SN', baseUrl: 'dev12345', authMethod: 'BasicAuth', username: 'svc-ia' },
    });
    expect(html).toContain('value="Prod SN"');
    expect(html).toContain('value="dev12345"');
    expect(html).toContain('value="svc-ia"');
    expect(html).toContain('https://dev12345.service-now.com');
  });
});
