// A grouping of an uploaded list ("Active › Quality Assurance") — the words of
// its page, pure. A grouping has no members of its own; its page lists the units
// under it (GET /api/contexts/:id/grouped-units).

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// "2 units · 14 people": how many units are under it and how many members they have.
export function groupSummary(units) {
  const members = units.reduce((n, u) => n + (u.members || 0), 0);
  return `${plural(units.length, 'unit', 'units')} · ${plural(members, 'member', 'members')}`;
}

// "Sara Jansen, Bas de Vries", or a dash when nobody is named yet.
export function namesLine(names) {
  return names?.length ? names.join(', ') : '—';
}

// "Project manager 1 · Test lead 2 · +3 more": the role names, most used first.
export function rolesLine(roles, max = 3) {
  if (!roles?.length) return '—';
  const shown = roles.slice(0, max).map(r => `${r.name} ${r.members}`);
  if (roles.length > max) shown.push(`+${roles.length - max} more`);
  return shown.join(' · ');
}
