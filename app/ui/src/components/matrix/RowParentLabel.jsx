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
    <div className="truncate text-[10px] font-normal text-gray-600 dark:text-gray-400" title={parentTitle(parents)} data-row-parent>
      in{' '}
      <EntityLink
        kind="resource"
        id={first.id}
        label={first.displayName}
        accessible={first.accessible}
        onOpenDetail={onOpenDetail}
        className="font-medium text-blue-700 hover:underline dark:text-blue-300"
      />
      {first.distinguisher && <span className="font-mono">{` · ${first.distinguisher}`}</span>}
      {more > 0 && <span>{` +${more}`}</span>}
    </div>
  );
}
