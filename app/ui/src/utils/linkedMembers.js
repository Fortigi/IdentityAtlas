// Helpers for reasoning about an identity's linked accounts (IdentityMembers).

/**
 * A linked account is "source-linked" when it has no confidence score: it came
 * from the crawler / source data, is authoritative, and is owned by the crawler
 * — not by account linking. The identity UI shows "Linked from source" for these
 * and does NOT offer Confirm / Remove (those apply only to account-linking's
 * scored links). Mirrors the backend rule that a crawler reconcile leaves
 * score-bearing links alone.
 *
 * @param {{linkConfidence?: number|null}} member
 * @returns {boolean}
 */
export function isSourceLinkedMember(member) {
  return member == null || member.linkConfidence == null;
}

/**
 * Whether a linked account is enabled in its source system. The live value on
 * the Principal (`userAccountEnabled`) wins; the IdentityMembers snapshot
 * (`accountEnabled`, stamped when the link was made) is only a fallback for
 * members whose Principal row is gone — it goes stale between linking runs, and
 * a stale-access review must see current state. Null when neither is known.
 *
 * @param {{userAccountEnabled?: boolean|null, accountEnabled?: boolean|null}} member
 * @returns {boolean|null}
 */
export function memberAccountEnabled(member) {
  return member?.userAccountEnabled ?? member?.accountEnabled ?? null;
}

/**
 * An identity's linked accounts, grouped per real account: the halves of a synced
 * account (an Entra account synced from AD, `syncedWith` from the API) form one
 * group, source first; every other account is a group of its own. Groups keep the
 * order the API gave (primary first): a group sits where its first member was.
 * A partner that is not among the members (linked to another person) is ignored
 * here; that member stays a group of its own.
 *
 * @param {Array<{principalId: string, syncedWith?: Array<{principalId: string, role: 'copyOf'|'sourceOf'}>}>} members
 * @returns {Array<Array<object>>}
 */
export function groupSyncedMembers(members) {
  const byId = new Map((members || []).map((m) => [String(m.principalId).toLowerCase(), m]));
  const placed = new Set();
  const groups = [];
  for (const m of members || []) {
    const key = String(m.principalId).toLowerCase();
    if (placed.has(key)) continue;
    const group = collectSyncedGroup(key, byId);
    group.forEach((g) => placed.add(String(g.principalId).toLowerCase()));
    groups.push(orderSourceFirst(group));
  }
  return groups;
}

// Walk the synced links from one member to every member it is the same account as.
function collectSyncedGroup(startKey, byId) {
  const seen = new Set([startKey]);
  const queue = [startKey];
  while (queue.length) {
    const m = byId.get(queue.shift());
    for (const link of m?.syncedWith || []) {
      const k = String(link.principalId).toLowerCase();
      if (byId.has(k) && !seen.has(k)) { seen.add(k); queue.push(k); }
    }
  }
  return [...seen].map((k) => byId.get(k));
}

// The source (the account the others are copies of) first, its copies after it.
function orderSourceFirst(group) {
  if (group.length < 2) return group;
  const isCopy = (m) => (m.syncedWith || []).some((l) => l.role === 'copyOf');
  return [...group.filter((m) => !isCopy(m)), ...group.filter(isCopy)];
}

/** Whether a member is the synced copy of another account. */
export function isSyncedCopy(member) {
  return (member?.syncedWith || []).some((l) => l.role === 'copyOf');
}
