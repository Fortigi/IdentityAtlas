// @vitest-environment jsdom
// Every field of the SharePoint wizard is found by its visible label, so a field
// whose label is not tied to its control (no name for a screen reader) fails here.
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, screen, userEvent } from '@ui/test-utils/renderWithProviders';
import ConfigWizard from './ConfigWizard.jsx';
import SiteScopeTree from './SiteScopeTree.jsx';

const STORED = {
  id: 1, displayName: 'SPO', tenantId: '11111111-2222-3333-4444-555555555555', tenantName: 'contoso', clientId: 'app-1',
};
const mount = (props = {}) => renderWithProviders(
  <ConfigWizard onComplete={() => {}} onCancel={() => {}} initialConfig={null} isEdit={false}
    authFetch={() => new Promise(() => {})} {...props} />,
);

describe('SharePoint wizard field labels', () => {
  it('names every app registration field, with its hint as the description', async () => {
    mount();
    expect(screen.getByLabelText('Crawler Name')).toHaveValue('SharePoint Online');
    expect(screen.getByLabelText('Tenant ID')).toHaveAttribute('placeholder', '00000000-0000-0000-0000-000000000000');
    expect(screen.getByLabelText('SharePoint tenant')).toHaveAccessibleDescription('contoso, contoso.sharepoint.com or its URL');
    expect(screen.getByLabelText('Client ID')).toHaveValue('');
    expect(screen.getByLabelText('Certificate with private key').tagName).toBe('TEXTAREA');
    expect(screen.getByLabelText('Certificate password')).toHaveAccessibleDescription('Only for a PFX or an encrypted private key.');

    await userEvent.type(screen.getByLabelText('Client ID'), 'abc');
    expect(screen.getByLabelText('Client ID')).toHaveValue('abc');
  });

  it('names the hand-typed site lists on the sites step', async () => {
    mount({ isEdit: true, initialConfig: { ...STORED, siteUrls: ['https://contoso.sharepoint.com/sites/hr'] } });
    expect(screen.getByLabelText('Tenant ID')).toHaveValue(STORED.tenantId);
    await userEvent.click(screen.getByRole('button', { name: 'Next →' }));
    expect(screen.getByLabelText('Only these sites')).toHaveValue('https://contoso.sharepoint.com/sites/hr');
    expect(screen.getByLabelText('Leave out')).toHaveAccessibleDescription(/with the subsites below it/);
    expect(screen.getByRole('checkbox', { name: /Subsites/ })).toBeChecked();
  });
});

describe('SharePoint SiteScopeTree labels', () => {
  const S = 'https://c.sharepoint.com/sites';
  const sites = [{ url: `${S}/hr`, title: 'HR', depth: 0 }, { url: `${S}/it`, title: 'IT', depth: 0 }];

  it('names the filter box and each Include / Exclude button by its site, and says which is on', async () => {
    const onChange = vi.fn();
    renderWithProviders(<SiteScopeTree sites={sites} truncated={false} scope={{ include: [`${S}/hr`], exclude: [] }} onChange={onChange} />);
    expect(screen.getByRole('searchbox', { name: 'Filter sites' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Include HR' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Include IT' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Exclude HR' })).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(screen.getByRole('button', { name: 'Exclude IT' }));
    expect(onChange).toHaveBeenCalledWith({ include: [`${S}/hr`], exclude: [`${S}/it`] });
  });
});
