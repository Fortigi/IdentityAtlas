// Words for the project access matrix (ProjectAccess.jsx): who of the project
// holds which of the project's resources, and how many people outside it do too.
// Data: GET /api/contexts/:id/unit-access (app/api/src/contexts/unitAccess.js).

const HOW = {
  Direct: 'directly',
  Indirect: 'through a group',
  Eligible: 'as eligible (can activate it)',
};

/** "Noor Blom holds Payments DB directly, through a business role". */
export function holdingLabel(person, resource, holding) {
  const how = HOW[holding.how] || 'directly';
  return `${person} holds ${resource} ${how}${holding.governed ? ', through a business role' : ''}`;
}

/** The holding of one person on one resource, or null. */
export function holdingOf(holdings, personId, resourceId) {
  return holdings?.[personId]?.[resourceId] || null;
}

/** The project roles of a person as one line. */
export function rolesLine(roleNames) {
  return roleNames?.length ? roleNames.join(', ') : 'No role';
}

/** How many people outside the project hold a resource, as a sentence. */
export function othersLabel(count, resource) {
  if (!count) return `Nobody outside the project holds ${resource}`;
  return `${count} ${count === 1 ? 'person' : 'people'} outside the project ${count === 1 ? 'holds' : 'hold'} ${resource}`;
}

/** The heading's count: "5 people · 12 resources". */
export function sizeLine(people, resources) {
  return `${people.length} ${people.length === 1 ? 'person' : 'people'} · ${resources.length} ${resources.length === 1 ? 'resource' : 'resources'}`;
}

/** The names of the resource halves, for the note under the heading. */
export function resourceContextsLine(contexts) {
  return (contexts || []).map(c => c.displayName).join(', ');
}

/** The note for the resources left out because nobody holds them, or null. */
export function unheldLine(n) {
  if (!n) return null;
  return n === 1 ? '1 resource nobody holds is not shown.' : `${n} resources nobody holds are not shown.`;
}

/** What to say when no column is left: the project has none, or nobody holds them. */
export function noResourcesLine(unheld) {
  return unheld ? 'Nobody holds the project\'s resources yet.' : 'The project has no resources yet.';
}
