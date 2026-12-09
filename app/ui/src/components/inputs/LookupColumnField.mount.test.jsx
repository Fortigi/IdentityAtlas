// @vitest-environment jsdom
//
// A list-of-fields parameter picked in the column dialog: the lookup is fetched
// whole (with the form values it depends on), grouped, and what leaves the
// component is the ordered list of field keys.

import { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, screen, fireEvent, waitFor, makeAuthFetch } from '@ui/test-utils/renderWithProviders';
import LookupColumnField from '@ui/components/inputs/LookupColumnField';

const OPTIONS = [
  { value: 'entitlement.system', label: 'System' },
  { value: 'entitlement.owner', label: 'Entitlement owner', group: 'Entitlement owner', itemLabel: 'Name' },
  { value: 'entitlement.owner.department', label: 'Entitlement owner › Department', group: 'Entitlement owner', itemLabel: 'Department' },
];

function fetchSpy() {
  const urls = [];
  const authFetch = makeAuthFetch(async (url) => {
    urls.push(url);
    const u = new URL(url, 'http://localhost');
    if (u.searchParams.has('ids')) return { data: [{ value: 'context.ext.old', label: 'Context · old' }] };
    return { q: '', data: OPTIONS };
  });
  return { authFetch, urls };
}

function mount(props = {}) {
  const { authFetch, urls } = fetchSpy();
  const onChange = vi.fn();
  function Harness() {
    const [value, setValue] = useState(props.value ?? ['entitlement.system']);
    return <LookupColumnField source="access-review-fields" value={value} defaultValue={['entitlement.system']}
      dependsOn={{ contexts: ['c1'] }} onChange={(v) => { onChange(v); setValue(v); }} {...props} />;
  }
  renderWithProviders(<Harness />, { auth: { authFetch } });
  return { onChange, urls };
}

describe('LookupColumnField', () => {
  it('fetches the whole list with the values it depends on, and shows the chosen fields as chips', async () => {
    const { urls } = mount();
    expect(await screen.findByRole('button', { name: 'Remove System' })).toBeInTheDocument();
    await waitFor(() => expect(urls[0]).toBe('/api/lookups/access-review-fields?q=&limit=1000&contexts=c1'));
  });

  it('adds a linked item\'s field from one click deeper, and resets to the default', async () => {
    const { onChange } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Choose…' }));
    fireEvent.click(await screen.findByRole('button', { name: /Entitlement owner/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Department' }));
    expect(onChange).toHaveBeenLastCalledWith(['entitlement.system', 'entitlement.owner.department']);
    fireEvent.click(screen.getByRole('button', { name: 'Reset to default' }));
    expect(onChange).toHaveBeenLastCalledWith(['entitlement.system']);
  });

  it('names a chosen field the list no longer holds by asking the source', async () => {
    const { urls } = mount({ value: ['context.ext.old'] });
    expect(await screen.findByRole('button', { name: 'Remove Context · old' })).toBeInTheDocument();
    expect(urls.some(u => u.includes('ids=context.ext.old'))).toBe(true);
  });

  it('shows an empty list when the lookup fails, and keeps the chosen keys', async () => {
    const authFetch = makeAuthFetch(async () => { throw new Error('down'); });
    renderWithProviders(<LookupColumnField source="x" value={['a.b']} onChange={() => {}} />, { auth: { authFetch } });
    expect(await screen.findByRole('button', { name: 'Remove a.b' })).toBeInTheDocument();
  });
});
