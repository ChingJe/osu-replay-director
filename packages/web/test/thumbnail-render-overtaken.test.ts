/**
 * A thumbnail draw that a newer one has overtaken leaves the canvas as the newer one made it.
 * The style's picture is replaced by a fake that answers when the test says, so that the
 * order in which draws finish is the test's.
 */
import { describe, expect, it, vi } from 'vitest';
import { CLASSIC_THEME, newThumbnailDesign, thumbnailData } from '@ord/core';

const flags = vi.hoisted(() => ({ strict: [] as boolean[], fail: false }));
const pictures = vi.hoisted(() => ({
  /** Resolves a draw's picture: one is set for each call, in order. */
  pending: [] as ((picture: unknown) => void)[],
}));

vi.mock('../src/thumbnail/style-layer.ts', () => ({
  styleRequest: () => ({}),
  styleBitmap: (_request: unknown, _wanted: unknown, strict?: boolean) => {
    if (flags.fail) {
      flags.strict.push(strict === true);
      return Promise.reject(new Error('cannot be drawn'));
    }
    // The first draw is slow (it is being drawn); the second is a cache hit.
    if (pictures.pending.length === 0) {
      return new Promise((resolve) => pictures.pending.push((picture) => resolve(picture)));
    }
    return Promise.resolve('newer');
  },
}));

const { renderThumbnail } = await import('../src/thumbnail/render.ts');

function canvas() {
  const drawn: unknown[] = [];
  const context = {
    setTransform: () => {},
    fillRect: () => {},
    drawImage: (picture: unknown) => drawn.push(picture),
  } as unknown as CanvasRenderingContext2D;
  return { context, drawn };
}

const scene = {
  design: newThumbnailDesign(),
  data: thumbnailData(
    { values: {}, status: { rank: null, topPlay: null, misses: null, sliderBreaks: null } },
    {},
  ),
  theme: CLASSIC_THEME,
  pictures: { background: null, avatar: null, assets: new Map() },
};

describe('a thumbnail draw that was overtaken', () => {
  it('does not paint over the newer draw, even when its picture comes later', async () => {
    const { context, drawn } = canvas();
    let current = 0;
    const first = renderThumbnail(context, scene, 1, null, () => current === 0);
    // A newer draw is asked for, and its picture is in the cache: it paints at once.
    current = 1;
    const second = await renderThumbnail(context, scene, 1, null, () => current === 1);
    expect(second).not.toBeNull();
    expect(drawn).toEqual(['newer']);
    // The first one's picture arrives after: it is no longer wanted and paints nothing.
    pictures.pending[0]!('older');
    expect(await first).toBeNull();
    expect(drawn).toEqual(['newer']);
  });
});

describe('a thumbnail draw in an export (strict)', () => {
  it('passes strictness on to the style and fails when the style does', async () => {
    const { context } = canvas();
    flags.strict = [];
    flags.fail = true;
    await expect(renderThumbnail(context, scene, 1, null, () => true, true)).rejects.toThrow(
      'cannot',
    );
    expect(flags.strict).toEqual([true]);
  });
});
