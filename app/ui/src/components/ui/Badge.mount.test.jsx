// @vitest-environment jsdom
// The one status pill: five meanings from the status tokens, and no pill at
// all when there is nothing to say.
import { describe, it, expect } from 'vitest';
import { renderWithProviders, screen } from '@ui/test-utils/renderWithProviders';
import Badge from '@ui/components/ui/Badge';

const LOOK = {
  neutral: ['bg-surface-raised', 'text-text-muted'],
  info: ['bg-info/10', 'text-info'],
  success: ['bg-success/10', 'text-success'],
  warning: ['bg-warning/10', 'text-warning'],
  danger: ['bg-danger/10', 'text-danger'],
};

describe('Badge', () => {
  it.each(Object.entries(LOOK))('renders the %s variant from the tokens', (variant, classes) => {
    renderWithProviders(<Badge variant={variant}>Active</Badge>);
    const badge = screen.getByText('Active');
    expect(badge).toHaveClass(...classes, 'rounded-full', 'text-xs');
  });

  it('is neutral by default and for an unknown variant', () => {
    const { unmount } = renderWithProviders(<Badge>Unknown</Badge>);
    expect(screen.getByText('Unknown')).toHaveClass(...LOOK.neutral);
    unmount();
    renderWithProviders(<Badge variant="chartreuse">Unknown</Badge>);
    expect(screen.getByText('Unknown')).toHaveClass(...LOOK.neutral);
  });

  it('renders nothing at all for empty children — a list with no value gets no coloured smudge', () => {
    const { container, unmount } = renderWithProviders(<Badge variant="info">{''}</Badge>);
    expect(container).toBeEmptyDOMElement();
    unmount();
    const empty = renderWithProviders(<Badge variant="info">{null}</Badge>);
    expect(empty.container).toBeEmptyDOMElement();
    empty.unmount();
    const zero = renderWithProviders(<Badge variant="info">{undefined}</Badge>);
    expect(zero.container).toBeEmptyDOMElement();
  });

  it('carries a tooltip and layout classes from the caller', () => {
    renderWithProviders(<Badge variant="warning" title="Stale for 12 days" className="ml-2">Stale</Badge>);
    const badge = screen.getByText('Stale');
    expect(badge).toHaveAttribute('title', 'Stale for 12 days');
    expect(badge).toHaveClass('ml-2', 'text-warning');
  });
});
