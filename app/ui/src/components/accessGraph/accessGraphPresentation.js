// Access graph — how each relation and each kind of node is drawn.
//
// REL_STYLES' keys are the API's relation vocabulary (app/api/src/accessGraph/
// edges.js REL). The UI cannot import the API, so
// app/api/src/accessGraph/relStyles.guard.test.js fails when the two disagree.

import { friendlyLabel } from '@ui/utils/formatters';
import { CATEGORY_META } from '@ui/utils/contextStyles';

export const REL_STYLES = {
  direct:   { label: 'Direct',     light: '#475569', dark: '#94a3b8', dash: 'none' },
  governed: { label: 'Governed',   light: '#1d4ed8', dark: '#60a5fa', dash: 'none' },
  eligible: { label: 'Eligible',   light: '#b45309', dark: '#fbbf24', dash: '6 5' },
  contains: { label: 'Contains',   light: '#7e22ce', dark: '#c084fc', dash: '1 5' },
  partOf:   { label: 'Part of',    light: '#7e22ce', dark: '#c084fc', dash: '1 5' },
  grants:   { label: 'Grants',     light: '#0369a1', dark: '#38bdf8', dash: '8 4' },
  owner:    { label: 'Owner',      light: '#0f766e', dark: '#2dd4bf', dash: '10 4 2 4' },
  account:  { label: 'Account of', light: '#64748b', dark: '#94a3b8', dash: 'none' },
  // Where the centre belongs rather than what it gets (drawn from the centre only).
  inContext: { label: 'In context', light: '#4d7c0f', dark: '#a3e635', dash: '2 4', belongs: true },
  manager:   { label: 'Reports to', light: '#be185d', dark: '#f472b6', dash: '6 3 1 3', belongs: true },
  // Who answers for a context (drawn into a context at the centre).
  accountable: { label: 'Accountable', light: '#9a3412', dark: '#fdba74', dash: 'none' },
  responsible: { label: 'Responsible', light: '#a16207', dark: '#fde047', dash: '4 3' },
  // One account kept in two directories (AD and its Entra copy), or a group provisioned into another system.
  synced: { label: 'Synced copy', light: '#2563eb', dark: '#93c5fd', dash: '3 3' },
  // One unit held as two kinds of member (a project's people and its resources).
  same: { label: 'Same unit', light: '#4d7c0f', dark: '#a3e635', dash: '3 3' },
  // The system an account or resource lives in (the Systems toggle).
  inSystem: { label: 'In system', light: '#0e7490', dark: '#67e8f9', dash: '2 3' },
};
const UNKNOWN_REL = { label: 'Related', light: '#64748b', dark: '#94a3b8', dash: 'none' };
export const relStyle = (rel) => REL_STYLES[rel] || UNKNOWN_REL;

// The words for one edge in a path: "Direct", "Contains", "Has account".
export function relText(rel) {
  return rel === 'account' ? 'Has account' : relStyle(rel).label;
}

// The words for one drawn line: a synced pair says where the account is synced
// from ("Synced from Active Directory"); every other line says its relation.
export function edgeText(e, byKey) {
  if (e.rel !== 'synced' || !e.source) return relText(e.rel);
  const system = byKey?.get(e.source)?.system;
  return system ? `Synced from ${system}` : relText(e.rel);
}

// The corner badge of either half of a synced pair.
export const SYNC_ROLE_TEXT = { source: 'Source', copy: 'Synced copy' };

// Icon paths (24×24, heroicons-outline style, stroked with currentColor).
const ICONS = {
  account: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 20a8 8 0 0116 0',
  service: 'M7 7h10v10H7zM10 10h4v4h-4zM9 4v3M15 4v3M9 17v3M15 17v3M4 9h3M4 15h3M17 9h3M17 15h3',
  mailbox: 'M4 6h16v12H4zM4 7l8 6 8-6',
  machine: 'M4 5h16v10H4zM9 19h6M12 15v4',
  person: 'M3 6h18v12H3zM8.5 12.5a2 2 0 100-4 2 2 0 000 4zM5.5 16a3 3 0 016 0M14 10h4M14 13h4',
  group: 'M9 11a3 3 0 100-6 3 3 0 000 6zM3 19a6 6 0 0112 0M16 5.2a3 3 0 010 5.6M17 14a6 6 0 014 5',
  role: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
  key: 'M15 8a3 3 0 11-6 0 3 3 0 016 0zM12 11v9M12 16h3M12 19h2',
  app: 'M4 5h16v14H4zM4 9h16',
  shield: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z',
  cloud: 'M7 18a4 4 0 01-.5-7.97A6 6 0 0118 9.5 4.25 4.25 0 0117.5 18z',
  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5',
  stack: 'M4 8l8-4 8 4-8 4zM4 12l8 4 8-4M4 16l8 4 8-4',
  folder: 'M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z',
  database: 'M4 6c0-1.1 3.6-2 8-2s8 .9 8 2-3.6 2-8 2-8-.9-8-2zM4 6v12c0 1.1 3.6 2 8 2s8-.9 8-2V6M4 12c0 1.1 3.6 2 8 2s8-.9 8-2',
};

// Tailwind chip colours per family; every pair passes AA in both themes.
const CHIPS = {
  blue:   'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  indigo: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300',
  navy:   'bg-blue-900 text-white dark:bg-blue-200 dark:text-blue-900',
  teal:   'bg-teal-100 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300',
  amber:  'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  purple: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  orange: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
  slate:  'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
  gray:   'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200',
  lime:   'bg-lime-100 text-lime-800 dark:bg-lime-900/40 dark:text-lime-300',
  cyan:   'bg-cyan-100 text-cyan-800 dark:bg-cyan-900/40 dark:text-cyan-300',
};

const NON_HUMAN = new Set(['ServicePrincipal', 'ManagedIdentity', 'WorkloadIdentity', 'AIAgent']);
export const isNonHumanAccount = (node) => node?.kind === 'principal' && NON_HUMAN.has(node.type);

function principalLook(type) {
  if (NON_HUMAN.has(type)) return { icon: ICONS.service, chip: CHIPS.indigo };
  if (type === 'SharedMailbox') return { icon: ICONS.mailbox, chip: CHIPS.blue };
  if (type === 'MachineAccount') return { icon: ICONS.machine, chip: CHIPS.slate };
  return { icon: ICONS.account, chip: CHIPS.blue };
}

// resourceType is an open vocabulary: match on the families we know, grey cube otherwise.
function resourceLook(type = '') {
  if (type === 'Group') return { icon: ICONS.group, chip: CHIPS.teal };
  if (type === 'BusinessRole') return { icon: ICONS.role, chip: CHIPS.amber };
  if (/Role$|Permission$/.test(type) && type !== 'EntraDirectoryRole' && !/^Azure/.test(type)) return { icon: ICONS.key, chip: CHIPS.purple };
  if (/^(Application|AppRegistration)$/.test(type)) return { icon: ICONS.app, chip: CHIPS.purple };
  if (type === 'EntraDirectoryRole') return { icon: ICONS.shield, chip: CHIPS.orange };
  if (/^Azure/.test(type)) return { icon: ICONS.cloud, chip: CHIPS.slate };
  return { icon: ICONS.cube, chip: CHIPS.gray };
}

// What a context's members are, from its targetType: the word under its name
// and the small badge on its folder, in the look the members themselves have in
// the graph. A unit held as people and as resources (a project) is two contexts
// with one name; this is how the two read apart.
const HOLDS = {
  Identity: { word: 'people', look: { icon: ICONS.person, chip: CHIPS.navy } },
  Principal: { word: 'accounts', look: { icon: ICONS.account, chip: CHIPS.blue } },
  Resource: { word: 'resources', look: { icon: ICONS.cube, chip: CHIPS.gray } },
};
export const holdsOf = (node) => (node?.kind === 'context' ? HOLDS[node.holds] ?? null : null);

// The words under a node's name: its kind, and the system when it is not obvious.
export function typeLabel(node) {
  if (node.kind === 'identity') return 'Person';
  // A system says what kind it is, as the Systems page shows it: "System · EntraID".
  if (node.kind === 'system') return node.type ? `System · ${node.type}` : 'System';
  if (node.kind === 'cluster') return CLUSTER_NOUNS[node.memberKind]?.title ?? 'Resources';
  // A catalog is a Role portfolio in the app, whatever the source calls it
  // (AccessPackageCatalog). Other contexts keep their type: "Department" or
  // "Manager Hierarchy" says more than their template.
  if (node.kind === 'context') return contextLabel(node);
  if (node.kind === 'principal' && (!node.type || node.type === 'User')) return 'Account';
  return friendlyLabel(node.type || 'Resource');
}

// "Org Unit · people": a context's type, and what its members are.
function contextLabel(node) {
  const kind = node.category === 'Catalog' ? CATEGORY_META.Catalog.label : friendlyLabel(node.type || 'Context');
  const holds = holdsOf(node);
  return holds ? `${kind} · ${holds.word}` : kind;
}

/** Icon path, chip classes and type label for a node. */
export function nodeLook(node) {
  let look;
  if (node.kind === 'identity') look = { icon: ICONS.person, chip: CHIPS.navy };
  else if (node.kind === 'cluster') look = { icon: ICONS.stack, chip: CHIPS.gray };
  else if (node.kind === 'context') look = { icon: ICONS.folder, chip: CHIPS.lime };
  else if (node.kind === 'system') look = { icon: ICONS.database, chip: CHIPS.cyan };
  else if (node.kind === 'principal') look = principalLook(node.type);
  else look = resourceLook(node.type);
  return { ...look, type: typeLabel(node) };
}

// A cluster's name: "111 accounts", or "108 more accounts" once a few are shown.
const CLUSTER_NOUNS = {
  principal: { title: 'Accounts', noun: 'accounts' },
  identity: { title: 'Persons', noun: 'persons' },
  context: { title: 'Contexts', noun: 'contexts' },
  resource: { title: 'Resources', noun: 'resources' },
};
// A stacked card of who reports to the centre: "12 direct reports".
const isReports = (c) => c.rel === 'manager' && c.side === 'up';
export function clusterLabel(node) {
  const noun = isReports(node) ? 'direct reports' : (CLUSTER_NOUNS[node.memberKind]?.noun ?? 'resources');
  return node.opened ? `${node.count} more ${noun}` : `${node.count} ${noun}`;
}

// The captions over each part of the graph, by the layout's caption keys. A
// context at the centre has four parts around it; anything else has who ends up
// with it and what it gives (and where it belongs, once a context is drawn).
export function sideCaptions(focus, edges) {
  if (focus.startsWith('context:')) return { top: 'WHO ANSWERS FOR IT', left: 'WHERE IT SITS', right: 'MEMBERS', bottom: 'SUB-UNITS' };
  const belongs = edges.some(e => relStyle(e.rel).belongs && e.from === focus);
  // The left holds who ends up with the centre and, for an account or a person,
  // who reports to it (a Reports to line into the centre).
  const reports = edges.some(e => e.rel === 'manager' && e.to === focus);
  const holders = edges.some(e => e.rel !== 'manager' && e.to === focus);
  let up = 'WHO ENDS UP WITH IT';
  if (reports) up = holders ? 'WHO ENDS UP WITH IT · DIRECT REPORTS' : 'DIRECT REPORTS';
  return { up, down: belongs ? 'WHAT IT GIVES · WHERE IT BELONGS' : 'WHAT IT GIVES' };
}

// Which detail page a node opens: the kinds onOpenDetail takes.
export function detailTarget(node) {
  if (node.kind === 'principal') return 'user';
  if (node.kind === 'identity') return 'identity';
  if (node.kind === 'resource') return node.type === 'BusinessRole' ? 'access-package' : 'resource';
  if (node.kind === 'context') return 'context';
  return null;
}

// Whether the graph can be centred on a node: the kinds the API walks from.
export const canCentre = (node) => ['resource', 'principal', 'identity', 'context'].includes(node.kind);

// The API kind for a detail page's entityKind (a business role is a resource).
export const API_KIND = { resource: 'resource', 'access-package': 'resource', user: 'principal', identity: 'identity', context: 'context' };

// How the selected node is linked to the focus, in one line.
export function howLine(paths, side) {
  if (!paths.length) return 'Not linked to the centre in what is drawn';
  const shortest = paths[0];
  let how;
  const rel = shortest[0].rel;
  if (shortest.length === 1) how = side === 'down' && rel === 'direct' ? 'Given directly' : `${relText(rel)} — one step`;
  else how = `Indirect — ${shortest.length - 1} ${shortest.length === 2 ? 'step' : 'steps'} in between`;
  return paths.length > 1 ? `${how}, ${paths.length} paths` : how;
}

// The request for one graph: the API kind and id, and the view's options.
// Always both directions (who has it and what it gives), the API's default.
export function accessGraphUrl({ kind, id }, { depth, persons, systems = false }) {
  return `/api/access-graph/${kind}/${encodeURIComponent(id)}?depth=${depth}&persons=${persons}&systems=${systems}`;
}

// The full list behind a stacked card: its request, its title and its rows
// (the row shape ExpandedItemsList takes).
export function clusterListUrl({ anchor, side, rel, memberKind }) {
  const at = anchor.indexOf(':');
  const kind = memberKind ? `&kind=${memberKind}` : '';
  return `/api/access-graph/${anchor.slice(0, at)}/${encodeURIComponent(anchor.slice(at + 1))}/cluster?side=${side}&rel=${rel}${kind}`;
}

export function clusterListTitle({ side, rel }, anchorLabel) {
  const how = relStyle(rel).label;
  if (rel === 'inContext' && side === 'up') return `In ${anchorLabel}`;
  if (isReports({ side, rel })) return `Who reports to ${anchorLabel}`;
  return side === 'up' ? `Who has ${anchorLabel} — ${how}` : `What ${anchorLabel} gives — ${how}`;
}

export function clusterListItems(members) {
  return members.map(m => ({ key: m.key, label: m.label, kind: 'item', entityKind: detailTarget(m), entityId: m.id, resourceType: m.type, accessible: m.accessible }));
}
