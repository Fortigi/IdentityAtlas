// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { createElement as h } from 'react';
import SplitPane from './SplitPane';
import { PANE_RESIZE_STEP } from '@ui/hooks/useResizablePaneWidth';
import { renderWithProviders, screen, userEvent, fireEvent } from '@ui/test-utils/renderWithProviders';

const fakePane = (over = {}) => ({
  width: 500, mode: 'normal', startDrag: vi.fn(), resizeBy: vi.fn(), reset: vi.fn(), setMode: vi.fn(), ...over,
});

function mount(pane) {
  renderWithProviders(h(SplitPane, { pane, label: 'tree', side: h('div', null, 'THE TREE') }, h('div', null, 'THE DETAIL')));
  return userEvent.setup();
}

describe('SplitPane', () => {
  it('side by side: the pane at its width, then the divider, then the detail', () => {
    mount(fakePane());
    expect(screen.getByTestId('split-pane-side')).toHaveStyle({ width: '500px' });
    expect(screen.getByText('THE TREE')).toBeInTheDocument();
    expect(screen.getByText('THE DETAIL')).toBeInTheDocument();
    expect(screen.getByRole('separator', { name: 'Resize the tree' })).toHaveAttribute('aria-valuenow', '500');
  });

  it('the divider buttons fold the pane away or let it take the whole row', async () => {
    const pane = fakePane();
    const user = mount(pane);
    await user.click(screen.getByRole('button', { name: 'Collapse the tree' }));
    expect(pane.setMode).toHaveBeenLastCalledWith('collapsed');
    await user.click(screen.getByRole('button', { name: 'Expand the tree to full width' }));
    expect(pane.setMode).toHaveBeenLastCalledWith('expanded');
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

  it('collapsed: no pane, a rail with a button that brings it back, and the detail', async () => {
    const pane = fakePane({ mode: 'collapsed' });
    const user = mount(pane);
    expect(screen.queryByText('THE TREE')).not.toBeInTheDocument();
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    expect(screen.getByText('THE DETAIL')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show the tree' }));
    expect(pane.setMode).toHaveBeenCalledWith('normal');
  });

  it('expanded: the pane fills the row, no detail, and a button brings the detail back', async () => {
    const pane = fakePane({ mode: 'expanded' });
    const user = mount(pane);
    expect(screen.getByText('THE TREE')).toBeInTheDocument();
    expect(screen.queryByText('THE DETAIL')).not.toBeInTheDocument();
    expect(screen.getByTestId('split-pane-side')).not.toHaveStyle({ width: '500px' });
    await user.click(screen.getByRole('button', { name: 'Show the details beside the tree' }));
    expect(pane.setMode).toHaveBeenCalledWith('normal');
  });
});
