import { describe, expect, it } from 'vitest';
import { isEnabled } from '../src/style-packs/evaluate.ts';

describe('enabledIf', () => {
  it('follows boolean parameters', () => {
    expect(isEnabled('var(--avatar)', { avatar: true })).toBe(true);
    expect(isEnabled('var(--avatar)', { avatar: false })).toBe(false);
    expect(isEnabled('not var(--avatar)', { avatar: false })).toBe(true);
  });

  it('compares and combines', () => {
    expect(isEnabled("var(--shape) == 'circle'", { shape: 'circle' })).toBe(true);
    expect(isEnabled("var(--shape) == 'circle'", { shape: 'square' })).toBe(false);
    expect(isEnabled('var(--a) and var(--size) > 50', { a: true, size: 60 })).toBe(true);
    expect(isEnabled('var(--a) and var(--size) > 50', { a: true, size: 40 })).toBe(false);
    expect(isEnabled('var(--a) or var(--b)', { a: false, b: true })).toBe(true);
    expect(isEnabled('var(--a) ? var(--b) : true', { a: true, b: false })).toBe(false);
    expect(isEnabled('max(var(--x), 3) - 1 >= 4', { x: 5 })).toBe(true);
    expect(isEnabled('clamp(var(--x), 0, 1) == 1', { x: 9 })).toBe(true);
  });

  it('leaves the row available when it cannot be told', () => {
    expect(isEnabled('hp > 0.5', {})).toBe(true);
    expect(isEnabled('1 +', {})).toBe(true);
    expect(isEnabled('var(--missing)', {})).toBe(true);
    expect(isEnabled('constructor(1)', {})).toBe(true);
    expect(isEnabled('var(--constructor) and false', {})).toBe(false);
  });

  it('never divides by zero or overflows into a value', () => {
    expect(isEnabled('1 / 0 == null', {})).toBe(true);
    expect(isEnabled('var(--x) * var(--x) * 1 < 5', { x: 1e200 })).toBe(true);
  });
});
