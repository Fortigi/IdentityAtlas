// Helpers for LinkedColumns.jsx (the report builder's linked-field picker).

/** The chosen columns that live only in a linked group, with their full label. */
export function chosenLinkedColumns(groups, chosen, flatKeys) {
  const flat = new Set(flatKeys);
  const out = [];
  for (const g of groups || []) {
    for (const c of g.columns) {
      if (chosen.includes(c.key) && !flat.has(c.key)) out.push({ key: c.key, label: `${g.label} › ${c.label}` });
    }
  }
  return out;
}
