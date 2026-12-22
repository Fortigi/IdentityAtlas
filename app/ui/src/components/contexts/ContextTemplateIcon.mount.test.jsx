// @vitest-environment jsdom
// The template glyph. WHICH glyph a template gets is one `iconName` in the
// classification registry; this file holds the geometry per name. The
// completeness case below is what makes an unresolvable name fail CI instead of
// drawing the neutral "Other" glyph on a real template — a silent regression
// nobody would notice from a screenshot of a tree that happens to be empty.
import { describe, it, expect } from 'vitest';
import { renderWithProviders as render, screen } from '@ui/test-utils/renderWithProviders';
import ContextTemplateIcon from './ContextTemplateIcon';
import { CATEGORY_ICON_PATHS as ICON_PATHS, OTHER_ICON_NAME, categoryIconName } from '@ui/utils/contextStyles';
import { CLASSIFICATION_CATEGORIES } from '@ui/utils/contextClassification';

const iconOf = (category) => {
  const { container } = render(<ContextTemplateIcon category={category} />);
  return container.querySelector('svg');
};

describe('the icon name → glyph map', () => {
  it('has a glyph for every name the registry uses', () => {
    for (const c of CLASSIFICATION_CATEGORIES) {
      expect(ICON_PATHS[c.iconName], `the "${c.key}" template names the icon "${c.iconName}", which has no path in CATEGORY_ICON_PATHS (utils/contextStyles.js)`)
        .toMatch(/^[Mm]/);
    }
  });

  it('holds no glyph nothing names — besides the neutral default', () => {
    const used = new Set([...CLASSIFICATION_CATEGORIES.map(c => c.iconName), OTHER_ICON_NAME]);
    expect(Object.keys(ICON_PATHS).filter(name => !used.has(name))).toEqual([]);
  });

  it('draws each template with a different shape, never a different hue', () => {
    const drawn = CLASSIFICATION_CATEGORIES.map(c => ICON_PATHS[c.iconName]);
    expect(new Set(drawn).size).toBe(drawn.length);
    expect(iconOf('Catalog').getAttribute('stroke')).toBe('currentColor');
    expect(iconOf('Catalog').getAttribute('fill')).toBe('none');
  });
});

describe('categoryIconName', () => {
  it('names the glyph of a stored template', () => {
    expect(categoryIconName('OrganizationalUnit')).toBe('building');
    expect(categoryIconName('Catalog')).toBe('book');
  });

  it('names nothing for a context the registry does not place', () => {
    expect(categoryIconName('Other')).toBeNull();
    expect(categoryIconName(null)).toBeNull();
    expect(categoryIconName('Gadget')).toBeNull();
  });
});

describe('ContextTemplateIcon', () => {
  it('marks itself with the template it drew', () => {
    for (const c of CLASSIFICATION_CATEGORIES) {
      expect(iconOf(c.key).getAttribute('data-template'), c.key).toBe(c.key);
      expect(iconOf(c.key).querySelector('path').getAttribute('d')).toBe(ICON_PATHS[c.iconName]);
    }
  });

  it('falls back to the neutral sheets glyph, marked Other, for anything else', () => {
    for (const category of [null, undefined, 'Other', 'Gadget']) {
      const svg = iconOf(category);
      expect(svg.getAttribute('data-template')).toBe('Other');
      expect(svg.querySelector('path').getAttribute('d')).toBe(ICON_PATHS[OTHER_ICON_NAME]);
    }
  });

  it('takes layout classes and hides itself from the accessibility tree', () => {
    render(<ContextTemplateIcon category="Tag" className="w-6 h-6" />);
    const svg = document.querySelector('svg[data-template="Tag"]');
    expect(svg).toHaveClass('w-6', 'h-6');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('img')).toBeNull();
  });
});
