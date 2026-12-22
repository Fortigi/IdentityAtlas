// A neutral icon per context template — a building for an organisational
// unit, a grid for an application, an open book for a catalog of business
// roles, a tag, a pie slice for a segment, stacked
// sheets for anything else. Drawn with currentColor (heroicons-outline
// geometry), so it follows the surrounding text in both themes: a template is
// told apart by shape, never by hue.
//
// WHICH glyph a template gets is the `iconName` of its entry in the one
// classification registry; the geometry each name stands for lives beside the
// rest of the Contexts tab's visual language (utils/contextStyles.js
// CATEGORY_ICON_PATHS), with a completeness test over the pair.

import { categoryIconName, CATEGORY_ICON_PATHS, OTHER_ICON_NAME } from '@ui/utils/contextStyles';

export default function ContextTemplateIcon({ category, className = 'w-4 h-4' }) {
  const iconName = categoryIconName(category);
  const d = CATEGORY_ICON_PATHS[iconName] || CATEGORY_ICON_PATHS[OTHER_ICON_NAME];
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" data-template={iconName ? category : 'Other'}>
      <path d={d} />
    </svg>
  );
}
