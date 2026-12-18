// @vitest-environment jsdom
//
// The whole steps crawler wizards share: credentials, and schedule-and-save.
import { describe, it, expect, vi } from 'vitest';
import { createElement as h } from 'react';
import { BindCrawlerWizard, CredentialsStep, ScheduleSaveStep } from './wizardSteps';
import { buttonClass } from '@ui/components/ui/buttonStyles';
import { renderWithProviders, screen, userEvent } from '@ui/test-utils/renderWithProviders';

describe('CredentialsStep', () => {
  const render = (props) => renderWithProviders(h(CredentialsStep, {
    intro: 'Bind as a reader.', authMethod: 'BasicAuth', values: {}, onChange: vi.fn(),
    onBack: vi.fn(), onNext: vi.fn(), ...props,
  }));

  it('shows the intro and the credential fields; the keep-password note only when editing', () => {
    render({ placeholders: { username: 'svc@corp' } });
    expect(screen.getByText('Bind as a reader.')).toBeTruthy();
    expect(screen.getByPlaceholderText('svc@corp')).toBeTruthy();
    expect(screen.queryByText(/leave the password blank/)).toBeNull();
  });

  it('says the stored password is kept when editing', () => {
    render({ isEdit: true });
    expect(screen.getByText(/leave the password blank to keep the stored value/)).toBeTruthy();
  });

  it('wires Back and Next, and holds Next while it is disabled', async () => {
    const onBack = vi.fn();
    const onNext = vi.fn();
    render({ onBack, onNext });
    await userEvent.click(screen.getByRole('button', { name: /Back/ }));
    await userEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('does not go on while Next is disabled', async () => {
    const onNext = vi.fn();
    render({ onNext, nextDisabled: true });
    await userEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(onNext).not.toHaveBeenCalled();
  });
});

describe('ScheduleSaveStep', () => {
  const render = (props) => renderWithProviders(h(ScheduleSaveStep, {
    intro: 'Every run is a full read.', schedules: [], onChange: vi.fn(), onBack: vi.fn(), onSave: vi.fn(), ...props,
  }));

  it('labels the save button by state: add, save changes, saving', () => {
    const { unmount } = render();
    expect(screen.getByRole('button', { name: 'Add Crawler' })).toBeTruthy();
    unmount();
    const second = render({ isEdit: true });
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeTruthy();
    second.unmount();
    render({ isEdit: true, saving: true });
    expect(screen.getByRole('button', { name: 'Saving…' }).disabled).toBe(true);
  });

  it('adds the crawler\'s own default schedule', async () => {
    const onChange = vi.fn();
    render({ onChange, defaultSchedule: { hour: 3 } });
    await userEvent.click(screen.getByRole('button', { name: '+ Add Schedule' }));
    expect(onChange).toHaveBeenCalledWith([{ enabled: true, syncMode: 'full', frequency: 'daily', hour: 3, minute: 0 }]);
  });

  it('saves on the last button and goes back on Back', async () => {
    const onSave = vi.fn();
    const onBack = vi.fn();
    render({ onSave, onBack });
    expect(screen.getByText('Every run is a full read.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Add Crawler' }));
    await userEvent.click(screen.getByRole('button', { name: /Back/ }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  // The primary token IS the blue pair (blue-600 light / blue-700 dark,
  // index.css) — since #1896 the step buttons read it from the shared Button
  // instead of spelling it out, so there is no `dark:` counterpart to assert.
  it('draws the save button as the blue primary, not green', () => {
    render();
    const save = screen.getByRole('button', { name: 'Add Crawler' });
    expect(save.className).toBe(buttonClass('primary', 'lg'));
    expect(save.className).toContain('bg-primary');
    expect(save.className).not.toMatch(/\bbg-(?:green|success)\b/);
  });
});

describe('BindCrawlerWizard', () => {
  const render = (step, props = {}) => {
    const setStep = vi.fn();
    const onSave = vi.fn();
    renderWithProviders(h(BindCrawlerWizard, {
      title: 'Add X Crawler', stepLabels: ['Connection', 'Bind', 'Objects', 'Schedule'], step, setStep,
      onCancel: vi.fn(), connection: h('p', null, 'connection step'),
      credentials: { intro: 'bind intro', authMethod: 'BasicAuth', values: {}, onChange: vi.fn() },
      schedule: { intro: 'schedule intro', schedules: [], onChange: vi.fn(), onSave },
      ...props,
    }, h('p', null, 'own step three')));
    return { setStep, onSave };
  };

  it('shows only the current step: the connection, then the bind account, then its own step, then the schedule', () => {
    render(1);
    expect(screen.getByText('Add X Crawler')).toBeTruthy();
    for (const label of ['Connection', 'Bind', 'Objects', 'Schedule']) expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    expect(screen.getByText('connection step')).toBeTruthy();
    expect(screen.queryByText('bind intro')).toBeNull();
    expect(screen.queryByText('own step three')).toBeNull();
  });

  it('step 2 goes back to 1 and on to 3', async () => {
    const { setStep } = render(2);
    expect(screen.getByText('bind intro')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /Back/ }));
    await userEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(setStep.mock.calls.map(c => c[0])).toEqual([1, 3]);
  });

  it("step 3 is the crawler's own", () => {
    render(3);
    expect(screen.getByText('own step three')).toBeTruthy();
    expect(screen.queryByText('schedule intro')).toBeNull();
  });

  it('step 4 goes back to 3 and saves, with the edit label when editing', async () => {
    const { setStep, onSave } = render(4, { isEdit: true });
    await userEvent.click(screen.getByRole('button', { name: /Back/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(setStep).toHaveBeenCalledWith(3);
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});
