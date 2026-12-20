// How an assignment policy hands a business role out. The class strings name
// the `policy-*` entries of the categorical palette in `src/index.css` (#1904)
// — recolour a badge THERE, not here.
export const ASSIGNMENT_TYPE_STYLES = {
  'Auto-assigned':                    'bg-policy-auto-soft dark:bg-policy-auto-soft-dark/30 text-policy-auto-ink dark:text-policy-auto-ink-dark border-policy-auto-edge dark:border-policy-auto-edge-dark',
  'Request-based':                    'bg-policy-request-soft dark:bg-policy-request-soft-dark/30 text-policy-request-ink dark:text-policy-request-ink-dark border-policy-request-edge dark:border-policy-request-edge-dark',
  'Request-based with auto-removal':  'bg-policy-request-removal-soft dark:bg-policy-request-removal-soft-dark/30 text-policy-request-removal-ink dark:text-policy-request-removal-ink-dark border-policy-request-removal-edge dark:border-policy-request-removal-edge-dark',
  'Both':                             'bg-policy-both-soft dark:bg-policy-both-soft-dark/30 text-policy-both-ink dark:text-policy-both-ink-dark border-policy-both-edge dark:border-policy-both-edge-dark',
};

// Access-package resource-role → matrix badge. Group ownership is its own
// resource (resourceType='GroupOwnership') since v5, so a role scope only ever
// resolves to Member (rendered as Direct) or Eligible — the same mapping the
// governed-intent view applies to `ResourceRelationships.roleName`. Shared by
// the on-screen matrix and the Excel export so the two can't drift apart.
export const AP_ROLE_BADGE_DIRECT   = { letter: 'D', bg: '#166534', text: '#fff' };
export const AP_ROLE_BADGE_ELIGIBLE = { letter: 'E', bg: '#854d0e', text: '#fff' };

export function getApRoleBadge(roleName) {
  return (roleName || '').toLowerCase().includes('eligible')
    ? AP_ROLE_BADGE_ELIGIBLE
    : AP_ROLE_BADGE_DIRECT;
}

// Review-compliance badge styles — shared by the Business Roles list and the
// detail page's Overview so the badge/colour is identical in both. The `review-*`
// entries of the categorical palette in `src/index.css` (#1904) carry the colours.
export const COMPLIANCE_STYLES = {
  'Compliant':     'bg-review-compliant-soft text-review-compliant-ink border-review-compliant-edge dark:bg-review-compliant-soft-dark/30 dark:text-review-compliant-ink-dark dark:border-review-compliant-edge-dark',
  'In Progress':   'bg-review-in-progress-soft text-review-in-progress-ink border-review-in-progress-edge dark:bg-review-in-progress-soft-dark/30 dark:text-review-in-progress-ink-dark dark:border-review-in-progress-edge-dark',
  'Missed':        'bg-review-missed-soft text-review-missed-ink border-review-missed-edge dark:bg-review-missed-soft-dark/30 dark:text-review-missed-ink-dark dark:border-review-missed-edge-dark',
  'Reviewed Late': 'bg-review-late-soft text-review-late-ink border-review-late-edge dark:bg-review-late-soft-dark/30 dark:text-review-late-ink-dark dark:border-review-late-edge-dark',
};
