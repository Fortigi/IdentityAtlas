// Visual language for the Contexts tab.
// Two orthogonal dimensions — variant (who produced this context) and
// targetType (what it contains) — each with a distinct visual treatment.
//
// Every text/badge class ships with a dark: variant: these metas are consumed
// raw by every Contexts component, so a missing dark variant breaks the whole
// tab in dark mode (contextStyles.test.js guards against regressions).
//
// The colours are the `variant-*`, `target-*`, `category-*`, `kind-*` and
// `edited-*` entries of the categorical palette in `src/index.css` (#1904) —
// recolour a badge THERE, not here. Each entry names the step drawn on a light
// surface and, as `-dark`, the one drawn on a dark surface.

export const VARIANT_META = {
  synced:    { label: 'Synced',    borderClass: 'border-variant-synced-mark',    dotClass: 'bg-variant-synced-mark',    textClass: 'text-variant-synced-ink dark:text-variant-synced-ink-dark' },
  generated: { label: 'Generated', borderClass: 'border-variant-generated-mark', dotClass: 'bg-variant-generated-mark', textClass: 'text-variant-generated-ink dark:text-variant-generated-ink-dark' },
  manual:    { label: 'Manual',    borderClass: 'border-variant-manual-mark',   dotClass: 'bg-variant-manual-mark',   textClass: 'text-variant-manual-ink dark:text-variant-manual-ink-dark' },
};

export const TARGET_TYPE_META = {
  Identity:  { label: 'Identity',  badgeClass: 'bg-target-identity-soft text-target-identity-ink border-target-identity-edge dark:bg-target-identity-soft-dark/30 dark:text-target-identity-ink-dark dark:border-target-identity-edge-dark' },
  Resource:  { label: 'Resource',  badgeClass: 'bg-target-resource-soft text-target-resource-ink border-target-resource-edge dark:bg-target-resource-soft-dark/30 dark:text-target-resource-ink-dark dark:border-target-resource-edge-dark' },
  // Principal gets its own hue (sky) so it isn't visually identical to the Unknown fallback.
  Principal: { label: 'Principal', badgeClass: 'bg-target-principal-soft text-target-principal-ink border-target-principal-edge dark:bg-target-principal-soft-dark/30 dark:text-target-principal-ink-dark dark:border-target-principal-edge-dark' },
  System:    { label: 'System',    badgeClass: 'bg-target-system-soft text-target-system-ink border-target-system-edge dark:bg-target-system-soft-dark/30 dark:text-target-system-ink-dark dark:border-target-system-edge-dark' },
};

// The five context templates (phase B of the ontology, Catalog since
// migration 117) plus "Other" for a
// context whose contextCategory is null (a contextType the backfill did not
// know). Hues stay clear of the variant (blue/emerald/amber) and target-type
// (purple/orange/sky/yellow) metas so the three dimensions never look alike.
// `groupLabel` is the heading the tree selector groups roots under.
export const CATEGORY_META = {
  OrganizationalUnit: {
    label: 'Organisation', groupLabel: 'Organisation',
    description: 'A unit of the organisation: department, team, cost center, project.',
    badgeClass: 'bg-category-organisation-soft text-category-organisation-ink border-category-organisation-edge dark:bg-category-organisation-soft-dark/30 dark:text-category-organisation-ink-dark dark:border-category-organisation-edge-dark',
  },
  LogicalApplication: {
    label: 'Application', groupLabel: 'Applications',
    description: 'A logical application: the resources that together make up one system.',
    badgeClass: 'bg-category-application-soft text-category-application-ink border-category-application-edge dark:bg-category-application-soft-dark/30 dark:text-category-application-ink-dark dark:border-category-application-edge-dark',
  },
  Tag: {
    label: 'Tag', groupLabel: 'Tags',
    description: 'A label an analyst attaches to anything.',
    badgeClass: 'bg-category-tag-soft text-category-tag-ink border-category-tag-edge dark:bg-category-tag-soft-dark/30 dark:text-category-tag-ink-dark dark:border-category-tag-edge-dark',
  },
  Segment: {
    label: 'Segment', groupLabel: 'Segments',
    description: 'A slice of the data: a location, a type, a system membership.',
    badgeClass: 'bg-category-segment-soft text-category-segment-ink border-category-segment-edge dark:bg-category-segment-soft-dark/30 dark:text-category-segment-ink-dark dark:border-category-segment-edge-dark',
  },
  Catalog: {
    label: 'Role portfolio', groupLabel: 'Role portfolios',
    description: 'A set of business roles that its owners answer for, as the governance source groups them (an Entra ID access package catalog).',
    badgeClass: 'bg-category-catalog-soft text-category-catalog-ink border-category-catalog-edge dark:bg-category-catalog-soft-dark/30 dark:text-category-catalog-ink-dark dark:border-category-catalog-edge-dark',
  },
};

// Grouping order in the tree selector: the templates, then Other. Role portfolios sit
// next to Applications: one groups business roles, the other technical resources.
export const CATEGORY_ORDER = ['OrganizationalUnit', 'LogicalApplication', 'Catalog', 'Tag', 'Segment', 'Other'];

// The kind of member a context holds, in the words the template screens use:
// people (identities), accounts (principals), resources. A unit exists as one
// context per kind, so these are also the variants of a unit, in this order.
export const MEMBER_KINDS = ['Identity', 'Principal', 'Resource'];
const MEMBER_KIND_LABELS = { Identity: 'People', Principal: 'Accounts', Resource: 'Resources', System: 'Systems' };

export function memberKindLabel(targetType) {
  return MEMBER_KIND_LABELS[targetType] || 'Members';
}

// The kind of member as a lower-case noun for running text, singular for a
// count of 1: "1 person", "12 people", "Search accounts to add". Never built
// from the targetType itself ("identitys" was).
const MEMBER_KIND_NOUNS = {
  Identity: ['person', 'people'],
  Principal: ['account', 'accounts'],
  Resource: ['resource', 'resources'],
  System: ['system', 'systems'],
};

export function memberKindNoun(targetType, count = 2) {
  const [one, many] = MEMBER_KIND_NOUNS[targetType] || ['member', 'members'];
  return count === 1 ? one : many;
}

// How each kind of member is drawn wherever a unit shows its kinds — the tree's
// counts, "This unit as" — with the icon and colour the access graph gives a
// person, an account and a resource (accessGraphPresentation.js nodeLook), so a
// kind looks the same in the tree, on the page and in the graph. Icon paths are
// 24×24 outlines stroked with currentColor.
export const MEMBER_KIND_LOOK = {
  Identity: {
    icon: 'M3 6h18v12H3zM8.5 12.5a2 2 0 100-4 2 2 0 000 4zM5.5 16a3 3 0 016 0M14 10h4M14 13h4',
    chip: 'bg-kind-identity-strong text-on-accent dark:bg-kind-identity-soft dark:text-kind-identity-strong',
    text: 'text-kind-identity-strong dark:text-kind-identity-soft',
  },
  Principal: {
    icon: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 20a8 8 0 0116 0',
    chip: 'bg-kind-principal-soft text-kind-principal-ink dark:bg-kind-principal-fill-dark/40 dark:text-kind-principal-ink-dark',
    text: 'text-kind-principal-ink dark:text-kind-principal-ink-dark',
  },
  Resource: {
    icon: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5',
    chip: 'bg-kind-resource-soft text-kind-resource-ink dark:bg-kind-resource-fill-dark dark:text-kind-resource-chip-ink-dark',
    text: 'text-kind-resource-ink dark:text-kind-resource-ink-dark',
  },
};

export const memberKindLook = (targetType) => MEMBER_KIND_LOOK[targetType] || MEMBER_KIND_LOOK.Resource;

// ─── Context type in words ──────────────────────────────────────────────
// The stored contextType is a code (ManagerHierarchy, ADMINISTRATIVEUNIT…).
// Known codes get a written label; anything else is split into Title Case
// words. Matching ignores case, spaces, dashes and underscores. A code that
// names no kind of unit (Manual) gives '' — nothing to say.
const CONTEXT_TYPE_LABELS = {
  department: 'Department',
  team: 'Team',
  managerhierarchy: 'Manager hierarchy',
  administrativeunit: 'Administrative unit',
  orphanedaccounts: 'Orphaned accounts',
  orgunit: 'Organisational unit',
  organisationalunit: 'Organisational unit',
  organizationalunit: 'Organisational unit',
  costcenter: 'Cost center',
  businessunit: 'Business unit',
  businessprocess: 'Business process',
  logicalapplication: 'Application',
  principaltype: 'Account type',
  resourcetype: 'Resource type',
  manual: '',
};

function titleCaseWords(code) {
  return String(code)
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .trim()
    .split(/\s+/)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

export function contextTypeLabel(contextType) {
  if (!contextType) return '';
  const key = String(contextType).toLowerCase().replace(/[^a-z0-9]/g, '');
  return key in CONTEXT_TYPE_LABELS ? CONTEXT_TYPE_LABELS[key] : titleCaseWords(contextType);
}

// ─── Where a context comes from, in words ───────────────────────────────
// The rules that derive contexts (sourceAlgorithmName), described by what they
// read. `withSystem` adds "in <system>" where the system matters to the
// sentence. A rule not listed here is named by its display name.
const RULE_PHRASES = {
  'department-from-principal': { text: 'the department field on each account' },
  department: { text: 'the department field on each person' },
  'manager-hierarchy': { text: 'who reports to whom', withSystem: true },
  'ad-ou-from-dn': { text: 'the directory folder each account sits in', withSystem: true },
  'orphaned-accounts': { text: 'the accounts no person is linked to', withSystem: true },
  'resource-cluster': { text: 'resources held by the same people' },
  'principal-type-tree': { text: 'the type of each account' },
  'resource-type-tree': { text: 'the type of each resource' },
  'entra-group-category-tree': { text: 'the kind of each group', withSystem: true },
  'system-membership-principals': { text: 'the system each account belongs to' },
  'system-membership-resources': { text: 'the system each resource belongs to' },
  'context-recipe': { text: 'a set of search terms' },
};

// What a derived context was derived from: "who reports to whom in Contoso
// EntraID", or 'the rule "K-Means"' for a rule without a phrase.
export function ruleSourcePhrase(attrs) {
  const rule = RULE_PHRASES[attrs?.sourceAlgorithmName];
  const system = attrs?.scopeSystemName;
  if (rule) return rule.withSystem && system ? `${rule.text} in ${system}` : rule.text;
  const name = attrs?.sourceAlgorithmDisplayName || attrs?.sourceAlgorithmName;
  return name ? `the rule "${name}"` : 'a rule';
}

// What derived a context: the rule by the name it has under Admin, so a reader
// can tell which rule made it — "derived by the Department from Principal
// rule"; a rule without a display name is described by what it reads.
function derivedDescription(attrs) {
  const name = attrs.sourceAlgorithmDisplayName;
  return name ? `derived by the ${name} rule` : `derived from ${ruleSourcePhrase(attrs)}`;
}

// "imported from Fortigi Demo HR" / "derived by the … rule" / "created in
// Identity Atlas" — '' for a source we cannot name.
export function sourceDescription(attrs) {
  if (attrs?.variant === 'synced') return `imported from ${attrs.scopeSystemName || 'a connected system'}`;
  if (attrs?.variant === 'generated') return derivedDescription(attrs);
  if (attrs?.variant === 'manual') return 'created in Identity Atlas';
  return '';
}

// The one-line subtitle under a context's name: what it is and where it came
// from — "Department · imported from Fortigi Demo HR".
// The column a grouping of an uploaded list groups by ("Owning department"),
// or null for any other context (contexts/upload/levels.js on the API).
export function groupedByOf(attrs) {
  const g = attrs?.extendedAttributes?.groupedBy;
  return typeof g === 'string' && g.trim() ? g.trim() : null;
}

export function contextSubtitle(attrs) {
  const groupedBy = groupedByOf(attrs);
  const kind = groupedBy ? `group by ${groupedBy}` : contextTypeLabel(attrs?.contextType);
  const text = [kind, sourceDescription(attrs)].filter(Boolean).join(' · ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const OTHER_CATEGORY_META = {
  label: 'Other', groupLabel: 'Other',
  description: 'No template: the context type is not one of the four templates.',
  badgeClass: 'bg-category-other-soft text-category-other-ink border-category-other-edge dark:bg-category-other-soft-dark dark:text-category-other-ink-dark dark:border-category-other-edge-dark',
};

export function categoryMeta(c) {
  return CATEGORY_META[c] || OTHER_CATEGORY_META;
}

export function variantMeta(variant) {
  return VARIANT_META[variant] || { label: variant || 'Unknown', borderClass: 'border-variant-unknown-mark', dotClass: 'bg-variant-unknown-mark', textClass: 'text-variant-unknown-ink dark:text-variant-unknown-ink-dark' };
}

export function targetTypeMeta(t) {
  return TARGET_TYPE_META[t] || { label: t || 'Unknown', badgeClass: 'bg-target-unknown-soft text-target-unknown-ink border-target-unknown-edge dark:bg-target-unknown-soft-dark dark:text-target-unknown-ink-dark dark:border-target-unknown-edge-dark' };
}

// "Edited" treatment for a generated context an analyst has curated (renamed
// and/or re-parented). Generated nodes are normally emerald; once touched we
// tint them amber — the same hue as manual contexts — so "analyst has changed
// this" reads consistently across the tab. Returns null when there's nothing
// to mark (synced/manual nodes, or untouched generated nodes).
export function editedMeta(node) {
  if (!node || node.variant !== 'generated') return null;
  const renamed = !!node.userRenamed;
  const reparented = !!node.userReparented;
  if (!renamed && !reparented) return null;
  const parts = [];
  if (renamed) parts.push('renamed');
  if (reparented) parts.push('moved');
  return {
    label: 'Edited',
    title: `Analyst-curated (${parts.join(' + ')}) — kept when the plugin re-runs`,
    ringClass: 'ring-1 ring-edited-ring dark:ring-edited-ring-dark',
    badgeClass: 'bg-edited-soft text-edited-ink border-edited-edge dark:bg-edited-soft-dark/30 dark:text-edited-ink-dark dark:border-edited-edge-dark',
  };
}
