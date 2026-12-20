import { TYPE_COLORS } from './colors';

// How an assignment policy hands a business role out. The class strings name
// the `policy-*` entries of the categorical palette in `src/index.css` (#1904)
// — recolour a badge THERE, not here.
export const ASSIGNMENT_TYPE_STYLES = {
  'Auto-assigned':                    'bg-policy-auto-soft text-policy-auto-ink border-policy-auto-edge',
  'Request-based':                    'bg-policy-request-soft text-policy-request-ink border-policy-request-edge',
  'Request-based with auto-removal':  'bg-policy-request-removal-soft text-policy-request-removal-ink border-policy-request-removal-edge',
  'Both':                             'bg-policy-both-soft text-policy-both-ink border-policy-both-edge',
};

// Access-package resource-role → matrix badge. Group ownership is its own
// resource (resourceType='GroupOwnership') since v5, so a role scope only ever
// resolves to Member (rendered as Direct) or Eligible — the same mapping the
// governed-intent view applies to `ResourceRelationships.roleName`. Shared by
// the on-screen matrix and the Excel export so the two can't drift apart.
//
// They ARE the Direct / Eligible membership badges — same letter, same colour —
// so they name those entries rather than restating them: a hand-kept second
// copy of a colour is how the grid and the workbook drift (#1905).
export const AP_ROLE_BADGE_DIRECT   = TYPE_COLORS.Direct;
export const AP_ROLE_BADGE_ELIGIBLE = TYPE_COLORS.Eligible;

export function getApRoleBadge(roleName) {
  return (roleName || '').toLowerCase().includes('eligible')
    ? AP_ROLE_BADGE_ELIGIBLE
    : AP_ROLE_BADGE_DIRECT;
}

// Review-compliance badge styles — shared by the Business Roles list and the
// detail page's Overview so the badge/colour is identical in both. The `review-*`
// entries of the categorical palette in `src/index.css` (#1904) carry the colours.
export const COMPLIANCE_STYLES = {
  'Compliant':     'bg-review-compliant-soft text-review-compliant-ink border-review-compliant-edge',
  'In Progress':   'bg-review-in-progress-soft text-review-in-progress-ink border-review-in-progress-edge',
  'Missed':        'bg-review-missed-soft text-review-missed-ink border-review-missed-edge',
  'Reviewed Late': 'bg-review-late-soft text-review-late-ink border-review-late-edge',
};
