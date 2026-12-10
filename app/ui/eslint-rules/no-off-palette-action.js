// ESLint rule: no-off-palette-action
//
// Flags a class string that paints a solid fill in a colour other than the
// interactive blue with white text on it — the shape of an action button
// (`bg-indigo-600 text-white`, `bg-green-600 text-white`). The Style Guide
// (docs/contributing/style-guide.md § 1) gives clicking ONE colour: blue
// (`bg-blue-600 hover:bg-blue-700 dark:bg-blue-700 dark:hover:bg-blue-600`).
// Green is the brand and the "success" status; indigo / emerald / teal / violet
// are not part of the palette at all. Red stays allowed (a destructive action),
// and so does amber (a warning).
//
// Every string literal and template-literal part in the file is checked, not
// only className attributes, because buttons are usually styled through a
// constant (`const SAVE_CLS = '…'`). Variant-prefixed tokens (`hover:`,
// `dark:`) are ignored: the plain light-mode fill is what decides the colour.
//
// A solid off-palette fill that encodes a STATUS rather than an action (a
// "covered" glyph in a grid cell) is suppressed on that line with
// `// eslint-disable-next-line local/no-off-palette-action -- <why>`.
//
// tools/crawlers/ lies outside the app/ui ESLint base path, so the crawler
// wizards are scanned with the same finder by a vitest guard
// (src/__tests__/design-system-eslint-rules.test.js).

const OFF_PALETTE = new Set(['indigo', 'emerald', 'green', 'teal', 'lime', 'violet', 'purple', 'cyan', 'sky']);

const SOLID_FILL = /^bg-([a-z]+)-([5-9]00)$/;

/** The off-palette solid fills a white-text class string paints, e.g. ['bg-indigo-600']. */
export function findOffPaletteFills(str) {
  const tokens = str.split(/\s+/).filter(Boolean);
  if (!tokens.includes('text-white')) return [];
  return tokens.filter(token => {
    const m = SOLID_FILL.exec(token);
    return m !== null && OFF_PALETTE.has(m[1]);
  });
}

function check(node, value, context) {
  for (const cls of findOffPaletteFills(value)) {
    context.report({ node, messageId: 'offPalette', data: { cls } });
  }
}

export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Action buttons use the interactive blue, not indigo / green / emerald / other accent fills.',
      url: 'docs/contributing/style-guide.md',
    },
    schema: [],
    messages: {
      offPalette:
        '"{{cls}}" with white text is an action button in a colour outside the palette. ' +
        'Use the blue primary (bg-blue-600 hover:bg-blue-700 dark:bg-blue-700 dark:hover:bg-blue-600), ' +
        'e.g. WIZARD_NEXT_CLS from @ui/components/crawler/wizardFields.',
    },
  },

  create(context) {
    return {
      Literal(node) {
        if (typeof node.value === 'string') check(node, node.value, context);
      },
      TemplateElement(node) {
        check(node, node.value.cooked || '', context);
      },
    };
  },
};
