// Deleting an uploaded list — the sentence the confirmation shows, from the
// counts GET /api/contexts/uploads/:listId/contents answers.

const plural = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

// What people recorded on the list's units, in the order the dialog names it.
const RECORDED = [
  ['membersAddedByHand', 'member added by hand', 'members added by hand'],
  ['interviews', 'interview', 'interviews'],
  ['claims', 'interview claim', 'interview claims'],
  ['memberDecisions', '"marked former" decision', '"marked former" decisions'],
  ['investigations', 'workbench investigation', 'workbench investigations'],
];

/** The parts of `contents` that are someone's own work on the list: ["2 interviews", …]. */
export function recordedOnList(contents) {
  return RECORDED.filter(([key]) => contents?.[key] > 0).map(([key, one, many]) => plural(contents[key], one, many));
}

export function deleteListMessage(name, contents) {
  const c = contents || {};
  const recorded = recordedOnList(c);
  return [
    `Delete "${name}"? This deletes ${plural(c.trees ?? 0, 'tree', 'trees')} with ${plural(c.units ?? 0, 'unit', 'units')} and ${plural(c.memberships ?? 0, 'membership', 'memberships')}.`,
    'The people, accounts and resources themselves are not deleted.',
    recorded.length ? `Also deleted, because it was recorded on these units: ${recorded.join(', ')}.` : null,
    'This cannot be undone; uploading the file again makes the list anew.',
  ].filter(Boolean).join(' ');
}
