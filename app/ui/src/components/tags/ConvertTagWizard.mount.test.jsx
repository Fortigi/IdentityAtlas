// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, makeAuthFetch, jsonResponse, screen, fireEvent, waitFor, within } from '@ui/test-utils/renderWithProviders';
import ConvertTagWizard from '@ui/components/tags/ConvertTagWizard';

const TAG = { id: 't1', name: 'Finance' };
const INFO = {
  id: 't1', name: 'Finance', targetType: 'Resource', memberCount: 12, hasChildren: false,
  options: [
    { to: 'OrganizationalUnit', allowed: true, memberKinds: ['Identity', 'Principal', 'Resource'] },
    { to: 'LogicalApplication', allowed: true, memberKinds: ['Resource'] },
  ],
  usedIn: [{ kind: 'matrix', id: 'm1', name: 'Finance matrix' }],
};
const PARENTS = { data: [
  { id: 'p1', displayName: 'IT department', contextType: 'Department', totalMemberCount: 40 },
  { id: 't1', displayName: 'Finance', contextType: 'Tag', totalMemberCount: 12 }, // itself: never offered
] };

function renderWizard({ info = INFO, convert = () => ({ id: 't1', displayName: 'Finance', contextCategory: 'LogicalApplication' }), parents = PARENTS } = {}) {
  const calls = [];
  const af = makeAuthFetch((url, opts) => {
    const s = String(url);
    calls.push({ url: s, method: opts?.method || 'GET', body: opts?.body ? JSON.parse(opts.body) : undefined });
    if (s.endsWith('/conversion')) return info;
    if (s.endsWith('/convert')) return convert();
    if (s.startsWith('/api/contexts?')) return parents;
    return undefined;
  });
  const handlers = { onClose: vi.fn(), onConverted: vi.fn() };
  renderWithProviders(<ConvertTagWizard tag={TAG} {...handlers} />, { auth: { authFetch: af } });
  return { calls, ...handlers };
}
const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }));

describe('ConvertTagWizard', () => {
  it('walks what → where → confirm and converts to a top-level application', async () => {
    const { calls, onConverted } = renderWizard();
    const app = await screen.findByRole('radio', { name: /^Application/ });
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    fireEvent.click(app);
    expect(app).toHaveAttribute('aria-checked', 'true');
    next();

    expect(screen.getByRole('radio', { name: /On its own, at the top level/ })).toBeChecked();
    expect(screen.getByText(/Contexts → Applications as a tree of its own/)).toBeInTheDocument();
    expect(calls.some(c => c.url.startsWith('/api/contexts?'))).toBe(false); // not asked for until needed
    next();

    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Finance');
    expect(screen.getByText('"Finance" becomes an application, at the top level.')).toBeInTheDocument();
    expect(screen.getByText('Its 12 resources stay in it.')).toBeInTheDocument();
    expect(screen.getByText(/It is used in 1 saved matrix \(Finance matrix\)\. They keep working/)).toBeInTheDocument();
    expect(screen.getByText(/an application cannot be turned back into a tag/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Convert' }));
    await waitFor(() => expect(onConverted).toHaveBeenCalledWith({ id: 't1', displayName: 'Finance', contextCategory: 'LogicalApplication' }));
    const post = calls.find(c => c.method === 'POST');
    expect(post.url).toBe('/api/tags/t1/convert');
    expect(post.body).toEqual({ to: 'LogicalApplication' });
  });

  it('hangs a unit under an existing one found by the list, with a new name', async () => {
    const { calls, onConverted } = renderWizard({ convert: () => ({ id: 't1', displayName: 'Finance team', contextCategory: 'OrganizationalUnit' }) });
    fireEvent.click(await screen.findByRole('radio', { name: /^Organisation unit/ }));
    next();
    fireEvent.click(screen.getByRole('radio', { name: /Under an existing organisation unit/ }));
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled(); // no parent yet

    const list = await screen.findByRole('list', { name: 'Possible parents' });
    const parent = await within(list).findByRole('button', { name: /IT department/ });
    expect(within(list).queryByRole('button', { name: /^Finance/ })).toBeNull();
    const asked = calls.find(c => c.url.startsWith('/api/contexts?')).url;
    expect(asked).toContain('contextCategory=OrganizationalUnit');
    expect(asked).toContain('targetType=Resource');
    fireEvent.click(parent);
    expect(parent).toHaveAttribute('aria-pressed', 'true');
    next();

    expect(screen.getByText('"Finance" becomes an organisation unit, under "IT department".')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Finance team' } });
    fireEvent.click(screen.getByRole('button', { name: 'Convert' }));
    await waitFor(() => expect(onConverted).toHaveBeenCalled());
    expect(calls.find(c => c.method === 'POST').body).toEqual({ to: 'OrganizationalUnit', parentContextId: 'p1', name: 'Finance team' });
  });

  it('searches inside trees for the parent', async () => {
    const { calls } = renderWizard();
    fireEvent.click(await screen.findByRole('radio', { name: /^Organisation unit/ }));
    next();
    fireEvent.click(screen.getByRole('radio', { name: /Under an existing/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Search for the parent' }), { target: { value: 'IT' } });
    await waitFor(() => expect(calls.some(c => c.url.includes('search=IT'))).toBe(true));
  });

  it('says so when there is nothing to hang it under', async () => {
    renderWizard({ parents: { data: [] } });
    fireEvent.click(await screen.findByRole('radio', { name: /^Application/ }));
    next();
    fireEvent.click(screen.getByRole('radio', { name: /Under an existing application/ }));
    expect(await screen.findByText('There is no application for resources yet.')).toBeInTheDocument();
  });

  it('greys out a target the tag\'s members do not fit, with the reason', async () => {
    renderWizard({ info: { ...INFO, targetType: 'Principal', options: [INFO.options[0], { ...INFO.options[1], allowed: false }] } });
    const app = await screen.findByRole('radio', { name: /^Application/ });
    expect(app).toBeDisabled();
    expect(within(app).getByText('Only for a tag on resources; this tag is on accounts.')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Organisation unit/ })).toBeEnabled();
  });

  it('choosing another target forgets the parent chosen for the first', async () => {
    renderWizard();
    fireEvent.click(await screen.findByRole('radio', { name: /^Organisation unit/ }));
    next();
    fireEvent.click(screen.getByRole('radio', { name: /Under an existing/ }));
    fireEvent.click(await screen.findByRole('button', { name: /IT department/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(screen.getByRole('radio', { name: /^Application/ }));
    next();
    expect(screen.getByRole('radio', { name: /On its own, at the top level/ })).toBeChecked();
  });

  it('shows the API\'s refusal and stays open', async () => {
    const { onConverted } = renderWizard({ convert: () => jsonResponse({ error: 'This tag was changed by someone else; reload and try again' }, { ok: false, status: 409 }) });
    fireEvent.click(await screen.findByRole('radio', { name: /^Application/ }));
    next(); next();
    fireEvent.click(screen.getByRole('button', { name: 'Convert' }));
    expect(await screen.findByText('This tag was changed by someone else; reload and try again')).toBeInTheDocument();
    expect(onConverted).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Convert' })).toBeEnabled();
  });

  it('cannot convert without a name, and Cancel on the first step closes', async () => {
    const { onClose } = renderWizard();
    fireEvent.click(await screen.findByRole('radio', { name: /^Application/ }));
    next(); next();
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: '  ' } });
    expect(screen.getByRole('button', { name: 'Convert' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('says so when the tag cannot be loaded', async () => {
    renderWizard({ info: jsonResponse({ error: 'Tag not found' }, { ok: false, status: 404 }) });
    expect(await screen.findByText(/^Couldn't load this tag:/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  });
});
