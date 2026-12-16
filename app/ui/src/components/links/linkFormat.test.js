import { describe, it, expect } from 'vitest';
import { percent, holdersOf, splitByLevel, holdersSentence, LEVEL_LABELS } from './linkFormat';

describe('linkFormat', () => {
  it('rounds a share to a whole percentage and shows a dash for none', () => {
    expect(percent(0.928)).toBe('93%');
    expect(percent(0.004)).toBe('0%');
    expect(percent(0)).toBe('0%');
    expect(percent(1)).toBe('100%');
    expect(percent(null)).toBe('—');
    expect(percent(undefined)).toBe('—');
  });

  it('says how many of a group hold it', () => {
    expect(holdersOf(11, 1333, 0.008)).toBe('11 of 1333 (1%)');
    expect(holdersOf(0, 0, null)).toBe('0 of 0 (—)');
  });

  it('keeps the weak links apart, each side in the order given', () => {
    const links = [{ id: 'a', level: 'strong' }, { id: 'b', level: 'weak' }, { id: 'c', level: 'moderate' }, { id: 'd', level: 'weak' }, { id: 'e', level: null }];
    const { shown, weak } = splitByLevel(links);
    expect(shown.map(l => l.id)).toEqual(['a', 'c', 'e']);
    expect(weak.map(l => l.id)).toEqual(['b', 'd']);
  });

  it('names who holds a resource, leaving out a kind with none', () => {
    expect(holdersSentence({ persons: 153, accounts: 160 })).toBe('153 persons and 160 accounts');
    expect(holdersSentence({ persons: 1, accounts: 1 })).toBe('1 person and 1 account');
    expect(holdersSentence({ persons: 0, accounts: 2 })).toBe('2 accounts');
    expect(holdersSentence({ persons: 2, accounts: 0 })).toBe('2 persons');
    expect(holdersSentence({})).toBe('');
    expect(holdersSentence()).toBe('');
  });

  it('labels the three levels the API uses', () => {
    expect(LEVEL_LABELS).toEqual({ strong: 'Strong', moderate: 'Moderate', weak: 'Weak' });
  });
});
