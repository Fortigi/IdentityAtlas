// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { createElement as h } from 'react';
import ContextRolePicker from './ContextRolePicker';
import { renderWithProviders, makeAuthFetch, screen, waitFor, userEvent } from '@ui/test-utils/renderWithProviders';

const CTX = 'c0000000-0000-0000-0000-000000000001';

function mount(props, roleNames) {
  const authFetch = makeAuthFetch({ 'role-names': { data: roleNames } });
  const onChange = vi.fn();
  renderWithProviders(h(ContextRolePicker, { contextId: CTX, includeChildren: true, value: [], onChange, ...props }), { auth: { authFetch } });
  return { authFetch, onChange, user: userEvent.setup() };
}

describe('ContextRolePicker', () => {
  it('asks for the subtree\'s role names and offers them; choosing one, then any role, reports the change', async () => {
    const { authFetch, onChange, user } = mount({}, [{ name: 'Project manager', members: 20 }, { name: 'Test lead', members: 7 }]);
    const select = await screen.findByRole('combobox', { name: 'As role' });
    expect(authFetch.mock.calls[0][0]).toBe(`/api/contexts/${CTX}/role-names?includeChildren=true`);
    expect([...select.options].map(o => o.textContent)).toEqual(['any role', 'Project manager (20)', 'Test lead (7)']);
    await user.selectOptions(select, 'Test lead');
    expect(onChange).toHaveBeenLastCalledWith(['Test lead']);
    await user.selectOptions(select, '');
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('shows the role a condition already names', async () => {
    mount({ value: ['Test lead'], includeChildren: false }, [{ name: 'Test lead', members: 7 }]);
    expect(await screen.findByRole('combobox', { name: 'As role' })).toHaveValue('Test lead');
  });

  it('shows nothing for a context whose members have no role names', async () => {
    const { authFetch } = mount({}, []);
    await waitFor(() => expect(authFetch).toHaveBeenCalled());
    expect(screen.queryByRole('combobox', { name: 'As role' })).toBeNull();
  });
});
