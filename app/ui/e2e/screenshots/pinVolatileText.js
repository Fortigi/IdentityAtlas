// @ts-check
//
// Run-dependent text must not move the page (#1893).
//
// Painting over a date hides its glyphs but not its width. A table sizes its
// columns to their content, so "12/17/2026, 6:19:35 PM" and
// "12/18/2026, 7:31:43 AM" under the same mask still put the next column one
// pixel apart, and a baseline that passed in the evening failed the next
// morning with nothing changed. So before a screenshot the text itself is
// replaced by one fixed string: the box that gets masked is then the same size
// in every run.
//
// No Playwright import here: pinTextOf runs inside the page (Playwright sends
// its source), and src/__tests__/pinVolatileText.test.js runs it under jsdom.

/** Marks an element whose text was pinned, so the mask finds it afterwards. */
export const VOLATILE_ATTR = 'data-volatile-text';

/**
 * What every run-dependent text becomes. It is itself a date by shape, so a
 * pinned element still matches VOLATILE_TEXT.
 */
export const VOLATILE_PLACEHOLDER = '0000-00-00';

/**
 * Give each element the placeholder as its only text and mark it.
 *
 * The text nodes are changed in place rather than replaced: React keeps a
 * reference to the nodes it rendered, and a later update or removal of a node
 * that is no longer in the document would throw. The first text node with
 * content takes the placeholder and the others are emptied; child elements
 * stay where they are.
 *
 * Self-contained on purpose (no closure, no import): it is serialised and run
 * in the browser.
 *
 * @param {Element[]} elements
 * @param {{ attr: string, placeholder: string }} options
 */
export function pinTextOf(elements, { attr, placeholder }) {
  for (const el of elements) {
    const walker = el.ownerDocument.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */);
    let placed = false;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!(node.nodeValue || '').trim()) continue;
      node.nodeValue = placed ? '' : placeholder;
      placed = true;
    }
    el.setAttribute(attr, '');
  }
}
