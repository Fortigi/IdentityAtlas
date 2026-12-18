// Turning a tag into an organizational unit or a logical application — the
// rules, without the database. A tag is a manual context, so a conversion is a
// move within "Contexts": the row keeps its id and its members, which is why
// saved matrices and report views that name it keep working.
//
// One way only. A unit or an application carries people who answer for it,
// interviews and a page of its own; none of that has a place on a tag.

// What a tag can become, and for which kinds of member (ontology/core.ttl:
// allowedTargetType of OrgUnit, Team and LogicalApplication). An organizational
// unit of people is an OrgUnit; one of accounts or resources is a Team.
export const CONVERSION_TARGETS = Object.freeze({
  OrganizationalUnit: Object.freeze({
    targetTypes: Object.freeze(['Identity', 'Principal', 'Resource']),
    contextType: (targetType) => (targetType === 'Identity' ? 'OrgUnit' : 'Team'),
  }),
  LogicalApplication: Object.freeze({
    targetTypes: Object.freeze(['Resource']),
    contextType: () => 'LogicalApplication',
  }),
});

export const MAX_NAME_LENGTH = 500;

const fail = (status, message) => ({ error: { status, message } });

/** Per target, whether a tag of this member kind can become it. */
export function conversionOptions(targetType) {
  return Object.entries(CONVERSION_TARGETS).map(([to, target]) => ({
    to,
    allowed: target.targetTypes.includes(targetType),
    memberKinds: [...target.targetTypes],
  }));
}

/**
 * What a conversion would write, or why it cannot happen.
 *
 * @param {{targetType: string, displayName: string}} tag
 * @param {{to?: string, name?: string}} body
 * @param {{id: string, targetType: string, contextType: string, category: string|null}|null} parent
 *        the context to hang it under (its `category` is its own template or,
 *        failing that, its tree's), or null for the top level
 * @param {boolean} hasChildren whether the tag has contexts under it
 * @returns {{error: {status: number, message: string}} | {contextCategory: string, contextType: string, parentContextId: string|null, displayName: string}}
 */
export function planConversion(tag, body, parent, hasChildren) {
  const to = body?.to;
  const target = Object.hasOwn(CONVERSION_TARGETS, to) ? CONVERSION_TARGETS[to] : null;
  if (!target) return fail(400, `to must be one of ${Object.keys(CONVERSION_TARGETS).join(', ')}`);
  if (!target.targetTypes.includes(tag.targetType)) {
    return fail(400, `A tag on ${tag.targetType} members cannot become a ${to}`);
  }
  if (hasChildren) return fail(409, 'This tag has contexts under it; move or remove them first');

  let displayName = tag.displayName;
  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || body.name.trim() === '') return fail(400, 'name must be a non-empty text');
    displayName = body.name.trim().slice(0, MAX_NAME_LENGTH);
  }

  if (!parent) {
    return { contextCategory: to, contextType: target.contextType(tag.targetType), parentContextId: null, displayName };
  }
  if (parent.targetType !== tag.targetType) return fail(400, 'The parent groups a different kind of member');
  if (parent.category !== to) return fail(400, `The parent is not a ${to}`);
  // Under an existing unit it is one of that tree: it takes the parent's type.
  return { contextCategory: to, contextType: parent.contextType, parentContextId: parent.id, displayName };
}
