/**
 * A text's `bleed`: room kept round its glyphs for the shadow's blur. It changes what the text is
 * drawn on, not where it is or how large its box is.
 */
import { describe, expect, it } from 'vitest';
import { STYLE_PACK_LIMITS } from '../src/styles/style-pack-limits.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { frameOf, only, packWith } from './style-pack-run-fixtures.ts';

const text = (extra: Record<string, unknown>) =>
  only(frameOf(packWith({ root: [{ type: 'text', text: 'Hello', size: 20, ...extra }] })), 'text');

function errorsOf(extra: Record<string, unknown>): string[] {
  const result = validateStylePack(
    { ...minimalPack(), root: [{ type: 'text', text: 'Hello', size: 20, ...extra }] },
    ['style.json'],
  );
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

describe('the bleed of a text', () => {
  it('is left out of the frame when there is none, and carried when there is', () => {
    expect(text({}).bleed).toBeUndefined();
    expect(text({ bleed: 0 }).bleed).toBeUndefined();
    expect(text({ bleed: 12 }).bleed).toBe(12);
  });

  it('does not move the text or change its box', () => {
    const plain = text({ x: 10, y: 20, width: 100, height: 30 });
    const bled = text({ x: 10, y: 20, width: 100, height: 30, bleed: 12 });
    expect({ ...bled, bleed: undefined }).toEqual({ ...plain, bleed: undefined });
  });

  it('can be an expression, held to the most the format allows', () => {
    expect(text({ bleed: '3 + 4' }).bleed).toBe(7);
    expect(text({ bleed: '70' }).bleed).toBe(STYLE_PACK_LIMITS.textBleed);
  });

  it('is refused outside 0 to the limit', () => {
    expect(errorsOf({ bleed: 12 })).toEqual([]);
    expect(errorsOf({ bleed: -1 })).toEqual([expect.stringContaining('bleed')]);
    expect(errorsOf({ bleed: STYLE_PACK_LIMITS.textBleed + 1 })).toEqual([
      expect.stringContaining('bleed'),
    ]);
  });
});
