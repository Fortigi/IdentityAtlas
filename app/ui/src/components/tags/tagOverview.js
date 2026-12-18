// Pure helpers behind the tag bar and the "Manage tags" overview: which tags
// are the viewer's own, which rows a search/quick-filter keeps, in what order,
// and how "used in" reads. No React in here.

// A tag is the viewer's own unless the API says otherwise — an older API that
// sends no `mine` keeps every tag in the bar, as before.
export const isMine = (tag) => tag.mine !== false;

/** Split the tags into the viewer's own and everyone else's, order kept. */
export function splitTags(tags) {
  const mine = [];
  const others = [];
  for (const t of tags) (isMine(t) ? mine : others).push(t);
  return { mine, others };
}

// "In use" = something saved refers to it, or someone filtered on it.
export const isUnused = (tag) => !tag.lastUsedAt && !(tag.usedIn && tag.usedIn.length);

export const SHOW_OPTIONS = Object.freeze([
  { key: 'all', label: 'All', keep: () => true },
  { key: 'mine', label: 'Mine', keep: isMine },
  { key: 'others', label: 'By others', keep: (t) => !isMine(t) },
  { key: 'empty', label: 'Empty', keep: (t) => !t.assignmentCount },
  { key: 'unused', label: 'Never used', keep: isUnused },
]);

/** The tags a search text (name or creator) and a quick filter keep. */
export function filterTags(tags, { search = '', show = 'all' } = {}) {
  const option = SHOW_OPTIONS.find(o => o.key === show) || SHOW_OPTIONS[0];
  const needle = search.trim().toLowerCase();
  return tags.filter(t => option.keep(t)
    && (!needle || `${t.name} ${t.createdBy || ''}`.toLowerCase().includes(needle)));
}

const text = (v) => String(v || '').toLowerCase();
const time = (v) => (v ? new Date(v).getTime() : 0);

// How each column of the overview sorts. A tag without a value (no creator,
// never used) sorts as the lowest value.
export const SORTERS = Object.freeze({
  name: (t) => text(t.name),
  assignmentCount: (t) => t.assignmentCount || 0,
  createdBy: (t) => text(t.createdBy),
  createdAt: (t) => time(t.createdAt),
  lastChangedAt: (t) => time(t.lastChangedAt),
  lastUsedAt: (t) => time(t.lastUsedAt),
  usedIn: (t) => (t.usedIn ? t.usedIn.length : 0),
});

/** A sorted copy; ties fall back to the name so the order is stable. */
export function sortTags(tags, col = 'name', dir = 'asc') {
  const value = SORTERS[col] || SORTERS.name;
  const sign = dir === 'desc' ? -1 : 1;
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return [...tags].sort((a, b) => sign * cmp(value(a), value(b)) || cmp(text(a.name), text(b.name)));
}

const KIND_LABELS = Object.freeze({
  matrix: ['saved matrix', 'saved matrices'],
  share: ['matrix share', 'matrix shares'],
  reportView: ['report view', 'report views'],
});

/** "2 saved matrices, 1 report view" — or '' when nothing refers to the tag. */
export function usedInSummary(usedIn) {
  const parts = [];
  for (const [kind, [one, many]] of Object.entries(KIND_LABELS)) {
    const n = (usedIn || []).filter(r => r.kind === kind).length;
    if (n > 0) parts.push(`${n} ${n === 1 ? one : many}`);
  }
  return parts.join(', ');
}

/** What the delete confirmation says about a tag. */
export function deleteTagMessage(tag) {
  const summary = usedInSummary(tag?.usedIn);
  if (!summary) return 'Delete this tag and all its assignments?';
  const names = tag.usedIn.map(r => `"${r.name}"`).join(', ');
  return `"${tag.name}" is used in ${summary}: ${names}. They will no longer filter on it. Delete this tag and all its assignments?`;
}
