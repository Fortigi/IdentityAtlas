// The kinds of organizational unit the application reads differently, declared
// once. The ontology (ontology/core.ttl) splits ia:OrganizationalUnit into two
// families: ia:FormalUnit (the standing structure: departments, teams, OUs, a
// manager's reports) and ia:WorkUnit (temporary work: projects, programmes).
// WORK_UNIT_TYPES are the contextType values under ia:WorkUnit; the ontology
// check (ontology/checks/contexts.js) fails when the two disagree. Any other
// organizational unit counts as formal, so a source's own type ("Division")
// reads as structure until it is defined otherwise.
//
// The API stamps the family on a context it returns (`unitFamily`), so a screen
// never keeps a copy of this list.

export const WORK_UNIT_TYPES = ['Project', 'Program'];

// What a context upload asks: "What are these units?". Each answer is the
// contextType the units of the list get (the groups "Arrange the units by"
// makes stay OrgUnit: they are not projects).
export const UPLOAD_UNIT_KINDS = [
  { contextType: 'Department', label: 'Departments' },
  { contextType: 'Team', label: 'Teams' },
  { contextType: 'Project', label: 'Projects' },
  { contextType: 'Program', label: 'Programmes' },
  { contextType: 'OrgUnit', label: 'Other units' },
];
export const DEFAULT_UPLOAD_UNIT_KIND = 'OrgUnit';
export const isUploadUnitKind = (v) => UPLOAD_UNIT_KINDS.some(k => k.contextType === v);

/** 'work', 'formal', or null for a context that is not an organizational unit. */
export function unitFamilyOf(ctx) {
  if (ctx?.contextCategory !== 'OrganizationalUnit') return null;
  return WORK_UNIT_TYPES.includes(ctx.contextType) ? 'work' : 'formal';
}
