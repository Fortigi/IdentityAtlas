// The form-control recipe: one skin for every input, textarea and select.
import { describe, it, expect } from 'vitest';
import { INPUT_SIZES, inputClass, isInputSize } from '@ui/components/ui/inputStyles';

describe('inputClass', () => {
  it('paints every size on the surface, text and border tokens', () => {
    for (const size of Object.keys(INPUT_SIZES)) {
      const cls = inputClass(size);
      expect(cls, size).toContain(INPUT_SIZES[size]);
      expect(cls, size).toMatch(/\bbg-surface\b/);
      expect(cls, size).toMatch(/\btext-text\b/);
      expect(cls, size).toMatch(/\bborder-border\b/);
    }
  });

  it('defaults to md, and falls back to md for an unknown size', () => {
    expect(inputClass()).toBe(inputClass('md'));
    expect(inputClass('huge')).toBe(inputClass('md'));
  });

  it('paints a rejected value with the danger border instead of the plain one', () => {
    const cls = inputClass('sm', '', true);
    expect(cls).toMatch(/\bborder-danger\b/);
    expect(cls).not.toMatch(/\bborder-border\b/);
  });

  it('appends layout extras, and adds no trailing space without them', () => {
    expect(inputClass('lg', 'w-full')).toMatch(/ w-full$/);
    expect(inputClass('lg')).not.toMatch(/\s$/);
  });

  it('names no raw palette tier', () => {
    for (const size of Object.keys(INPUT_SIZES)) {
      expect(inputClass(size, '', true)).not.toMatch(/\b(?:bg|text|border|placeholder:text)-(?:gray|blue|red|green|amber|slate)-\d{2,3}\b/);
    }
  });
});

describe('isInputSize', () => {
  it('knows the four sizes and nothing else', () => {
    for (const size of ['xs', 'sm', 'md', 'lg']) expect(isInputSize(size), size).toBe(true);
    for (const size of ['huge', undefined, 'toString']) expect(isInputSize(size), String(size)).toBe(false);
  });
});
