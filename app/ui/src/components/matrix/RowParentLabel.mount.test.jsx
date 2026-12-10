// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { createElement as h } from 'react';
import { renderWithProviders, screen, userEvent } from '@ui/test-utils/renderWithProviders';
import RowParentLabel from './RowParentLabel';
import { parentTitle } from './rowParent.helpers';

const PROD = { id: 'app-prod', displayName: 'Identity Atlas', appId: '3f2a8c1d-aaaa-4bbb-8ccc-000000000001', distinguisher: '3f2a8c1d' };

describe('RowParentLabel', () => {
  it('renders nothing for a row without a parent', () => {
    const { container } = renderWithProviders(h(RowParentLabel, { parents: [] }));
    expect(container.querySelector('[data-row-parent]')).toBeNull();
    const none = renderWithProviders(h(RowParentLabel, {}));
    expect(none.container.querySelector('[data-row-parent]')).toBeNull();
  });

  it('names the application with its distinguisher and opens it on click', async () => {
    const onOpenDetail = vi.fn();
    const { container } = renderWithProviders(h(RowParentLabel, { parents: [PROD], onOpenDetail }));
    const label = container.querySelector('[data-row-parent]');
    expect(label).toHaveTextContent('in Identity Atlas · 3f2a8c1d');
    expect(label).toHaveAttribute('title', 'Identity Atlas (app id 3f2a8c1d-aaaa-4bbb-8ccc-000000000001)');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Identity Atlas' }));
    expect(onOpenDetail).toHaveBeenCalledWith('resource', 'app-prod', 'Identity Atlas');
  });

  it('shows no distinguisher when the name is unique, and counts further parents', () => {
    const { container } = renderWithProviders(h(RowParentLabel, {
      parents: [{ id: 'g1', displayName: 'APP-Admins' }, { id: 'g2', displayName: 'Other' }],
      onOpenDetail: vi.fn(),
    }));
    expect(container.querySelector('[data-row-parent]')).toHaveTextContent(/^in APP-Admins \+1$/);
    expect(container.querySelector('.font-mono')).toBeNull();
  });

  it('names a parent a context owner may not open without linking it', () => {
    renderWithProviders(h(RowParentLabel, { parents: [{ ...PROD, accessible: false }], onOpenDetail: vi.fn() }));
    expect(screen.queryByRole('button', { name: 'Identity Atlas' })).toBeNull();
    expect(screen.getByTestId('no-access-ref')).toHaveTextContent('Identity Atlas');
  });
});

describe('parentTitle', () => {
  it('lists every parent, with the app id when known', () => {
    expect(parentTitle([PROD, { displayName: 'Group X' }])).toBe(
      'Identity Atlas (app id 3f2a8c1d-aaaa-4bbb-8ccc-000000000001)\nGroup X',
    );
    expect(parentTitle(undefined)).toBe('');
  });
});
