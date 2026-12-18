/**
 * Render smoke test for the LDAP wizard. renderToStaticMarkup attaches no event
 * handlers, so this catches import mistakes and the seeding of stored values —
 * wizardLogic.test.js covers the decisions.
 */
import { describe, it, expect } from 'vitest';
import ConfigWizard from './ConfigWizard.jsx';
import { makeWizardRenderer } from '../shared/wizardTestKit.js';

const render = makeWizardRenderer(ConfigWizard);
const securityRadios = html => [...html.matchAll(/<input[^>]*name="security"[^>]*>/g)].map(m => m[0]);

describe('LDAP ConfigWizard render', () => {
  it('renders the add-mode connection step with LDAPS selected', () => {
    const html = render();
    expect(html).toContain('Add Active Directory (LDAP) Crawler');
    expect(html).toContain('Domain controller');
    expect(html).toContain('Base DN');
    expect(html).toContain('placeholder="636"');
    const radios = securityRadios(html);
    expect(radios).toHaveLength(3);
    expect(radios[0]).toContain('value="ldaps"');
    expect(radios[0]).toContain('checked');
    expect(radios[2]).not.toContain('checked');
  });

  it('offers the CA certificate field while the connection uses TLS', () => {
    const html = render();
    expect(html).toContain('CA certificate');
    expect(html).toContain('Accept any server certificate');
  });

  it('hides the certificate settings for an unencrypted connection', () => {
    const html = render({ isEdit: true, initialConfig: { id: 3, displayName: 'Lab', host: 'dc', baseDn: 'DC=l', security: 'none' } });
    expect(html).not.toContain('CA certificate');
    expect(html).toContain('placeholder="389"');
  });

  it('edit mode seeds the stored connection values', () => {
    const html = render({
      isEdit: true,
      initialConfig: { id: 7, displayName: 'Corp AD', host: 'dc01.corp.local', port: 3269, baseDn: 'DC=corp,DC=local', username: 'reader' },
    });
    expect(html).toContain('Edit Active Directory (LDAP) Crawler');
    expect(html).toContain('value="Corp AD"');
    expect(html).toContain('value="dc01.corp.local"');
    expect(html).toContain('value="3269"');
    expect(html).toContain('value="DC=corp,DC=local"');
  });
});
