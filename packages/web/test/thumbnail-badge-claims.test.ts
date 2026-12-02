/**
 * A badge that claims a fact about the play (`#1`, a new top play) is drawn only where the data
 * states it, and a badge with nothing to say is not drawn as an empty plate. The context is a
 * recorder: what is checked is whether a badge was drawn at all.
 */
import { describe, expect, it, vi } from 'vitest';
import { CLASSIC_THEME, newElement, newThumbnailDesign, thumbnailData } from '@ord/core';
import type { BadgeElement, StatusFacts } from '@ord/core';

vi.mock('../src/thumbnail/style-layer.ts', () => ({
  styleRequest: () => null,
  styleBitmap: () => Promise.resolve(null),
}));

const { renderThumbnail } = await import('../src/thumbnail/render.ts');

/** What a badge draws with: its plate is a rounded path filled with a gradient, its text a fillText. */
async function drawnTexts(source: BadgeElement['source'], status: StatusFacts, text = '') {
  const texts: string[] = [];
  let plates = 0;
  const context = new Proxy(
    {},
    {
      get: (_target, key) => {
        if (key === 'measureText') return (value: string) => ({ width: value.length * 10 });
        if (key === 'createLinearGradient') return () => ({ addColorStop: () => {} });
        if (key === 'fillText') return (value: string) => texts.push(value);
        if (key === 'fill') return () => plates++;
        return () => {};
      },
      set: () => true,
    },
  ) as unknown as CanvasRenderingContext2D;
  const base = newThumbnailDesign();
  const design = {
    ...base,
    layers: [
      {
        ...(newElement('badge', 'badge', 'Badge') as BadgeElement),
        x: 100,
        y: 100,
        h: 60,
        source,
        text,
      },
    ],
  };
  const scene = {
    design,
    data: thumbnailData({ values: {}, status }, {}),
    theme: CLASSIC_THEME,
    pictures: { background: null, avatar: null, assets: new Map() },
  };
  const boxes = await renderThumbnail(context, scene, 1);
  return { texts, plates, boxes };
}

const THIRD: StatusFacts = { rank: 3, topPlay: false, misses: 0, sliderBreaks: 0 };

describe('the badges of a thumbnail', () => {
  it('draw #1 and the new top play only when the data says so', async () => {
    expect(await drawnTexts('first', { ...THIRD, rank: 1 })).toMatchObject({
      texts: ['#1'],
      plates: 1,
    });
    expect(await drawnTexts('topPlay', { ...THIRD, topPlay: true })).toMatchObject({
      texts: ['NEW TOP PLAY'],
      plates: 1,
    });
    for (const source of ['first', 'topPlay'] as const) {
      const none = await drawnTexts(source, THIRD);
      expect(none.texts, source).toEqual([]);
      expect(none.plates, source).toBe(0);
    }
  });

  it('draw no empty plate for a status or a miss line the data does not have', async () => {
    const unknown: StatusFacts = { rank: null, topPlay: null, misses: null, sliderBreaks: null };
    for (const source of ['auto', 'miss'] as const) {
      expect((await drawnTexts(source, unknown)).plates, source).toBe(0);
    }
    expect((await drawnTexts('custom', unknown, '   ')).plates).toBe(0);
    expect((await drawnTexts('custom', unknown, 'GG')).texts).toEqual(['GG']);
  });

  it('keep the box of a badge that is not drawn, so that it can still be picked', async () => {
    const { boxes } = await drawnTexts('first', THIRD);
    expect(boxes!.get('badge')).toMatchObject({ x: 100, y: 100, h: 60 });
  });
});
