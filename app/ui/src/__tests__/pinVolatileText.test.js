// @vitest-environment jsdom
//
// pinTextOf (e2e/screenshots/pinVolatileText.js) runs inside the page before a
// visual baseline is captured. It is the reason a date under a mask can no
// longer move a table column, so its behaviour is pinned here, where it runs
// without a browser or a stack.
import { describe, it, expect } from 'vitest';
import { VOLATILE_ATTR, VOLATILE_PLACEHOLDER, pinTextOf } from '../../e2e/screenshots/pinVolatileText.js';
import { VOLATILE_TEXT } from '../../e2e/screenshots/pageShots.js';

const options = { attr: 'data-pinned', placeholder: 'FIXED' };

function fragment(html) {
  const host = document.createElement('div');
  host.innerHTML = html;
  return host;
}

describe('pinTextOf', () => {
  it('gives two different dates the same text, and marks both', () => {
    const host = fragment('<table><tr><td>12/17/2026, 6:19:35 PM</td><td>12/18/2026, 11:31:43 AM</td><td>demo</td></tr></table>');
    const [evening, morning, type] = host.querySelectorAll('td');
    pinTextOf([evening, morning], options);
    expect(evening.textContent).toBe('FIXED');
    expect(morning.textContent).toBe('FIXED');
    expect(evening.hasAttribute('data-pinned')).toBe(true);
    expect(morning.hasAttribute('data-pinned')).toBe(true);
    // An element that was not handed in is left alone.
    expect(type.textContent).toBe('demo');
    expect(type.hasAttribute('data-pinned')).toBe(false);
  });

  it('changes the text nodes in place, so a renderer still holds live nodes', () => {
    const host = fragment('<span>12/17/2026</span>');
    const cell = host.querySelector('span');
    const node = cell.firstChild;
    pinTextOf([cell], options);
    expect(cell.firstChild).toBe(node);
    expect(node.parentNode).toBe(cell);
    expect(node.nodeValue).toBe('FIXED');
  });

  it('puts the placeholder in the first text with content and empties the rest, keeping the child elements', () => {
    const host = fragment('<p> <b>Last run</b> 3d ago, took <i>1m 20s</i></p>');
    const p = host.querySelector('p');
    const [b, i] = [p.querySelector('b'), p.querySelector('i')];
    pinTextOf([p], options);
    expect(b.textContent).toBe('FIXED');
    expect(i.textContent).toBe('');
    expect(p.textContent).toBe(' FIXED');
    expect(p.querySelector('b')).toBe(b);
    expect(p.querySelector('i')).toBe(i);
    // Only the element handed in is marked, not what is inside it.
    expect(p.hasAttribute('data-pinned')).toBe(true);
    expect(b.hasAttribute('data-pinned')).toBe(false);
  });

  it('is the same after a second pass', () => {
    const host = fragment('<div>v6.244.20261215.2026 <span>edge</span></div>');
    const cell = host.firstElementChild;
    pinTextOf([cell], options);
    const once = cell.innerHTML;
    pinTextOf([cell], options);
    expect(cell.innerHTML).toBe(once);
    expect(once).toBe('FIXED<span></span>');
  });

  it('marks an element without text and does nothing for an empty list', () => {
    const host = fragment('<span><img alt=""></span>');
    const cell = host.querySelector('span');
    pinTextOf([cell], options);
    expect(cell.innerHTML).toBe('<img alt="">');
    expect(cell.hasAttribute('data-pinned')).toBe(true);
    expect(() => pinTextOf([], options)).not.toThrow();
  });
});

describe('the placeholder', () => {
  it('still reads as run-dependent text, so a pinned element keeps matching the mask by shape', () => {
    expect(VOLATILE_TEXT.test(VOLATILE_PLACEHOLDER)).toBe(true);
  });

  it('is marked with a data attribute', () => {
    expect(VOLATILE_ATTR).toMatch(/^data-[a-z-]+$/);
  });
});
