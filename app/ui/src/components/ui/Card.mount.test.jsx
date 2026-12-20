// @vitest-environment jsdom
// The container card: surface, border, rounded corner — and a heading only when
// the caller gives it one.
import { describe, it, expect } from 'vitest';
import { renderWithProviders, screen } from '@ui/test-utils/renderWithProviders';
import Card from '@ui/components/ui/Card';

describe('Card', () => {
  it('draws the surface and border from the tokens and renders its children', () => {
    renderWithProviders(<Card><p>Inside the card</p></Card>);
    const card = screen.getByText('Inside the card').parentElement;
    expect(card).toHaveClass('bg-surface', 'border', 'border-border', 'rounded-lg');
    expect(card.className).not.toMatch(/-(?:gray|red|blue|green|amber|lime)-\d{2,3}\b/);
  });

  it('adds no heading element when it has no title', () => {
    renderWithProviders(<Card><p>Just content</p></Card>);
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('renders the title as a heading above the content when given one', () => {
    renderWithProviders(<Card title="Access summary" className="mt-4"><p>Rows</p></Card>);
    const heading = screen.getByRole('heading', { name: 'Access summary' });
    expect(heading).toHaveClass('text-text');
    expect(heading.parentElement).toHaveClass('mt-4');
    expect(screen.getByText('Rows')).toBeInTheDocument();
  });
});
