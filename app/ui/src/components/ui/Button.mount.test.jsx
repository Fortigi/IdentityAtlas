// @vitest-environment jsdom
// The one button: four variants, two sizes, all painted from the design
// tokens — a raw palette class here is the sprawl coming back.
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, screen, userEvent } from '@ui/test-utils/renderWithProviders';
import Button from '@ui/components/ui/Button';
import { isButtonSize } from '@ui/components/ui/buttonSizes';

const button = (name) => screen.getByRole('button', { name });

// Every variant's pinned class set — the recipe each one replaces, in tokens.
const VARIANT_CLASSES = {
  primary: ['bg-primary', 'text-white', 'hover:bg-primary-hover'],
  secondary: ['border-border', 'bg-surface', 'text-text', 'hover:bg-surface-raised'],
  danger: ['border-danger/40', 'text-danger', 'hover:bg-danger/10'],
  link: ['text-info', 'hover:underline'],
};

describe('Button — variants and sizes', () => {
  for (const [variant, classes] of Object.entries(VARIANT_CLASSES)) {
    it(`renders the ${variant} variant in both sizes from its pinned classes`, () => {
      const { unmount } = renderWithProviders(<Button variant={variant}>Save</Button>);
      expect(button('Save')).toHaveClass(...classes, 'px-3', 'py-1', 'text-xs', 'rounded', 'disabled:opacity-50');
      unmount();
      renderWithProviders(<Button variant={variant} size="sm">Save</Button>);
      expect(button('Save')).toHaveClass(...classes, 'px-2', 'py-0.5');
    });
  }

  it('gives the link variant no background or border of its own', () => {
    renderWithProviders(<Button variant="link">Show all</Button>);
    expect(button('Show all').className).not.toMatch(/\b(bg-|border)/);
  });

  it('falls back to primary and md rather than rendering an unstyled button', () => {
    renderWithProviders(<Button variant="ghost" size="huge">Odd</Button>);
    expect(button('Odd')).toHaveClass('bg-primary', 'text-white', 'px-3', 'py-1');
  });

  it('knows which size names it accepts, so a caller can keep its own default', () => {
    expect(isButtonSize('sm')).toBe(true);
    expect(isButtonSize('md')).toBe(true);
    expect(isButtonSize('huge')).toBe(false);
    expect(isButtonSize(undefined)).toBe(false);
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
