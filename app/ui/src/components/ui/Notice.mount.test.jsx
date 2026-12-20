// @vitest-environment jsdom
// The inline note: one short message in the tint of the status it is stating,
// and nothing at all when there is nothing to say.
import { describe, it, expect } from 'vitest';
import { renderWithProviders, screen } from '@ui/test-utils/renderWithProviders';
import Notice from '@ui/components/ui/Notice';

const VARIANTS = {
  info: ['text-info', 'bg-info/10', 'border-info/30'],
  success: ['text-success', 'bg-success/10', 'border-success/30'],
  warning: ['text-warning', 'bg-warning/10', 'border-warning/30'],
  danger: ['text-danger', 'bg-danger/10', 'border-danger/30'],
};

describe('Notice', () => {
  for (const [variant, classes] of Object.entries(VARIANTS)) {
    it(`renders the ${variant} variant on its status token`, () => {
      renderWithProviders(<Notice variant={variant}>Shared with 4 people</Notice>);
      expect(screen.getByText('Shared with 4 people')).toHaveClass('border', ...classes, 'text-xs', 'rounded');
    });
  }

  it('falls back to info and sm for an unknown variant and size', () => {
    renderWithProviders(<Notice variant="chartreuse" size="huge">Hm</Notice>);
    expect(screen.getByText('Hm')).toHaveClass('text-info', 'bg-info/10', 'text-xs', 'px-2');
  });

  it('renders the md size above a page', () => {
    renderWithProviders(<Notice size="md">Too large to load</Notice>);
    expect(screen.getByText('Too large to load')).toHaveClass('text-sm', 'px-3', 'py-2', 'rounded-lg');
  });

  it('is announced when given a role', () => {
    renderWithProviders(<Notice variant="danger" role="alert">Could not load shared matrices</Notice>);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load shared matrices');
  });

  it('renders nothing when there is nothing to say', () => {
    for (const empty of [null, undefined, false, '']) {
      const run = renderWithProviders(<Notice variant="warning">{empty}</Notice>);
      expect(run.container, String(empty)).toBeEmptyDOMElement();
      run.unmount();
    }
  });

  it('still renders a zero — a count of none is a message', () => {
    renderWithProviders(<Notice>{0}</Notice>);
    expect(screen.getByText('0')).toBeInTheDocument();
  });
});
