// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { createElement as h } from 'react';
import SplitPane from './SplitPane';
import { PANE_RESIZE_STEP } from '@ui/hooks/useResizablePaneWidth';
import { renderWithProviders, screen, fireEvent } from '@ui/test-utils/renderWithProviders';

const fakePane = () => ({ width: 500, startDrag: vi.fn(), resizeBy: vi.fn(), reset: vi.fn() });

function mount(pane, side = h('div', null, 'THE TREE')) {
  renderWithProviders(h(SplitPane, { pane, label: 'tree', side }, h('div', null, 'THE DETAIL')));
}

describe('SplitPane', () => {
  it('side by side: the pane at its width, then the divider, then the detail', () => {
    mount(fakePane());
    expect(screen.getByTestId('split-pane-side')).toHaveStyle({ width: '500px' });
    expect(screen.getByText('THE TREE')).toBeInTheDocument();
    expect(screen.getByText('THE DETAIL')).toBeInTheDocument();
    expect(screen.getByRole('separator', { name: 'Resize the tree' })).toHaveAttribute('aria-valuenow', '500');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('with nothing beside it: the detail alone, no divider', () => {
    mount(fakePane(), null);
    expect(screen.getByText('THE DETAIL')).toBeInTheDocument();
    expect(screen.queryByTestId('split-pane-side')).not.toBeInTheDocument();
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('dragging starts at the pointer; double-click resets', () => {
    const pane = fakePane();
    mount(pane);
    const sep = screen.getByRole('separator');
    fireEvent.pointerDown(sep, { clientX: 321 });
    expect(pane.startDrag).toHaveBeenCalledWith(321);
    fireEvent.doubleClick(sep);
    expect(pane.reset).toHaveBeenCalled();
  });

  it('arrow keys resize by a step, Home resets, other keys do nothing', () => {
    const pane = fakePane();
    mount(pane);
    const sep = screen.getByRole('separator');
    fireEvent.keyDown(sep, { key: 'ArrowRight' });
    fireEvent.keyDown(sep, { key: 'ArrowLeft' });
    expect(pane.resizeBy.mock.calls).toEqual([[PANE_RESIZE_STEP], [-PANE_RESIZE_STEP]]);
    fireEvent.keyDown(sep, { key: 'Home' });
    expect(pane.reset).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(sep, { key: 'Enter' });
    expect(pane.resizeBy).toHaveBeenCalledTimes(2);
    expect(pane.reset).toHaveBeenCalledTimes(1);
  });
});
