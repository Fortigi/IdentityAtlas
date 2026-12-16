import { describe, it, expect } from 'vitest';
import { formatUtcDay } from '@ui/utils/formatters';
import { departureText, groupByPerson, heldText, reevaluationSummary, truncationNotes } from './reevaluationFormat';

const flag = (identityId, resourceId, over = {}) => ({
  identityId, displayName: `P ${identityId}`, left: '2026-11-02', daysSince: 44, next: null,
  resource: { id: resourceId }, accounts: [], ...over,
});
const answer = (over = {}) => ({
  grace: 30, former: { total: 12, inGrace: 0, considered: 12 }, total: 33, explained: 255,
  flags: [], truncated: false, resourcesTruncated: false, resources: 50, ...over,
});

describe('groupByPerson', () => {
  it('one block per person, where their first flag is, each with their flags in order', () => {
    const out = groupByPerson([flag('a', 'r1'), flag('b', 'r1', { daysSince: 400, left: '2025-11-11' }), flag('a', 'r2')]);
    expect(out.map(p => [p.identityId, p.flags.map(f => f.resource.id)])).toEqual([['a', ['r1', 'r2']], ['b', ['r1']]]);
    expect(out[1]).toMatchObject({ displayName: 'P b', left: '2025-11-11', daysSince: 400, next: null });
    expect(groupByPerson([])).toEqual([]);
  });
});

describe('reevaluationSummary', () => {
  it('who left, what is to re-evaluate and what is explained', () => {
    expect(reevaluationSummary(answer())).toBe('12 people have left this unit according to the HR source. 33 holdings to re-evaluate. 255 other holdings are explained by a unit they are in now.');
  });
  it('singulars, and who is still inside the grace period', () => {
    expect(reevaluationSummary(answer({ grace: 1, former: { total: 1, inGrace: 1, considered: 0 }, total: 0, explained: 0 })))
      .toBe('1 person has left this unit according to the HR source; 1 left less than 1 day ago and is not considered yet.');
    expect(reevaluationSummary(answer({ former: { total: 5, inGrace: 2, considered: 3 }, total: 1, explained: 1 })))
      .toBe('5 people have left this unit according to the HR source; 2 left less than 30 days ago and are not considered yet. 1 holding to re-evaluate. 1 other holding is explained by a unit they are in now.');
  });
  it('says so when nobody left, and when nothing of theirs is left over', () => {
    expect(reevaluationSummary(answer({ former: { total: 0, inGrace: 0, considered: 0 } }))).toBe('According to the HR source nobody has left this unit.');
    expect(reevaluationSummary(answer({ total: 0, explained: 0 })))
      .toBe('12 people have left this unit according to the HR source. None of them still holds anything that belongs to this unit alone.');
  });
});

describe('departureText', () => {
  const person = { daysSince: 44, left: '2026-11-02', next: { department: 'Security', managerName: 'Bo' } };
  it('when, and where to: the department, else the manager\'s team, else nothing', () => {
    expect(departureText(person)).toBe(`Left 44 days ago (${formatUtcDay('2026-11-02')}), to Security`);
    expect(departureText({ ...person, next: { department: null, managerName: 'Bo Boss' } })).toBe(`Left 44 days ago (${formatUtcDay('2026-11-02')}), to the team of Bo Boss`);
    expect(departureText({ ...person, next: { department: null, managerName: null } })).toBe(`Left 44 days ago (${formatUtcDay('2026-11-02')})`);
  });
  it('a record that ends there, a single day, and today', () => {
    expect(departureText({ ...person, next: null })).toBe(`Left 44 days ago (${formatUtcDay('2026-11-02')}); the record ends there`);
    expect(departureText({ ...person, daysSince: 1 })).toMatch(/^Left 1 day ago /);
    expect(departureText({ ...person, daysSince: 0 })).toMatch(/^Left today \(/);
  });
});

describe('heldText', () => {
  const a = (assignmentType) => ({ principalId: 'p', assignmentType });
  it('directly, through a group, or both; and on how many accounts when more than one', () => {
    expect(heldText([a('Direct')])).toBe('directly');
    expect(heldText([a('Indirect')])).toBe('through a group');
    expect(heldText([a('Direct'), a('Indirect')])).toBe('directly and through a group, on 2 accounts');
    expect(heldText([a('Direct'), a('Direct')])).toBe('directly, on 2 accounts');
    expect(heldText([])).toBe('—');
  });
});

describe('truncationNotes', () => {
  it('says what was cut off, and nothing when nothing was', () => {
    expect(truncationNotes(answer({ flags: [1, 2], truncated: true, total: 9, resourcesTruncated: true, resources: 50 }))).toEqual([
      'The first 2 of 9 holdings are listed.', 'Only the 50 most strongly linked resources were examined.',
    ]);
    expect(truncationNotes(answer())).toEqual([]);
  });
});
