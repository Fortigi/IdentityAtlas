// @vitest-environment jsdom
// The status pill: five states, and nothing at all when there is nothing to say.
import { describe, it, expect } from 'vitest';
import { renderWithProviders, screen } from '@ui/test-utils/renderWithProviders';
import Badge from '@ui/components/ui/Badge';

const VARIANTS = {
  neutral: ['bg-surface-raised', 'text-text-muted'],
  info: ['bg-info/10', 'text-info'],
  success: ['bg-success/10', 'text-success'],
  warning: ['bg-warning/10', 'text-warning'],
  danger: ['bg-danger/10', 'text-danger'],
};

describe('Badge', () => {
  for (const [variant, classes] of Object.entries(VARIANTS)) {
    it(`renders the ${variant} variant on its status token`, () => {
      renderWithProviders(<Badge variant={variant}>Active</Badge>);
      expect(screen.getByText('Active')).toHaveClass(...classes, 'text-2xs', 'rounded');
    });
  }

  it('falls back to neutral for an unknown variant', () => {
    renderWithProviders(<Badge variant="chartreuse">Hm</Badge>);
    expect(screen.getByText('Hm')).toHaveClass('bg-surface-raised', 'text-text-muted');
  });

  it('renders nothing when there is no label — no empty pills', () => {
    const { container, unmount } = renderWithProviders(<Badge>{''}</Badge>);
    expect(container).toBeEmptyDOMElement();
    unmount();
    for (const empty of [null, undefined, false]) {
      const run = renderWithProviders(<Badge variant="danger">{empty}</Badge>);
      expect(run.container, String(empty)).toBeEmptyDOMElement();
      run.unmount();
    }
  });

  it('still renders a zero — a count of none is a value, not an empty label', () => {
    renderWithProviders(<Badge variant="warning" title="Nothing found">{0}</Badge>);
    expect(screen.getByText('0')).toHaveAttribute('title', 'Nothing found');
  });

  it('takes layout classes but paints no raw palette colour', () => {
    renderWithProviders(<Badge variant="success" className="ml-2">Synced</Badge>);
    const pill = screen.getByText('Synced');
    expect(pill).toHaveClass('ml-2');
    expect(pill.className).not.toMatch(/-(?:gray|red|blue|green|amber|lime)-\d{2,3}\b/);
  });
});
