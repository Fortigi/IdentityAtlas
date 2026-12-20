// "in <application>" under a matrix row's name: the resource the row belongs
// to (an app role's or permission's application, the group an ownership row
// is the owners of), from the `resourceParents` sidecar (#1783). When two
// different parents share a name the server adds a short distinguisher (the
// start of the appId), so prod and non-prod read differently. Renders nothing
// for a row without a parent.

import EntityLink from '@ui/components/EntityLink';
import { parentTitle } from './rowParent.helpers';

export default function RowParentLabel({ parents, onOpenDetail }) {
  if (!parents?.length) return null;
  const [first] = parents;
  const more = parents.length - 1;
  return (
    <div className="truncate text-3xs font-normal text-text-muted" title={parentTitle(parents)} data-row-parent>
      in{' '}
      <EntityLink
        kind="resource"
        id={first.id}
        label={first.displayName}
        accessible={first.accessible}
        onOpenDetail={onOpenDetail}
        className="font-medium text-info hover:underline"
      />
      {first.distinguisher && <span className="font-mono">{` · ${first.distinguisher}`}</span>}
      {more > 0 && <span>{` +${more}`}</span>}
    </div>
  );
}
