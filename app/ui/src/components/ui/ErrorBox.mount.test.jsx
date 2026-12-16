// @vitest-environment jsdom
// The inline error strip: the danger token when there is a message, nothing
// at all when there is not.
import { describe, it, expect } from 'vitest';
import { renderWithProviders, screen } from '@ui/test-utils/renderWithProviders';
import ErrorBox from '@ui/components/ui/ErrorBox';

describe('ErrorBox', () => {
  it('shows the message in the danger token', () => {
    renderWithProviders(<ErrorBox message="That name is already taken." />);
    const box = screen.getByText('That name is already taken.');
    expect(box).toHaveClass('text-danger', 'bg-danger/10', 'border-danger/30');
  });

  it('renders nothing when there is no error', () => {
    const { container, unmount } = renderWithProviders(<ErrorBox message="" />);
    expect(container).toBeEmptyDOMElement();
    unmount();
    const none = renderWithProviders(<ErrorBox />);
    expect(none.container).toBeEmptyDOMElement();
  });
});
