// Pure helpers for the Contexts page's sub-tabs: one tab per template
// (Organisation · Applications · Tags · Segments, plus Other only when some
// root has no template), and in Organisation one tree per unit.

import { categoryMeta, CATEGORY_ORDER, MEMBER_KINDS } from '@ui/utils/contextStyles';

// The tab a root belongs to: its template, or Other for none / an unknown one.
export function tabOf(root) {
  return CATEGORY_ORDER.includes(root?.contextCategory) ? root.contextCategory : 'Other';
}

// [{ key, label, count }] in CATEGORY_ORDER, count = how many trees (roots) the
// tab holds. The four templates always show (an empty tab is still a place to
// create one); Other only when it has roots. The count picks the opening tab;
// it is not drawn (a reader takes "Organisation 9" for nine units).
export function templateTabs(roots) {
  const counts = new Map();
  for (const r of roots || []) counts.set(tabOf(r), (counts.get(tabOf(r)) || 0) + 1);
  return CATEGORY_ORDER
    .filter(k => k !== 'Other' || counts.has('Other'))
    .map(k => ({ key: k, label: categoryMeta(k).groupLabel, count: counts.get(k) || 0 }));
}

// The tab to show: the chosen one while it still exists, else the first tab
// with any roots, else Organisation.
export function effectiveTab(tabs, chosen) {
  if (chosen && tabs.some(t => t.key === chosen)) return chosen;
  return tabs.find(t => t.count > 0)?.key || 'OrganizationalUnit';
}

const kindRank = (targetType) => {
  const i = MEMBER_KINDS.indexOf(targetType);
  return i < 0 ? MEMBER_KINDS.length : i;
};

// One tree per unit: a list uploaded with people and resources is two trees
// linked SameUnitAs (each root and each unit the same unit as its pair). The
// pane lists the first of them — people, then accounts, then resources — and
// its rows count the other kinds too; the page switches between them ("This
// unit as"). A root linked to no other root listed stays as it is.
export function oneTreePerUnit(roots) {
  const listed = new Map((roots || []).map(r => [r.id, r]));
  // Does a go before b: the earlier kind, and between two of one kind the lower id.
  const before = (a, b) => {
    const d = kindRank(a.targetType) - kindRank(b.targetType);
    return d !== 0 ? d < 0 : String(a.id) < String(b.id);
  };
  return (roots || []).filter(r => !(r.sameUnitAs || []).some(o => listed.has(o.id) && before(listed.get(o.id), r)));
}

// The roots the left pane lists for the active tab, in Organisation one tree per unit.
export function rootsForTab(roots, tab) {
  const inTab = (roots || []).filter(r => tabOf(r) === tab);
  return tab === 'OrganizationalUnit' ? oneTreePerUnit(inTab) : inTab;
}
