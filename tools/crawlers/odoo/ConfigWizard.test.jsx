/**
 * Render smoke test for the Odoo wizard. renderToStaticMarkup never attaches
 * event handlers, so this catches import/relocation mistakes (a bad @ui/ path, a
 * missing shared component) — not interaction bugs. The branching logic is
 * unit-tested in wizardLogic.test.js.
 */
import { describe, it, expect } from 'vitest';
import ConfigWizard from './ConfigWizard.jsx';
import { makeWizardRenderer, networkAccessRenderTests } from '../shared/wizardTestKit.js';

const render = makeWizardRenderer(ConfigWizard);

describe('Odoo ConfigWizard render', () => {
  networkAccessRenderTests(render, { title: 'Add Odoo HR Crawler', field: 'Odoo URL' });

  it('renders the add-mode connection step', () => {
    const html = render();
    expect(html).toContain('Add Odoo HR Crawler');
    expect(html).toContain('Odoo URL');
    expect(html).toContain('Database');
  });

  it('shows all four steps in the stepper', () => {
    const html = render();
    for (const label of ['Connection', 'API key', 'Objects', 'Schedule']) {
      expect(html).toContain(label);
    }
  });

  it('renders edit mode with the stored config prefilled', () => {
    const html = render({
      isEdit: true,
      initialConfig: { id: 4, displayName: 'IIDemos HR', baseUrl: 'https://hr.iidemos.com', database: 'iidemos' },
    });
    expect(html).toContain('Edit Odoo HR Crawler');
    expect(html).toContain('https://hr.iidemos.com');
    expect(html).toContain('IIDemos HR');
  });
});
