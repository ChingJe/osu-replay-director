import { describe, expect, it } from 'vitest';
import { PLACEHOLDER_TONES, placeholderTone } from '../src/style-pack/builtin/shared.ts';
import { textOf } from './style-pack-run-fixtures.ts';

describe('the tone of a stand-in profile picture', () => {
  it('is one of the tones, the same for the same name', () => {
    for (const name of ['', 'a', 'Sample Player', 'Ünï', '😀 emoji', 'x'.repeat(200)]) {
      expect(PLACEHOLDER_TONES).toContain(placeholderTone(name));
      expect(placeholderTone(name)).toBe(placeholderTone(name));
    }
  });

  it('is what the packs pick by the hash of the name', () => {
    const pick = `pick(mod(hash(name), ${PLACEHOLDER_TONES.length}), ${PLACEHOLDER_TONES.map((tone) => `'${tone}'`).join(', ')})`;
    for (const name of ['a', 'b', 'Sample Player', 'Ünï', '😀 emoji', 'x'.repeat(200)]) {
      expect(textOf(`{${pick}}`, { values: { name } })).toBe(placeholderTone(name));
    }
  });

  it('does not give every name the same tone', () => {
    const tones = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(placeholderTone));
    expect(tones.size).toBeGreaterThan(3);
  });
});
