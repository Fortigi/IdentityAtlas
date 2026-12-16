// @vitest-environment jsdom
// The container card: the surface recipe from the tokens, and a heading only
// when it was given one.
import { describe, it, expect } from 'vitest';
import { renderWithProviders, screen } from '@ui/test-utils/renderWithProviders';
import Card from '@ui/components/ui/Card';

describe('Card', () => {
  it('renders its children on the surface recipe', () => {
    renderWithProviders(<Card><p>Inside the card</p></Card>);
    const card = screen.getByText('Inside the card').parentElement;
    expect(card).toHaveClass('bg-surface', 'border-border', 'rounded-lg');
  });

  it('renders a heading when given a title', () => {
    renderWithProviders(<Card title="Recent changes"><p>Inside</p></Card>);
    expect(screen.getByRole('heading', { name: 'Recent changes' })).toHaveClass('text-text');
  });

  it('renders no heading element at all without a title', () => {
    renderWithProviders(<Card><p>Inside</p></Card>);
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('takes layout classes from the caller, keeping its own look', () => {
    renderWithProviders(<Card className="col-span-2"><p>Inside</p></Card>);
    expect(screen.getByText('Inside').parentElement).toHaveClass('col-span-2', 'bg-surface');
  });
});
