// @vitest-environment jsdom
// The one button: four variants, two sizes, all painted from the design
// tokens. The class assertions are the contract — a screen that needs a
// different colour changes the variant, not a className.
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, screen, userEvent } from '@ui/test-utils/renderWithProviders';
import Button from '@ui/components/ui/Button';

// variant → the classes that variant and nothing else may render.
const LOOK = {
  primary: ['bg-primary', 'text-white', 'hover:bg-primary-hover'],
  secondary: ['border-border', 'bg-surface', 'text-text', 'hover:bg-surface-raised'],
  danger: ['border-danger/30', 'text-danger', 'hover:bg-danger/10', 'font-medium'],
  link: ['text-primary', 'hover:underline'],
};

describe('Button — variants', () => {
  it.each(Object.entries(LOOK))('renders the %s variant from the tokens', (variant, classes) => {
    renderWithProviders(<Button variant={variant}>Go</Button>);
    const button = screen.getByRole('button', { name: 'Go' });
    expect(button).toHaveClass(...classes);
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveClass('text-xs', 'disabled:opacity-50');
  });

  it('gives the link variant no background, border or padding — it is text that acts', () => {
    renderWithProviders(<Button variant="link">Show all</Button>);
    const button = screen.getByRole('button', { name: 'Show all' });
    for (const cls of ['bg-primary', 'border', 'border-border', 'px-3', 'py-1', 'px-2', 'py-0.5', 'rounded']) {
      expect(button).not.toHaveClass(cls);
    }
  });

  it('falls back to primary for an unknown variant rather than rendering an unstyled button', () => {
    renderWithProviders(<Button variant="fuchsia">Go</Button>);
    expect(screen.getByRole('button', { name: 'Go' })).toHaveClass(...LOOK.primary);
  });
});

describe('Button — sizes', () => {
  it('is the toolbar size by default and the row size on request', () => {
    const { unmount } = renderWithProviders(<Button>Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' })).toHaveClass('px-3', 'py-1');
    unmount();
    renderWithProviders(<Button size="sm">Delete</Button>);
    expect(screen.getByRole('button', { name: 'Delete' })).toHaveClass('px-2', 'py-0.5');
  });

  it('falls back to the toolbar size for an unknown size', () => {
    renderWithProviders(<Button size="enormous">Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' })).toHaveClass('px-3', 'py-1');
  });
});

describe('Button — behaviour', () => {
  it('calls onClick when pressed, and not while disabled', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { unmount } = renderWithProviders(<Button onClick={onClick}>Save</Button>);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    unmount();

    renderWithProviders(<Button onClick={onClick} disabled>Save</Button>);
    const disabled = screen.getByRole('button', { name: 'Save' });
    expect(disabled).toBeDisabled();
    await user.click(disabled);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('is named by ariaLabel when the text alone would not say what it acts on', () => {
    renderWithProviders(<Button variant="danger" size="sm" ariaLabel="Delete Finance" title="Remove it">Delete</Button>);
    const button = screen.getByRole('button', { name: 'Delete Finance' });
    expect(button).toHaveAttribute('title', 'Remove it');
    expect(button).toHaveTextContent('Delete');
  });

  it('submits a form only when asked to', () => {
    renderWithProviders(<Button type="submit">Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('type', 'submit');
  });

  it('takes layout classes from the caller, keeping its own look', () => {
    renderWithProviders(<Button className="w-full mt-2">Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' })).toHaveClass('w-full', 'mt-2', 'bg-primary');
  });
});
