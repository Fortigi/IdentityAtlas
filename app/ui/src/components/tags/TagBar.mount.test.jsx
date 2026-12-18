// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderWithProviders, screen, fireEvent, within } from '@ui/test-utils/renderWithProviders';
import TagBar from '@ui/components/tags/TagBar';

beforeEach(() => sessionStorage.clear());

const MINE = { id: 'm1', name: 'My tag', color: '#3b82f6', assignmentCount: 4, mine: true };
const OTHER_A = { id: 'o1', name: 'Adobe', color: '#ef4444', assignmentCount: 14, mine: false };
const OTHER_B = { id: 'o2', name: 'ArcGIS', color: '#10b981', assignmentCount: 82, mine: false };

function renderBar(props = {}) {
  const handlers = { onToggle: vi.fn(), onDelete: vi.fn(), onNewTag: vi.fn(), onManage: vi.fn() };
  renderWithProviders(<TagBar tags={[MINE, OTHER_A, OTHER_B]} activeTagName="" label="resources" {...handlers} {...props} />);
  return handlers;
}

describe('TagBar', () => {
  it('shows my tags and keeps tags by others behind a counted toggle', () => {
    renderBar();
    expect(screen.getByText('My tags:')).toBeInTheDocument();
    expect(screen.getByText('My tag')).toBeInTheDocument();
    expect(screen.queryByText('Adobe')).toBeNull();
    expect(screen.queryByText('ArcGIS')).toBeNull();
    expect(screen.getByRole('button', { name: 'Tags by others (2)' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('expands and collapses the tags by others, and remembers it for the session', () => {
    renderBar();
    fireEvent.click(screen.getByRole('button', { name: 'Tags by others (2)' }));
    const group = screen.getByRole('group', { name: 'Tags by others' });
    expect(within(group).getByText('Adobe')).toBeInTheDocument();
    expect(within(group).getByText('ArcGIS')).toBeInTheDocument();
    expect(sessionStorage.getItem('iatlas.tags.showOthers')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Hide tags by others' }));
    expect(screen.queryByText('Adobe')).toBeNull();
  });

  it('always shows the tag the list is filtered on, even one by someone else while collapsed', () => {
    renderBar({ activeTagName: 'ArcGIS' });
    expect(screen.getByText('ArcGIS')).toBeInTheDocument();
    expect(screen.queryByText('Adobe')).toBeNull();
  });

  it('does not show the active tag twice once the others are expanded', () => {
    renderBar({ activeTagName: 'ArcGIS' });
    fireEvent.click(screen.getByRole('button', { name: 'Tags by others (2)' }));
    expect(screen.getAllByText('ArcGIS')).toHaveLength(1);
  });

  it('clicking a tag toggles the filter on it', () => {
    const h = renderBar();
    fireEvent.click(screen.getByText('My tag'));
    expect(h.onToggle).toHaveBeenCalledWith(MINE);
  });

  it('offers delete on my own tags only, without toggling the filter', () => {
    const h = renderBar();
    fireEvent.click(screen.getByRole('button', { name: 'Tags by others (2)' }));
    expect(screen.queryByRole('button', { name: 'Delete tag Adobe' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Delete tag My tag' }));
    expect(h.onDelete).toHaveBeenCalledWith('m1');
    expect(h.onToggle).not.toHaveBeenCalled();
  });

  it('opens the new-tag form and the overview', () => {
    const h = renderBar();
    fireEvent.click(screen.getByRole('button', { name: '+ New Tag' }));
    fireEvent.click(screen.getByRole('button', { name: 'Manage tags' }));
    expect(h.onNewTag).toHaveBeenCalledTimes(1);
    expect(h.onManage).toHaveBeenCalledTimes(1);
  });

  it('with only my own tags it is the plain "Tags:" row, with no toggle', () => {
    renderBar({ tags: [MINE] });
    expect(screen.getByText('Tags:')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Tags by others/ })).toBeNull();
  });

  it('with no tags at all there is nothing to manage', () => {
    renderBar({ tags: [] });
    expect(screen.getByRole('button', { name: '+ New Tag' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Manage tags' })).toBeNull();
  });
});
