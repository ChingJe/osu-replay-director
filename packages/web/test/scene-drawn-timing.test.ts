/**
 * What the inspector and the timeline say of a card against its style: the timing of the style a
 * scene is drawn in (the default when its pack is gone) and the words of the Length row.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { validateStylePack, CLASSIC_THEME } from '@ord/core';
import type { InstalledStylePack, StylePackManifest } from '@ord/core';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { drawnSceneTiming, lengthText } from '../src/scenes/drawn-timing.ts';

afterEach(() => setInstalledPacks([]));

function pack(natural: number, settle: number): InstalledStylePack {
  const manifest = scenePackManifest('results', {
    natural,
    settle,
  }) as unknown as StylePackManifest;
  const result = validateStylePack(JSON.parse(JSON.stringify(manifest)), ['style.json']);
  if (!result.ok) throw new Error('the pack is not sound');
  return { sha256: 'd'.repeat(64), manifest, needs: result.pack.needs };
}

describe('drawnSceneTiming', () => {
  const card = {
    scene: 'results',
    styleId: 'example:results.plain',
    options: {},
    theme: CLASSIC_THEME,
  } as const;

  it('is the pack’s while it is installed, and the default style’s once it is gone', () => {
    setInstalledPacks([pack(5000, 2000)]);
    expect(drawnSceneTiming(card, {})).toMatchObject({ natural: 5000, settle: 2000 });
    setInstalledPacks([]);
    const fallback = drawnSceneTiming(card, {})!;
    expect(fallback.natural).not.toBe(5000);
    expect(fallback).toEqual(
      drawnSceneTiming(
        {
          scene: 'results',
          styleId: 'builtin:results.arc',
          options: { accent: 'accent', topPlays: true, ppSource: true, credit: true },
          theme: CLASSIC_THEME,
        },
        {},
      ),
    );
  });

  it('is that of the plain card of two in the shape of the video for one of two plays', () => {
    const gone = { ...card, scene: 'beatmapCard', options: { 'left-play': 'first' } } as const;
    const plain = { ...gone, styleId: 'builtin:beatmapCard.arc-pair-vertical' };
    const timing = drawnSceneTiming(gone, { shape: 'vertical' });
    expect(timing).toEqual(drawnSceneTiming(plain, {}));
    expect(timing).not.toEqual(drawnSceneTiming(gone, {}));
  });

  it('is the timing of the card it is asked about, not of the other cards of its scene', () => {
    setInstalledPacks([pack(5000, 2000)]);
    const own = drawnSceneTiming(card, {})!;
    const other = drawnSceneTiming({ ...card, styleId: 'builtin:results.arc' }, {})!;
    expect(own.natural).toBe(5000);
    expect(other.natural).not.toBe(5000);
  });
});

describe('lengthText', () => {
  it('says the natural length for a card as long or longer', () => {
    expect(lengthText(4200, 4200, { natural: 4200 })).toEqual({
      length: '4.2 s',
      note: 'natural 4.2 s',
    });
    expect(lengthText(9000, 9000, { natural: 4200 }).note).toBe('natural 4.2 s');
  });

  it('says how much faster the animations run in a shorter card', () => {
    expect(lengthText(3500, 3500, { natural: 4200 })).toEqual({
      length: '3.5 s',
      note: 'animations ×1.20',
    });
    expect(lengthText(2000, 2000, { natural: 4000 }).note).toBe('animations ×2.00');
  });

  it('counts what trimming skipped of the card’s start: the card is as long as the style ran', () => {
    // A clip of 2 s that starts 3 s into a 4.2 s card: the card is 5 s long, not shorter.
    expect(lengthText(2000, 5000, { natural: 4200 })).toEqual({
      length: '2.0 s',
      note: 'natural 4.2 s',
    });
  });
});
