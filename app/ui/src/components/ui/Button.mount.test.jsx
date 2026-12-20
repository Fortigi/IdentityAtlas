// @vitest-environment jsdom
// The one button: seven variants, four sizes, all painted from the design
// tokens — a raw palette class here is the sprawl coming back.
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, screen, userEvent } from '@ui/test-utils/renderWithProviders';
import Button from '@ui/components/ui/Button';
import { buttonClass, isButtonSize } from '@ui/components/ui/buttonStyles';

const button = (name) => screen.getByRole('button', { name });

// Every variant's pinned class set — the recipe each one replaces, in tokens.
const VARIANT_CLASSES = {
  primary: ['bg-primary', 'text-on-accent', 'hover:bg-primary-hover'],
  secondary: ['border-border', 'bg-surface', 'text-text', 'hover:bg-surface-raised'],
  selected: ['border-info/40', 'bg-info/10', 'text-info', 'hover:bg-info/20'],
  subtle: ['bg-surface-raised', 'text-text', 'hover:bg-border'],
  quiet: ['text-text-muted', 'hover:text-info'],
  warning: ['border-warning/40', 'text-warning', 'hover:bg-warning/10'],
  danger: ['border-danger/40', 'text-danger', 'hover:bg-danger/10'],
  link: ['text-info', 'hover:underline'],
};

describe('Button — variants and sizes', () => {
  for (const [variant, classes] of Object.entries(VARIANT_CLASSES)) {
    it(`renders the ${variant} variant in all three sizes from its pinned classes`, () => {
      const { unmount } = renderWithProviders(<Button variant={variant}>Save</Button>);
      expect(button('Save')).toHaveClass(...classes, 'px-3', 'py-1', 'text-xs', 'rounded', 'disabled:opacity-50');
      unmount();
      const small = renderWithProviders(<Button variant={variant} size="sm">Save</Button>);
      expect(button('Save')).toHaveClass(...classes, 'px-2', 'py-0.5', 'text-xs', 'rounded');
      small.unmount();
      // lg is the wizard / page-header button: it brings its own text step and
      // corner, so no caller has to fight the md ones through className.
      renderWithProviders(<Button variant={variant} size="lg">Save</Button>);
      expect(button('Save')).toHaveClass(...classes, 'px-4', 'py-2', 'text-sm', 'rounded-lg');
      expect(button('Save').className).not.toMatch(/\btext-xs\b/);
    });
  }

  it('gives the link variant no background or border of its own', () => {
    renderWithProviders(<Button variant="link">Show all</Button>);
    expect(button('Show all').className).not.toMatch(/\b(bg-|border)/);
  });

  // subtle is secondary minus the outline: a filled button that recedes. The
  // absent border is load-bearing — it is what lets a quiet button sit in a
  // table row without changing its height.
  it('gives the subtle variant a fill but no border', () => {
    renderWithProviders(<Button variant="subtle">Details</Button>);
    expect(button('Details')).toHaveClass('bg-surface-raised');
    expect(button('Details').className).not.toMatch(/(?:^|\s)border(?:\s|$)/);
  });

  it('falls back to primary and md rather than rendering an unstyled button', () => {
    renderWithProviders(<Button variant="nonexistent" size="huge">Odd</Button>);
    expect(button('Odd')).toHaveClass('bg-primary', 'text-on-accent', 'px-3', 'py-1');
  });

  it('knows which size names it accepts, so a caller can keep its own default', () => {
    expect(isButtonSize('glyph')).toBe(true);
    expect(isButtonSize('icon')).toBe(true);
    expect(isButtonSize('sm')).toBe(true);
    expect(isButtonSize('filter')).toBe(true);
    expect(isButtonSize('md')).toBe(true);
    expect(isButtonSize('action')).toBe(true);
    expect(isButtonSize('toolbar')).toBe(true);
    expect(isButtonSize('pill')).toBe(true);
    expect(isButtonSize('lg')).toBe(true);
    expect(isButtonSize('huge')).toBe(false);
    expect(isButtonSize(undefined)).toBe(false);
  });

  // Reports and Ask (#1900). `toolbar` is a step TALLER than `action` — the
  // action row of a page, not a bar inside a panel — so the two must not
  // collapse into one another; `pill` is the only round size there is.
  it('sizes the toolbar step above the action step, and rounds the pill fully', () => {
    const { unmount } = renderWithProviders(<Button size="toolbar">New report</Button>);
    expect(button('New report')).toHaveClass('px-3', 'py-1.5', 'text-sm', 'rounded');
    // The class list, not a regex: `\bpy-1\b` also matches inside "py-1.5",
    // so the assertion would pass whatever the size actually carries.
    expect([...button('New report').classList]).not.toContain('py-1');
    unmount();

    renderWithProviders(<Button variant="secondary" size="pill">Groups with Finance in the name</Button>);
    const pill = button('Groups with Finance in the name');
    expect(pill).toHaveClass('px-2.5', 'py-0.5', 'text-xs', 'rounded-full');
    // A full round, not the 4px corner every other size carries.
    expect(pill.className).not.toMatch(/(?:^|\s)rounded(?:\s|$)/);
  });

  // The two bars every list page draws above its table (#1899). Both sizes
  // exist because their bar sets the row height: `filter` matches the search
  // input beside it, `action` the 14px text of the selection bar and the pager.
  it('sizes the filter-bar and action-bar steps to the bar they sit in', () => {
    const { unmount } = renderWithProviders(<Button variant="secondary" size="filter">Clear all</Button>);
    expect(button('Clear all')).toHaveClass('px-2', 'py-1', 'text-xs', 'rounded');
    unmount();

    renderWithProviders(<Button size="action">Assign Tag</Button>);
    expect(button('Assign Tag')).toHaveClass('px-3', 'py-1', 'text-sm', 'rounded');
    // One text step per size, never two competing ones.
    expect(button('Assign Tag').className).not.toMatch(/\btext-xs\b/);
  });

  // `warning` and `danger` were already "an outline in the status token, filled
  // only on hover"; `info` completes the set in the interactive colour, and
  // `dashedInfo` is the opener of something that is not there yet.
  it('outlines the info variants in the interactive token, dashed only for the opener', () => {
    const { unmount } = renderWithProviders(<Button variant="info" size="sm">Manage tags</Button>);
    expect(button('Manage tags')).toHaveClass('border', 'border-info/40', 'text-info', 'hover:bg-info/10');
    expect(button('Manage tags').className).not.toMatch(/border-dashed/);
    unmount();

    renderWithProviders(<Button variant="dashedInfo" size="sm">+ New Tag</Button>);
    expect(button('+ New Tag')).toHaveClass('border-dashed', 'border-info/40', 'text-info');
  });

  // A toggle must say it is a toggle: one option of a quick filter is pressed
  // or not, and a plain action button carries no aria-pressed at all.
  it('announces a toggle through ariaPressed, and nothing when it is not one', () => {
    const { unmount } = renderWithProviders(<Button ariaPressed={false}>Unused</Button>);
    expect(button('Unused')).toHaveAttribute('aria-pressed', 'false');
    unmount();

    const on = renderWithProviders(<Button ariaPressed>All</Button>);
    expect(button('All')).toHaveAttribute('aria-pressed', 'true');
    on.unmount();

    renderWithProviders(<Button>Save</Button>);
    expect(button('Save')).not.toHaveAttribute('aria-pressed');
  });

  // The two square buttons (#1897): a fixed box with the mark centred in it and
  // no padding of its own. Padding is what would make them not-square, so its
  // absence is the point — as is the centring, which travels with the size so a
  // caller never re-types it as a layout className.
  const SQUARES = {
    icon: ['h-6', 'w-6', 'text-xs'],
    glyph: ['h-4', 'w-4', 'text-3xs', 'leading-none'],
  };
  for (const [size, classes] of Object.entries(SQUARES)) {
    it(`sizes the ${size} button as a square with the mark centred and no padding`, () => {
      renderWithProviders(<Button size={size} ariaLabel="Fold all columns">▤</Button>);
      const el = button('Fold all columns');
      expect(el).toHaveClass(...classes, 'inline-flex', 'items-center', 'justify-center', 'shrink-0', 'rounded');
      expect(el.className).not.toMatch(/\bp[xy]?-/);
    });
  }

  // The grid chevron sits inside a 24px data cell: a fill or a border on it
  // would redraw the cell, so `quiet` must stay text-only.
  it('gives the quiet variant no fill and no border', () => {
    renderWithProviders(<Button variant="quiet" size="glyph" ariaLabel="Expand">▸</Button>);
    expect(button('Expand')).toHaveClass('text-text-muted', 'hover:text-info');
    expect(button('Expand').className).not.toMatch(/\b(bg-|border-)/);
  });

  // The pressed state of a toggle. It must read as "on" against the idle
  // secondary beside it, which is the tint — not just a different text colour.
  it('tints the selected variant where secondary is plain', () => {
    const { unmount } = renderWithProviders(<Button variant="selected" size="icon" ariaLabel="Unfold">▤</Button>);
    expect(button('Unfold')).toHaveClass('bg-info/10', 'text-info');
    unmount();
    renderWithProviders(<Button variant="secondary" size="icon" ariaLabel="Unfold">▤</Button>);
    expect(button('Unfold').className).not.toContain('bg-info/10');
  });

  // The crawler wizards export their Next / Back class strings for the one
  // consumer that still styles a <button> by hand (#1896). Those strings are
  // buttonClass() calls, so this is what keeps them from drifting into a
  // second recipe.
  it('hands out the same recipe as a string for a caller that cannot render it', () => {
    renderWithProviders(<Button variant="secondary" size="lg" className="w-full">Back</Button>);
    expect(button('Back').className).toBe(buttonClass('secondary', 'lg', 'w-full'));
    expect(buttonClass()).toBe(buttonClass('primary', 'md'));
    expect(buttonClass('nonexistent', 'huge')).toBe(buttonClass('primary', 'md'));
  });

  it('uses no raw Tailwind palette class in any variant', () => {
    for (const variant of Object.keys(VARIANT_CLASSES)) {
      const { unmount } = renderWithProviders(<Button variant={variant}>X</Button>);
      expect(button('X').className, variant).not.toMatch(/-(?:gray|red|blue|green|amber|lime)-\d{2,3}\b/);
      unmount();
    }
  });
});

describe('Button — behaviour', () => {
  it('is type="button" unless asked to submit, and layout classes come through', () => {
    const { unmount } = renderWithProviders(<Button className="w-full">Done</Button>);
    expect(button('Done')).toHaveAttribute('type', 'button');
    expect(button('Done')).toHaveClass('w-full');
    unmount();
    renderWithProviders(<Button type="submit">Send</Button>);
    expect(button('Send')).toHaveAttribute('type', 'submit');
  });

  it('takes its accessible name from ariaLabel, and shows title on hover', () => {
    renderWithProviders(<Button ariaLabel="Delete Finance" title="Remove it">Delete</Button>);
    expect(button('Delete Finance')).toHaveAttribute('title', 'Remove it');
  });

  it('calls onClick when pressed, and nothing at all while disabled', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { unmount } = renderWithProviders(<Button onClick={onClick}>Run</Button>);
    await user.click(button('Run'));
    expect(onClick).toHaveBeenCalledTimes(1);
    unmount();

    renderWithProviders(<Button onClick={onClick} disabled>Run</Button>);
    expect(button('Run')).toBeDisabled();
    await user.click(button('Run'));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
