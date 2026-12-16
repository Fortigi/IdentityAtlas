// How the link strengths of a context or a resource read on a page
// (docs/architecture/context-resource-links.md). The API scores and names the
// level; nothing here re-derives one.

export const LEVEL_LABELS = { strong: 'Strong', moderate: 'Moderate', weak: 'Weak' };

/** A share between 0 and 1 as a whole percentage; a dash when there is none. */
export function percent(share) {
  return share == null ? '—' : `${Math.round(share * 100)}%`;
}

/** "142 of 142 (100%)": how many of a group hold it, and which share that is. */
export function holdersOf(holders, total, share) {
  return `${holders} of ${total} (${percent(share)})`;
}

/** The links a page shows first: everything but the weak ones. */
export function splitByLevel(links) {
  const weak = links.filter(l => l.level === 'weak');
  return { shown: links.filter(l => l.level !== 'weak'), weak };
}

/** "153 persons and 160 accounts": who holds a resource, leaving out a kind with none. */
export function holdersSentence({ persons = 0, accounts = 0 } = {}) {
  const parts = [];
  if (persons) parts.push(`${persons} ${persons === 1 ? 'person' : 'persons'}`);
  if (accounts) parts.push(`${accounts} ${accounts === 1 ? 'account' : 'accounts'}`);
  return parts.join(' and ');
}
