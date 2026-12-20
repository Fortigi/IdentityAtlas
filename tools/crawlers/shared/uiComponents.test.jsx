// The shared UI components (app/ui/src/components/ui/, #1894) reach the crawler
// wizards through the existing `@ui/` alias — proven from here, where the
// wizards live, because nothing crawler-side may depend on a test under
// app/ui/.
//
// Like the wizards' own render smoke tests this uses renderToStaticMarkup: it
// catches an import or relocation mistake (a bad `@ui/` path, a component that
// moved without a shim), not interaction — that is covered by each component's
// mount test in app/ui.

import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';
import Button from '@ui/components/ui/Button';
import Badge from '@ui/components/ui/Badge';
import Card from '@ui/components/ui/Card';

describe('a crawler wizard can use the shared UI components', () => {
  it('renders a Button through the @ui/ alias', () => {
    const html = renderToStaticMarkup(h(Button, { variant: 'primary' }, 'Next'));
    expect(html).toContain('Next');
    expect(html).toContain('bg-primary');
    expect(html).toContain('type="button"');
  });

  it('renders the other components a wizard step reaches for', () => {
    expect(renderToStaticMarkup(h(Badge, { variant: 'success' }, 'Connected'))).toContain('Connected');
    expect(renderToStaticMarkup(h(Card, { title: 'Connection' }, 'Body'))).toContain('Connection');
  });
});
