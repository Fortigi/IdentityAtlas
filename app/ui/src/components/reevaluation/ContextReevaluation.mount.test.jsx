// @vitest-environment jsdom
// The "Access to re-evaluate" section: per person who left, what they still hold
// that belongs to the unit, with the evidence.
import { describe, it, expect, vi } from 'vitest';
import ContextReevaluation from './ContextReevaluation';
import { renderWithProviders, screen, within, userEvent, makeAuthFetch, jsonResponse } from '@ui/test-utils/renderWithProviders';

const BASE = '/api/contexts/ctx%2F1/reevaluation?limit=200';
const flag = (identityId, displayName, resourceId, over = {}) => ({
  identityId, displayName, left: '2026-11-02', daysSince: 44, next: { department: 'Security', contextId: 'c-sec', managerIdentityId: null, managerName: null },
  resource: { id: resourceId, displayName: `SG-${resourceId}`, resourceType: 'Group', system: 'Entra ID' },
  link: { strength: 0.93, level: 'strong', holders: 66, members: 68, share: 0.971, otherShare: 0 },
  accounts: [{ principalId: `acc-${identityId}`, assignmentType: 'Direct' }],
  explanation: `SG-${resourceId} is strongly linked to IT … ${displayName} left IT 44 days ago.`, ...over,
});
const ANSWER = {
  context: { id: 'ctx/1', displayName: 'IT' }, tree: { id: 'root', displayName: 'Departments' },
  grace: 30, level: 'strong', since: '2026-11-16', former: { total: 3, inGrace: 1, considered: 2 },
  linked: 4, resources: 2, resourcesTruncated: false, explained: 5, total: 3, truncated: false,
  flags: [
    flag('id-carla', 'Carla', 'dep'),
    flag('id-gus', 'Gus Gone', 'dep', { left: '2024-09-11', daysSince: 826, next: null, accounts: [{ principalId: 'a1', assignmentType: 'Direct' }, { principalId: 'a2', assignmentType: 'Indirect' }] }),
    flag('id-carla', 'Carla', 'tool', { link: { strength: 0.6, level: 'strong', holders: 50, members: 68, share: 0.735, otherShare: 0.1 }, accounts: [{ principalId: 'acc', assignmentType: 'Indirect' }] }),
  ],
};
const MODERATE = { ...ANSWER, level: 'moderate', total: 4, flags: [...ANSWER.flags, flag('id-gus', 'Gus Gone', 'app', { link: { strength: 0.3, level: 'moderate', holders: 20, members: 68, share: 0.29, otherShare: 0.02 } })] };

function mount({ answers = { [BASE]: ANSWER, [`${BASE}&level=moderate`]: MODERATE }, onOpenDetail = vi.fn() } = {}) {
  const authFetch = makeAuthFetch((url) => answers[url]);
  renderWithProviders(<ContextReevaluation contextId="ctx/1" authFetch={authFetch} onOpenDetail={onOpenDetail} />);
  return { onOpenDetail, authFetch, user: userEvent.setup() };
}
const person = (name) => screen.getByRole('region', { name: new RegExp(`^${name} `) });

describe('ContextReevaluation', () => {
  it('sums up who left and what is to re-evaluate, and says nothing is changed', async () => {
    mount();
    expect(await screen.findByText('3 people have left this unit according to the HR source; 1 left less than 30 days ago and is not considered yet. 3 holdings to re-evaluate. 5 other holdings are explained by a unit they are in now. A signal for a reviewer: nothing is changed automatically.')).toBeInTheDocument();
  });

  it('one block per person, in the order of their strongest flag, with when they left and where to', async () => {
    mount();
    await screen.findByRole('region', { name: /^Carla / });
    expect(screen.getAllByRole('region').map(r => r.getAttribute('aria-labelledby'))).toEqual(['reeval-id-carla', 'reeval-id-gus']);
    const carla = person('Carla');
    expect(within(carla).getByRole('heading')).toHaveTextContent('Carla2 to re-evaluate');
    expect(carla).toHaveTextContent(/Left 44 days ago \(.*\), to Security/);
    expect(person('Gus Gone')).toHaveTextContent(/Left 826 days ago \(.*\); the record ends there/);
  });

  it('per holding: the resource, how it is held, the members\' share and the link strength', async () => {
    const { onOpenDetail, user } = mount();
    const carla = await screen.findByRole('region', { name: /^Carla / });
    const items = within(carla).getAllByRole('listitem');
    expect(items.map(i => within(i).getAllByRole('button')[0].textContent)).toEqual(['SG-dep', 'SG-tool']);
    expect(items[0]).toHaveTextContent('Group · Entra ID · held directly · members holding it: 66 of 68 (97%)');
    expect(items[0]).toHaveTextContent('0.93');
    expect(items[1]).toHaveTextContent('held through a group');
    expect(within(person('Gus Gone')).getByRole('listitem')).toHaveTextContent('held directly and through a group, on 2 accounts');
    await user.click(within(items[0]).getByRole('button', { name: 'SG-dep' }));
    expect(onOpenDetail).toHaveBeenLastCalledWith('resource', 'dep', 'SG-dep');
    await user.click(within(carla).getByRole('button', { name: 'Carla' }));
    expect(onOpenDetail).toHaveBeenLastCalledWith('identity', 'id-carla', 'Carla');
  });

  it('gives the reason for a flag on request', async () => {
    const { user } = mount();
    const carla = await screen.findByRole('region', { name: /^Carla / });
    const [why] = within(carla).getAllByText('Why');
    expect(why.closest('details')).not.toHaveAttribute('open');
    await user.click(why);
    expect(why.closest('details')).toHaveAttribute('open');
    expect(why.closest('details')).toHaveTextContent('SG-dep is strongly linked to IT … Carla left IT 44 days ago.');
  });

  it('reads again with the moderately linked resources when asked, and back', async () => {
    const { authFetch, user } = mount();
    await screen.findByRole('region', { name: /^Carla / });
    const box = screen.getByRole('checkbox', { name: 'Include resources that are only moderately linked to this unit' });
    expect(box).not.toBeChecked();
    await user.click(box);
    expect(await screen.findByRole('button', { name: 'SG-app' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox')).toBeChecked();
    expect(authFetch.mock.calls.map(([url]) => url)).toEqual([BASE, `${BASE}&level=moderate`]);
    await user.click(screen.getByRole('checkbox'));
    await screen.findByRole('region', { name: /^Carla / });
    expect(screen.queryByRole('button', { name: 'SG-app' })).toBeNull();
  });

  it('when nobody left there are no blocks', async () => {
    mount({ answers: { [BASE]: { ...ANSWER, former: { total: 0, inGrace: 0, considered: 0 }, total: 0, explained: 0, flags: [] } } });
    expect(await screen.findByText(/^According to the HR source nobody has left this unit\. /)).toBeInTheDocument();
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('says what was cut off', async () => {
    mount({ answers: { [BASE]: { ...ANSWER, total: 250, truncated: true, resourcesTruncated: true, resources: 50 } } });
    expect(await screen.findByText('The first 3 of 250 holdings are listed.')).toBeInTheDocument();
    expect(screen.getByText('Only the 50 most strongly linked resources were examined.')).toBeInTheDocument();
  });

  it('reports a failed read, keeps the choice, and reads again on Retry', async () => {
    let fail = true;
    const authFetch = makeAuthFetch(() => (fail ? jsonResponse({ error: 'x' }, { ok: false, status: 500 }) : ANSWER));
    renderWithProviders(<ContextReevaluation contextId="ctx/1" authFetch={authFetch} onOpenDetail={() => {}} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('(HTTP 500)');
    expect(screen.getByRole('checkbox')).toBeInTheDocument();
    fail = false;
    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('region', { name: /^Carla / })).toBeInTheDocument();
  });
});
