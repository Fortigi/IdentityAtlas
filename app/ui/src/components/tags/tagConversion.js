// Wording and small decisions of the "convert a tag" wizard. No React in here.
// What a tag may become is decided by the API (GET /api/tags/:id/conversion);
// this only says it in words.

export const TARGET_TEXT = Object.freeze({
  OrganizationalUnit: {
    label: 'Organisation unit',
    a: 'an organisation unit',
    tab: 'Organisation',
    what: 'A department, team, project or other part of the organisation. It can sit in a tree, and gets people who are accountable and responsible for it.',
  },
  LogicalApplication: {
    label: 'Application',
    a: 'an application',
    tab: 'Applications',
    what: 'The groups, roles and permissions that together make up one application. It gets people who are accountable and responsible for it.',
  },
});

const KIND_NOUN = Object.freeze({ Identity: 'identities', Principal: 'accounts', Resource: 'resources', System: 'systems' });
export const kindNoun = (targetType) => KIND_NOUN[targetType] || 'members';

/** Why an option cannot be chosen, or '' when it can. */
export function blockedReason(option, info) {
  if (info.hasChildren) return 'This tag has contexts under it; move or remove them first.';
  if (option.allowed) return '';
  const kinds = option.memberKinds.map(kindNoun).join(' or ');
  return `Only for a tag on ${kinds}; this tag is on ${kindNoun(info.targetType)}.`;
}

/** The body of POST /api/tags/:id/convert for what the wizard holds. */
export function conversionBody({ to, placement, parent, name, originalName }) {
  const body = { to };
  if (placement === 'under' && parent) body.parentContextId = parent.id;
  const trimmed = name.trim();
  if (trimmed && trimmed !== originalName) body.name = trimmed;
  return body;
}

/** Whether "Next" may leave this step. */
export function canLeaveStep(step, { to, placement, parent, name }) {
  if (step === 1) return Boolean(to);
  if (step === 2) return placement === 'top' || Boolean(parent);
  return name.trim() !== '';
}
