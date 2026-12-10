// How a saved matrix's history reads. Pure wording rules — no rendering.

import { describe, it, expect } from 'vitest';
import { actorLabel, provenanceLine, eventSummary, changeLine, lastChangedLine, lastOpenedLine, openCountLine } from './matrixHistoryText';

describe('actorLabel', () => {
  it('keeps a real actor and names an absent one rather than leaving a gap', () => {
    expect(actorLabel('anna@example.com')).toBe('anna@example.com');
    expect(actorLabel(null)).toBe('someone');
    expect(actorLabel('')).toBe('someone');
    // Whitespace is not a name either — it would render as "Created by  ".
    expect(actorLabel('   ')).toBe('someone');
  });
});

describe('provenanceLine', () => {
  it('names the creator and the last person to change it', () => {
    expect(provenanceLine({ createdBy: 'wim@example.com', updatedBy: 'anna@example.com' }))
      .toBe('Created by wim@example.com · last changed by anna@example.com');
  });

  it('does not say the creator changed it when nobody else has', () => {
    expect(provenanceLine({ createdBy: 'wim@example.com', updatedBy: 'wim@example.com' }))
      .toBe('Created by wim@example.com');
  });

  it('drops the second half when nothing records a last writer', () => {
    expect(provenanceLine({ createdBy: 'wim@example.com' })).toBe('Created by wim@example.com');
  });

  it('still reads as a sentence for a row with no attribution at all', () => {
    expect(provenanceLine({})).toBe('Created by someone');
    expect(provenanceLine()).toBe('Created by someone');
  });
});

describe('eventSummary', () => {
  it('distinguishes the first save from every change after it', () => {
    expect(eventSummary({ operation: 'created', actor: 'wim@example.com' })).toBe('wim@example.com saved this matrix');
    expect(eventSummary({ operation: 'changed', actor: 'anna@example.com' })).toBe('anna@example.com changed it');
  });

  it('does not attach a name to a deletion', () => {
    expect(eventSummary({ operation: 'deleted', actor: null })).toBe('Deleted');
  });
});

describe('changeLine', () => {
  it('shows both sides of a scalar change', () => {
    expect(changeLine({ label: 'Name', from: 'Sales', to: 'Sales EMEA' })).toBe('Name: Sales → Sales EMEA');
  });

  it('lists the parts of a filter change instead of a before/after blob', () => {
    expect(changeLine({ label: 'Matrix contents', parts: ['subjects', 'roll-up'] }))
      .toBe('Matrix contents: subjects, roll-up');
  });

  it('prefers the parts over from/to when an event carries both', () => {
    expect(changeLine({ label: 'Matrix contents', parts: ['subjects'], from: 'a', to: 'b' }))
      .toBe('Matrix contents: subjects');
  });

  it('renders nothing for a missing change rather than throwing', () => {
    expect(changeLine(null)).toBe('');
  });
});

describe('lastChangedLine', () => {
  it('names who last changed it alongside when', () => {
    expect(lastChangedLine({ updatedAt: '2026-09-11T12:00:00Z', updatedBy: 'anna@example.com' }, '3d ago'))
      .toBe('Changed 3d ago by anna@example.com');
  });

  it('leaves the actor out rather than inventing one for an older row', () => {
    expect(lastChangedLine({ updatedAt: '2026-09-11T12:00:00Z' }, '3d ago')).toBe('Changed 3d ago');
  });

  it('says nothing at all when the row has never been stamped', () => {
    expect(lastChangedLine({ updatedBy: 'anna@example.com' }, '3d ago')).toBe('');
    expect(lastChangedLine(undefined, '3d ago')).toBe('');
  });
});

describe('lastOpenedLine', () => {
  it('names the time and the opener', () => {
    expect(lastOpenedLine({ lastOpenedAt: '2026-09-14T09:00:00Z', lastOpenedBy: 'anna@example.com' }, '3h ago')).toBe('3h ago by anna@example.com');
  });

  it('names the time alone when the opener is not on record', () => {
    expect(lastOpenedLine({ lastOpenedAt: '2026-09-14T09:00:00Z', lastOpenedBy: null }, '3h ago')).toBe('3h ago');
  });

  it('claims no more than it knows for a matrix with no open on record', () => {
    // The relative label for a missing date is "never"; it must not leak through.
    expect(lastOpenedLine({ lastOpenedAt: null, lastOpenedBy: 'anna@example.com' }, 'never')).toBe('No open recorded');
    expect(lastOpenedLine(undefined, 'never')).toBe('No open recorded');
  });
});

describe('openCountLine', () => {
  it('spells out opens and people, each in the singular and the plural', () => {
    expect(openCountLine({ openCount: 1, openerCount: 1 })).toBe('Opened 1 time by 1 person');
    expect(openCountLine({ openCount: 12, openerCount: 3 })).toBe('Opened 12 times by 3 people');
    expect(openCountLine({ openCount: 4, openerCount: 1 })).toBe('Opened 4 times by 1 person');
  });

  it('says nothing when there are no opens to describe', () => {
    expect(openCountLine({ openCount: 0, openerCount: 0 })).toBe('');
    expect(openCountLine({})).toBe('');
    expect(openCountLine()).toBe('');
  });
});
