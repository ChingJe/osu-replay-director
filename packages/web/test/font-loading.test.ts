/**
 * Loading the fonts before anything is drawn: Inter, and every face the page declares of the
 * other shipped fonts, each weight and each subset, so that no frame is drawn in a fallback.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadHudFont } from '../src/render/hud/font.ts';

/** A declared face that records whether it was loaded. */
class FakeFace {
  loaded = false;
  readonly family: string;
  readonly unicodeRange: string;

  constructor(family: string, _source = '', _descriptors: unknown = {}, unicodeRange = 'U+0-FF') {
    this.family = family;
    this.unicodeRange = unicodeRange;
  }

  async load(): Promise<this> {
    this.loaded = true;
    return this;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadHudFont', () => {
  it('loads every face of the shipped fonts, the Latin Extended subsets too', async () => {
    const declared = [
      new FakeFace('"Saira Semi Condensed"', '', {}, 'U+0000-00FF'),
      new FakeFace('"Saira Semi Condensed"', '', {}, 'U+0100-024F'),
      new FakeFace('Outfit', '', {}, 'U+0100-024F'),
      new FakeFace('Some Other Font'),
    ];
    const set = new Set<FakeFace>(declared);
    vi.stubGlobal('FontFace', FakeFace);
    vi.stubGlobal('document', { fonts: set });
    await loadHudFont();
    expect(declared.map((face) => face.loaded)).toEqual([true, true, true, false]);
    // Inter, made by the loader, is added and loaded.
    const inter = [...set].find((face) => face.family === 'Inter');
    expect(inter?.loaded).toBe(true);
  });

  it('loads the faces of Nunito and of Newsreader, upright and italic', async () => {
    const declared = [
      new FakeFace('Nunito'),
      new FakeFace('Newsreader'),
      new FakeFace('Newsreader', '', { style: 'italic' }),
      new FakeFace('Thumbnail Rounded'),
    ];
    vi.stubGlobal('FontFace', FakeFace);
    vi.stubGlobal('document', { fonts: new Set<FakeFace>(declared) });
    // The loader loads once per module: take a fresh one.
    vi.resetModules();
    await (await import('../src/render/hud/font.ts')).loadHudFont();
    expect(declared.map((face) => face.loaded)).toEqual([true, true, true, false]);
  });
});
