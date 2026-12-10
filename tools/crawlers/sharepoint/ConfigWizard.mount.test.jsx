// @vitest-environment jsdom
// The SharePoint wizard mounted and driven through its three steps. It is built
// from the shared crawler-wizard parts (CrawlerField, OptionList, WizardNav,
// ScheduleSaveStep); these tests pin that the wiring between them and the form
// still saves what the user picked. Field names come from #1853's htmlFor/id.
import { describe, it, expect, vi } from 'vitest';
import { createElement as h } from 'react';
import { renderWithProviders, screen, userEvent } from '@ui/test-utils/renderWithProviders';
import ConfigWizard from './ConfigWizard.jsx';

const S = 'https://contoso.sharepoint.com/sites';
const STORED = {
  id: 7, displayName: 'SPO', tenantId: '11111111-2222-3333-4444-555555555555', tenantName: 'contoso', clientId: 'app-1',
  siteUrls: [`${S}/hr`], includeLists: false, schedules: [],
};
const json = (body, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) });

function mount(props = {}) {
  const authFetch = vi.fn((url) => (url.endsWith('/discover')
    ? json({ sites: [{ url: `${S}/hr`, title: 'HR', depth: 0 }, { url: `${S}/hr/payroll`, title: 'Payroll', depth: 1 }] })
    : json({ id: 7 })));
  const onComplete = vi.fn();
  renderWithProviders(h(ConfigWizard, { onComplete, onCancel: vi.fn(), initialConfig: null, isEdit: false, authFetch, ...props }));
  return { authFetch, onComplete };
}
const field = (label) => screen.getByLabelText(label);

describe('SharePoint ConfigWizard, mounted', () => {
  it('holds Next until the app registration is complete and explains the certificate it got', async () => {
    mount();
    const next = screen.getByRole('button', { name: /Next/ });
    expect(next.disabled).toBe(true);
    expect(screen.getByText('Paste PEM text or a base64-encoded PFX.')).toBeTruthy();
    await userEvent.type(field('Tenant ID'), STORED.tenantId);
    await userEvent.type(field('SharePoint tenant'), 'contoso');
    await userEvent.type(field('Client ID'), 'app-1');
    await userEvent.type(field('Certificate with private key'), '-----BEGIN CERTIFICATE-----');
    expect(screen.getByText(/needs both the CERTIFICATE and the PRIVATE KEY block/)).toBeTruthy();
    expect(next.disabled).toBe(true);
    expect(field('Certificate password').getAttribute('type')).toBe('password');
  });

  it('edits a stored crawler: discovers with the stored config, sets options, adds a schedule and saves', async () => {
    const { authFetch, onComplete } = mount({ isEdit: true, initialConfig: STORED });
    await userEvent.click(screen.getByRole('button', { name: /Next/ }));

    const [discoUrl, discoInit] = authFetch.mock.calls[0];
    expect(discoUrl).toBe('/api/admin/crawlers/sharepoint/discover');
    expect(JSON.parse(discoInit.body)).toEqual({ configId: 7 });
    expect(await screen.findByText('Payroll')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Edit URLs by hand' }));
    expect(field('Only these sites').value).toBe(`${S}/hr`);

    const lists = screen.getByRole('checkbox', { name: /Lists and libraries/ });
    const limited = screen.getByRole('checkbox', { name: /Limited Access/ });
    expect(screen.getByRole('checkbox', { name: /Subsites/ }).checked).toBe(true);
    expect(lists.checked).toBe(false);
    expect(limited.checked).toBe(false);
    await userEvent.click(limited);
    expect(limited.checked).toBe(true);

    await userEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(screen.getByText(/Every run reads the selected sites in full/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: '+ Add Schedule' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    const [saveUrl, saveInit] = authFetch.mock.calls.at(-1);
    expect(saveUrl).toBe('/api/admin/crawler-configs/7');
    expect(saveInit.method).toBe('PATCH');
    const { displayName, config } = JSON.parse(saveInit.body);
    expect(displayName).toBe('SPO');
    expect(config).toMatchObject({ siteUrls: [`${S}/hr`], includeSubsites: true, includeLists: false, includeLimitedAccess: true });
    expect(config.schedules).toEqual([{ enabled: true, syncMode: 'full', frequency: 'daily', hour: 3, minute: 0 }]);
    expect(config).not.toHaveProperty('certificate');
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('goes back a step from the sites and from the schedule', async () => {
    mount({ isEdit: true, initialConfig: STORED });
    await userEvent.click(screen.getByRole('button', { name: /Next/ }));
    await screen.findByText('Payroll');
    await userEvent.click(screen.getByRole('button', { name: /Next/ }));
    await userEvent.click(screen.getByRole('button', { name: /Back/ }));
    expect(screen.getByText('Which sites should this crawler read?')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /Back/ }));
    expect(screen.getByText('Certificate with private key')).toBeTruthy();
  });
});
