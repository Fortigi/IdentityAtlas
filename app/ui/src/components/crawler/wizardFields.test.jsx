// @vitest-environment jsdom
//
// The shared wizard field primitives, used by every crawler wizard.
//
// The structural assertions are the load-bearing ones: the crawler e2e tests
// select fields with `label:has-text("X") + input`, so the label and its control
// have to stay SIBLINGS. A refactor that nested the input inside the label would
// look identical on screen and silently break every wizard's end-to-end coverage.
import { describe, it, expect, vi } from 'vitest';
import { createElement as h } from 'react';
import {
  CrawlerField, OptionList, WizardNav, ScheduleList, NetworkAccessOptions,
  WIZARD_NEXT_CLS, WIZARD_BACK_CLS, FIELD_LABEL_CLS, FIELD_INPUT_CLS,
} from './wizardFields';
import { buttonClass } from '@ui/components/ui/buttonStyles';
import { renderWithProviders, screen, userEvent } from '@ui/test-utils/renderWithProviders';

// Style Guide § 1: blue is what you click; green is the brand and the "success"
// status, never an action. This used to be held by the local/no-off-palette-action
// lint rule, which #1895 retired in favour of local/no-raw-palette. Since #1896
// both strings are the shared Button's own recipe (`primary` is the blue token
// pair), so what is asserted here is that the derivation is real — a hand-written
// copy of the recipe would drift from the component the wizards render.
describe('wizard action button palette', () => {
  const OFF_PALETTE_ACTION_FILL = /\bbg-(?:green|emerald|teal|indigo|violet|purple|fuchsia|success|brand)\b/;

  it('paints the one primary action blue, and nothing else', () => {
    expect(WIZARD_NEXT_CLS).toBe(buttonClass('primary', 'lg'));
    expect(WIZARD_NEXT_CLS).toMatch(/\bbg-primary\b/);
    expect(WIZARD_NEXT_CLS).toMatch(/\btext-white\b/);
    expect(WIZARD_NEXT_CLS).not.toMatch(OFF_PALETTE_ACTION_FILL);
  });

  it('keeps Back a neutral secondary, not a second primary', () => {
    expect(WIZARD_BACK_CLS).toBe(buttonClass('subtle', 'lg'));
    expect(WIZARD_BACK_CLS).not.toMatch(/\btext-white\b/);
    expect(WIZARD_BACK_CLS).not.toMatch(OFF_PALETTE_ACTION_FILL);
    expect(WIZARD_BACK_CLS).not.toMatch(/\bbg-primary\b/);
  });

  // Every raw palette class in these files was replaced by a token in #1896;
  // the ratchet enforces that from .ci/ui-palette-baseline.json, and this is
  // the same rule where the strings are declared.
  it('names no raw palette tier at all', () => {
    for (const cls of [WIZARD_NEXT_CLS, WIZARD_BACK_CLS, FIELD_LABEL_CLS, FIELD_INPUT_CLS]) {
      expect(cls).not.toMatch(/\b(?:bg|text|border|hover:bg|hover:text|dark:[\w-]+)-(?:gray|blue|red|green|amber|slate)-\d{2,3}\b/);
    }
  });

  it('renders Next with the primary classes and Back with the secondary ones', () => {
    renderWithProviders(h(WizardNav, { onBack: vi.fn(), onNext: vi.fn() }));
    expect(screen.getByRole('button', { name: 'Next →' }).className).toBe(WIZARD_NEXT_CLS);
    expect(screen.getByRole('button', { name: '← Back' }).className).toBe(WIZARD_BACK_CLS);
  });
});

describe('CrawlerField', () => {
  const render = (props) => renderWithProviders(h(CrawlerField, { value: '', onChange: vi.fn(), ...props }));

  it('keeps the label and the input as siblings — the e2e selectors depend on it', () => {
    render({ label: 'Username' });
    const label = screen.getByText('Username');
    const input = screen.getByRole('textbox');
    expect(label.nextElementSibling).toBe(input);
  });

  it('reports the typed value, not the event', async () => {
    const onChange = vi.fn();
    render({ label: 'Base URL', onChange });
    await userEvent.type(screen.getByRole('textbox'), 'x');
    expect(onChange).toHaveBeenCalledWith('x');
  });

  it('marks an optional field without changing its label text', () => {
    render({ label: 'Scope', optional: true });
    expect(screen.getByText('Scope')).toBeInTheDocument();
    expect(screen.getByText('(optional)')).toBeInTheDocument();
  });

  it('renders a hint under the control when given one, and nothing when not', () => {
    const { unmount } = render({ label: 'A', hint: 'how this is used' });
    expect(screen.getByText('how this is used')).toBeInTheDocument();
    unmount();
    render({ label: 'A' });
    expect(screen.queryByText('how this is used')).not.toBeInTheDocument();
  });

  it('masks a secret field', () => {
    render({ label: 'Password', type: 'password', placeholder: '••••' });
    expect(screen.getByPlaceholderText('••••')).toHaveAttribute('type', 'password');
  });

  it('renders a textarea instead of an input when given rows', () => {
    // The cookie field is multi-line; a single-line input would truncate what a
    // user pastes in without saying so.
    render({ label: 'Cookie String', rows: 3 });
    const box = screen.getByRole('textbox');
    expect(box.tagName).toBe('TEXTAREA');
    expect(box).toHaveAttribute('rows', '3');
  });

  it('names the input by its visible label, so a screen reader announces it', () => {
    render({ label: 'Base URL', placeholder: 'https://x' });
    const input = screen.getByLabelText('Base URL');
    expect(input.tagName).toBe('INPUT');
    expect(screen.getByRole('textbox', { name: 'Base URL' })).toBe(input);
  });

  it('includes the optional marker in the name and labels a textarea the same way', () => {
    render({ label: 'Notes', optional: true, rows: 2 });
    expect(screen.getByLabelText('Notes (optional)').tagName).toBe('TEXTAREA');
  });

  it('gives two fields with the same label their own ids', () => {
    renderWithProviders(h('div', null,
      h(CrawlerField, { label: 'Name', value: 'a', onChange: vi.fn() }),
      h(CrawlerField, { label: 'Name', value: 'b', onChange: vi.fn() })));
    const [a, b] = screen.getAllByLabelText('Name');
    expect(a).toHaveValue('a');
    expect(b).toHaveValue('b');
    expect(a.id).not.toBe(b.id);
  });

  it('describes the control with its hint, and adds no description without one', () => {
    const { unmount } = render({ label: 'Port', hint: 'Blank = 636' });
    expect(screen.getByLabelText('Port')).toHaveAccessibleDescription('Blank = 636');
    unmount();
    render({ label: 'Port' });
    expect(screen.getByLabelText('Port')).not.toHaveAttribute('aria-describedby');
  });

  it('renders extra content passed as children, under the control', () => {
    render({ label: 'Cookie String', rows: 3, children: h('button', null, 'How do I get this?') });
    expect(screen.getByRole('button', { name: 'How do I get this?' })).toBeInTheDocument();
  });
});

describe('OptionList', () => {
  const OPTIONS = [
    { id: 'a', label: 'Alpha', description: 'the first' },
    { id: 'b', label: 'Beta', description: 'the second' },
  ];

  it('renders radios with only the selected one checked', () => {
    renderWithProviders(h(OptionList, { options: OPTIONS, name: 'x', selected: 'b', onSelect: vi.fn() }));
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(radios[0]).not.toBeChecked();
    expect(radios[1]).toBeChecked();
    expect(screen.getByText('the first')).toBeInTheDocument();
  });

  it('reports the chosen key when a radio is picked', async () => {
    const onSelect = vi.fn();
    renderWithProviders(h(OptionList, { options: OPTIONS, name: 'x', selected: 'a', onSelect }));
    await userEvent.click(screen.getByText('Beta'));
    expect(onSelect).toHaveBeenCalledWith('b', true);
  });

  it('renders checkboxes from a selection map, and reports checked state', async () => {
    const onSelect = vi.fn();
    const opts = [{ key: 'users', label: 'Users' }, { key: 'groups', label: 'Groups' }];
    renderWithProviders(h(OptionList, {
      options: opts, type: 'checkbox', selected: { users: true, groups: false }, onSelect,
    }));
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes[0]).toBeChecked();
    expect(boxes[1]).not.toBeChecked();

    await userEvent.click(boxes[1]);
    expect(onSelect).toHaveBeenCalledWith('groups', true);
  });

  it('names the whole list as a group when given a label', () => {
    renderWithProviders(h(OptionList, { options: OPTIONS, name: 'x', selected: 'a', onSelect: vi.fn(), label: 'Connection security' }));
    const group = screen.getByRole('group', { name: 'Connection security' });
    expect(group).toContainElement(screen.getByRole('radio', { name: /Alpha/ }));
    expect(group).toContainElement(screen.getByRole('radio', { name: /Beta/ }));
  });

  it('renders no group without a label', () => {
    renderWithProviders(h(OptionList, { options: OPTIONS, name: 'x', selected: 'a', onSelect: vi.fn() }));
    expect(screen.queryByRole('group')).toBeNull();
  });
});

describe('NetworkAccessOptions', () => {
  it('renders both opt-ins as checkboxes reflecting the current value', () => {
    renderWithProviders(h(NetworkAccessOptions, { value: { allowPrivateNetwork: true, allowInsecureHttp: false }, onChange: vi.fn() }));
    expect(screen.getByRole('group', { name: 'Network access' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Allow private network/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Allow insecure HTTP/ })).not.toBeChecked();
  });

  it('reports the flag name and its new state when toggled', async () => {
    const onChange = vi.fn();
    renderWithProviders(h(NetworkAccessOptions, { value: { allowPrivateNetwork: false, allowInsecureHttp: false }, onChange }));
    await userEvent.click(screen.getByRole('checkbox', { name: /Allow insecure HTTP/ }));
    expect(onChange).toHaveBeenCalledWith('allowInsecureHttp', true);
  });
});

describe('WizardNav', () => {
  it('shows only Next on the first step', () => {
    renderWithProviders(h(WizardNav, { onNext: vi.fn() }));
    expect(screen.getByRole('button', { name: 'Next →' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '← Back' })).not.toBeInTheDocument();
  });

  it('shows Back and Next once there is somewhere to go back to', async () => {
    const onBack = vi.fn();
    const onNext = vi.fn();
    renderWithProviders(h(WizardNav, { onBack, onNext }));
    await userEvent.click(screen.getByRole('button', { name: '← Back' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next →' }));
    expect(onBack).toHaveBeenCalled();
    expect(onNext).toHaveBeenCalled();
  });

  it('disables Next while the step is incomplete, so it cannot be clicked past', async () => {
    const onNext = vi.fn();
    renderWithProviders(h(WizardNav, { onNext, nextDisabled: true }));
    const next = screen.getByRole('button', { name: 'Next →' });
    expect(next).toBeDisabled();
    await userEvent.click(next);
    expect(onNext).not.toHaveBeenCalled();
  });

  it('takes a custom label for the final save button', () => {
    renderWithProviders(h(WizardNav, { onBack: vi.fn(), onNext: vi.fn(), nextLabel: 'Add Crawler' }));
    expect(screen.getByRole('button', { name: 'Add Crawler' })).toBeInTheDocument();
  });
});

describe('ScheduleList', () => {
  it('says so when nothing is scheduled', () => {
    renderWithProviders(h(ScheduleList, { schedules: [], onChange: vi.fn() }));
    expect(screen.getByText(/No schedules configured/)).toBeInTheDocument();
  });

  it('adds a daily full-sync schedule, and drops the empty-state line', async () => {
    const onChange = vi.fn();
    renderWithProviders(h(ScheduleList, { schedules: [], onChange }));
    await userEvent.click(screen.getByRole('button', { name: '+ Add Schedule' }));
    expect(onChange).toHaveBeenCalledWith([
      { enabled: true, syncMode: 'full', frequency: 'daily', hour: 2, minute: 0 },
    ]);
  });

  it('lets a crawler override the schedule it adds', async () => {
    const onChange = vi.fn();
    renderWithProviders(h(ScheduleList, {
      schedules: [], onChange, defaultSchedule: { syncMode: 'delta', hour: 5 },
    }));
    await userEvent.click(screen.getByRole('button', { name: '+ Add Schedule' }));
    expect(onChange).toHaveBeenCalledWith([
      { enabled: true, syncMode: 'delta', frequency: 'daily', hour: 5, minute: 0 },
    ]);
  });

  it('renders an editor per configured schedule instead of the empty state', () => {
    renderWithProviders(h(ScheduleList, {
      schedules: [{ frequency: 'daily', hour: 2, minute: 0, syncMode: 'full' }], onChange: vi.fn(),
    }));
    expect(screen.queryByText(/No schedules configured/)).not.toBeInTheDocument();
  });
});
