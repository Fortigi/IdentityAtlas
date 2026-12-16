// @vitest-environment jsdom
//
// Usage on the timeline: a switch that is off by default, events that read as use
// (not as a change), and a day label that counts them apart.

import { describe, it, expect, vi } from 'vitest';
import { createElement as h } from 'react';
import { renderWithProviders, screen, userEvent } from '@ui/test-utils/renderWithProviders';
import EntityTimeline from './EntityTimeline';

const DAY_1 = '2026-12-10T09:00:00Z';
const DAY_2 = '2026-12-14T10:15:00Z';
const change = { at: DAY_1, operation: 'changed', eventKind: 'attribute', summary: 'Department: Sales → Finance', attribute: { field: 'department', from: 'Sales', to: 'Finance' } };
const used = { at: DAY_2, operation: 'used', eventKind: 'usage', summary: 'Read: Invoices', counterpartyKind: 'resource', counterpartyId: 'r1', counterpartyLabel: 'Invoices', detail: '3 times in this period.' };
const refused = { at: DAY_2, operation: 'refused', eventKind: 'usage', summary: 'Refused (read): Payroll', counterpartyKind: 'resource', counterpartyId: 'r2', counterpartyLabel: 'Payroll', detail: 'Once in this period.' };

const render = (props) => renderWithProviders(h(EntityTimeline, { loading: false, sinceDays: 90, ...props }));

describe('EntityTimeline — the usage switch', () => {
  it('is not shown on a timeline that cannot carry usage', () => {
    render({ events: [change] });
    expect(screen.queryByRole('button', { name: 'Usage' })).toBeNull();
  });

  it('is off by default and asks to switch on when pressed', async () => {
    const onUsageChange = vi.fn();
    render({ events: [change], onUsageChange });
    const button = screen.getByRole('button', { name: 'Usage' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    await userEvent.setup().click(button);
    expect(onUsageChange).toHaveBeenCalledWith(true);
  });

  it('asks to switch off when it is on', async () => {
    const onUsageChange = vi.fn();
    render({ events: [change], usage: true, onUsageChange });
    const button = screen.getByRole('button', { name: 'Usage' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    await userEvent.setup().click(button);
    expect(onUsageChange).toHaveBeenCalledWith(false);
  });

  it('names usage in the empty text only when usage is on', () => {
    const a = render({ events: [], usage: true, onUsageChange: () => {} });
    expect(screen.getByText('No changes or usage recorded in this period.')).toBeInTheDocument();
    a.unmount();
    render({ events: [], usage: false, onUsageChange: () => {} });
    expect(screen.getByText('No changes recorded in this period.')).toBeInTheDocument();
  });
});

describe('EntityTimeline — usage events', () => {
  it('shows use and a refusal with their own badges, the count as detail, and a link to the resource', async () => {
    const onOpenDetail = vi.fn();
    render({ events: [change, used, refused], usage: true, onUsageChange: () => {}, onOpenDetail });
    // The newest day is selected: the day with the two usage events.
    expect(screen.getByText('Used')).toBeInTheDocument();
    expect(screen.getByText('Refused')).toBeInTheDocument();
    expect(screen.getByText('3 times in this period.')).toBeInTheDocument();
    expect(screen.queryByText('Changed')).toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Invoices' }));
    expect(onOpenDetail).toHaveBeenCalledWith('resource', 'r1', 'Invoices');
  });

  it('counts usage apart from changes on a day, and calls the total events', () => {
    const sameDay = { ...change, at: DAY_2 };
    render({ events: [sameDay, used, refused], usage: true, onUsageChange: () => {} });
    const dot = screen.getByTitle('3 events');
    expect(dot).toBeInTheDocument();
    expect(dot.className).toMatch(/border-blue-500/);
    expect(screen.getAllByText('1 attr · 2 usage').length).toBeGreaterThan(0);
  });

  it('gives a day with only usage its own colour and keeps "changes" for a day without', () => {
    render({ events: [change, used], usage: true, onUsageChange: () => {} });
    expect(screen.getByTitle('1 event').className).toMatch(/border-teal-500/);
    expect(screen.getByTitle('1 change').className).toMatch(/border-blue-500/);
  });
});
