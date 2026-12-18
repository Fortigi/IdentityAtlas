// The choices of the matrix's "as role" picker (ContextRolePicker.jsx), pure.

/**
 * The role names to offer: the context's, labelled with how many members have
 * each ("Project manager (20)"), plus a role the condition already names that
 * the context no longer has, so a saved matrix still shows what it filters on.
 * Empty when there is nothing to choose from.
 */
export function rolePickerOptions(roleNames, value) {
  const listed = (Array.isArray(roleNames) ? roleNames : [])
    .filter(r => typeof r?.name === 'string' && r.name)
    .map(r => ({ name: r.name, label: `${r.name} (${r.members ?? 0})` }));
  const kept = (Array.isArray(value) ? value : [])
    .filter(name => typeof name === 'string' && name && !listed.some(o => o.name === name))
    .map(name => ({ name, label: `${name} (none now)` }));
  return [...listed, ...kept];
}
