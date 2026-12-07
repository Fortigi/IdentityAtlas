// Tooltip text for a matrix row's parent label (RowParentLabel.jsx): every
// parent, with its full appId when it has one, one per line.
export function parentTitle(parents) {
  return (parents || [])
    .map((p) => (p.appId ? `${p.displayName} (app id ${p.appId})` : p.displayName))
    .join('\n');
}
