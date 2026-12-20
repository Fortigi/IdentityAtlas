// @vitest-environment jsdom
// The inline failure message: shown in the danger token, absent when there is
// no error — so a caller can hand it its error state unguarded.
import { describe, it, expect } from 'vitest';
import { renderWithProviders, screen } from '@ui/test-utils/renderWithProviders';
import ErrorBox from '@ui/components/ui/ErrorBox';

describe('ErrorBox', () => {
  it('shows the message on the danger token', () => {
    renderWithProviders(<ErrorBox message="That name is already taken." />);
    const box = screen.getByText('That name is already taken.');
    expect(box).toHaveClass('text-danger', 'bg-danger/10', 'border-danger/30');
    expect(box.className).not.toMatch(/-(?:gray|red|blue|green|amber|lime)-\d{2,3}\b/);
  });

  it('renders nothing when there is no error', () => {
    for (const none of ['', null, undefined]) {
      const run = renderWithProviders(<ErrorBox message={none} />);
      expect(run.container, String(none)).toBeEmptyDOMElement();
      run.unmount();
    }
  });
});
