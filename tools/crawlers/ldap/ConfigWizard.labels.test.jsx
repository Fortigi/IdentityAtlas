// @vitest-environment jsdom
// Every field of the LDAP wizard is found by its visible label, so a field whose
// label is not tied to its control (no name for a screen reader) fails here.
import { describe, it, expect } from 'vitest';
import { renderWithProviders, screen, userEvent } from '@ui/test-utils/renderWithProviders';
import ConfigWizard from './ConfigWizard.jsx';

const mount = (props = {}) => renderWithProviders(
  <ConfigWizard onComplete={() => {}} onCancel={() => {}} initialConfig={null} isEdit={false}
    authFetch={() => new Promise(() => {})} {...props} />,
);

describe('LDAP wizard field labels', () => {
  it('names every connection field, with its hint as the description', async () => {
    mount();
    expect(screen.getByLabelText('Crawler Name')).toHaveValue('Active Directory');
    expect(screen.getByLabelText('Domain controller'))
      .toHaveAccessibleDescription("Use the name on the domain controller's certificate for LDAPS");
    expect(screen.getByLabelText('Port (optional)')).toHaveAccessibleDescription('Blank = 636');
    expect(screen.getByLabelText('Base DN')).toHaveAttribute('placeholder', 'DC=corp,DC=local');
    expect(screen.getByLabelText('CA certificate (optional)').tagName).toBe('TEXTAREA');
    const security = screen.getByRole('group', { name: 'Connection security' });
    expect(security).toContainElement(screen.getAllByRole('radio')[0]);
    expect(screen.getByRole('checkbox', { name: /Accept any server certificate/ })).not.toBeChecked();

    await userEvent.click(screen.getByRole('button', { name: /Advanced/ }));
    expect(screen.getByLabelText('Page size')).toHaveValue(500);
    expect(screen.getByLabelText('Timeout (seconds)')).toHaveAccessibleDescription('Per LDAP request (default 120)');
    expect(screen.getByLabelText('System name (optional)')).toHaveValue('');
  });

  it('typing into a labelled field updates that field', async () => {
    mount();
    await userEvent.type(screen.getByLabelText('Domain controller'), 'dc01');
    expect(screen.getByLabelText('Domain controller')).toHaveValue('dc01');
  });

  it('names the bind account fields on the next step', async () => {
    mount({ isEdit: true, initialConfig: { id: 2, displayName: 'Corp AD', host: 'dc01', baseDn: 'DC=corp,DC=local' } });
    await userEvent.click(screen.getByRole('button', { name: 'Next →' }));
    expect(screen.getByLabelText('Username')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
  });
});
