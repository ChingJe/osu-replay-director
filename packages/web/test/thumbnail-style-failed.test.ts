/**
 * A thumbnail style that cannot be drawn is warned about once and not run again for every draw
 * and tile; another version of the pack, or opening the workspace again, tries it again.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FrameLimitError, newThumbnailDesign, thumbnailData } from '@ord/core';
import type { ThumbnailDesign } from '@ord/core';

const still = vi.hoisted(() => ({
  calls: 0,
  fail: true,
  fonts: true,
  error: new Error('broken pack') as Error,
  undrawn: null as { styleId: string; reason: string } | null,
}));

vi.mock('../src/render/pack/still-pack.ts', () => ({
  stillPack: () => ({
    picture: () => {
      still.calls++;
      return still.fail ? Promise.reject(still.error) : Promise.resolve('picture');
    },
    failureOf: () => still.undrawn,
  }),
}));
vi.mock('../src/thumbnail/fonts.ts', () => ({
  loadThumbnailFonts: () => (still.fonts ? Promise.resolve() : Promise.reject(new Error('fonts'))),
}));

const { forgetFailedStyles, styleBitmap, thumbnailPackOf, watchUndrawnStyles } =
  await import('../src/thumbnail/style-layer.ts');
const { thumbnailStyleInput } = await import('../src/thumbnail/style-input.ts');

const request = (sha256: string | null, width = 1280) =>
  ({
    pack: { manifest: { id: 'example:thumbnail.broken', name: 'Plain card' }, sha256 },
    size: { width, height: width / 2 },
  }) as never;

beforeEach(() => {
  still.calls = 0;
  still.fail = true;
  still.fonts = true;
  still.error = new Error('broken pack');
  still.undrawn = null;
  forgetFailedStyles();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('a thumbnail style that failed', () => {
  it('is not run again, and is warned about once', async () => {
    for (let i = 0; i < 3; i++)
      expect(await styleBitmap(request('a'.repeat(64)), () => true)).toBeNull();
    expect(still.calls).toBe(1);
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it('is tried again as another version of the pack, and when the workspace is opened again', async () => {
    await styleBitmap(request('a'.repeat(64)), () => true);
    still.fail = false;
    expect(await styleBitmap(request('a'.repeat(64)), () => true)).toBeNull();
    expect(await styleBitmap(request('b'.repeat(64)), () => true)).toBe('picture');
    forgetFailedStyles();
    expect(await styleBitmap(request('a'.repeat(64)), () => true)).toBe('picture');
  });

  it('does not stop the style at another size', async () => {
    await styleBitmap(request('a'.repeat(64), 1280), () => true);
    still.fail = false;
    expect(await styleBitmap(request('a'.repeat(64), 1280), () => true)).toBeNull();
    expect(await styleBitmap(request('a'.repeat(64), 3840), () => true)).toBe('picture');
  });

  it('is not remembered when it was the fonts that failed', async () => {
    still.fonts = false;
    expect(await styleBitmap(request('a'.repeat(64)), () => true)).toBeNull();
    expect(still.calls).toBe(0);
    still.fonts = true;
    still.fail = false;
    expect(await styleBitmap(request('a'.repeat(64)), () => true)).toBe('picture');
  });
});

describe('a thumbnail style in an export', () => {
  it('is tried although it failed, and is not remembered when it fails', async () => {
    await styleBitmap(request('a'.repeat(64)), () => true);
    still.fail = false;
    expect(await styleBitmap(request('a'.repeat(64)), () => true, 'export')).toBe('picture');
    still.fail = true;
    await expect(styleBitmap(request('b'.repeat(64)), () => true, 'export')).rejects.toThrow(
      'broken pack',
    );
    still.fail = false;
    expect(await styleBitmap(request('b'.repeat(64)), () => true)).toBe('picture');
  });

  it('that draws nothing of itself is refused, and is shown as it is elsewhere', async () => {
    still.fail = false;
    still.undrawn = { styleId: 'example:thumbnail.broken', reason: 'it draws too much' };
    expect(await styleBitmap(request('c'.repeat(64)), () => true)).toBe('picture');
    await expect(styleBitmap(request('c'.repeat(64)), () => true, 'export')).rejects.toThrow(
      'The thumbnail style Plain card is not drawn: it draws too much.',
    );
  });

  it('throws when the fonts cannot be loaded', async () => {
    still.fonts = false;
    await expect(styleBitmap(request('a'.repeat(64)), () => true, 'export')).rejects.toThrow(
      'fonts',
    );
  });
});

describe('the Style section of the thumbnail editor', () => {
  const STYLE = 'builtin:thumbnail.arc';
  const own = (width = 1280) =>
    ({ pack: thumbnailPackOf(STYLE)!, size: { width, height: width / 2 } }) as never;
  const design = (more: Partial<ThumbnailDesign> = {}): ThumbnailDesign => ({
    ...newThumbnailDesign(),
    styleId: STYLE,
    ...more,
  });
  const lineOf = (shown: ThumbnailDesign) =>
    thumbnailStyleInput({
      scene: () => ({
        design: shown,
        data: thumbnailData(
          { values: {}, status: { rank: null, topPlay: null, misses: null, sliderBreaks: null } },
          {},
        ),
        pictures: { background: null, avatar: null, assets: new Map() },
      }),
      committed: () => shown,
      commit: () => undefined,
      preview: () => undefined,
      finish: () => undefined,
      cancel: () => undefined,
      replayMods: () => [],
      picture: () => null,
    }).undrawn;

  it('says why the style is not drawn once a draw of it failed, until it draws', async () => {
    const changes = vi.fn();
    const stop = watchUndrawnStyles(changes);
    expect(lineOf(design())).toBeNull();
    still.error = new FrameLimitError('too many nodes');
    await styleBitmap(own(), () => true);
    expect(lineOf(design())).toBe('Not drawn: this style draws too much in one frame.');
    expect(changes).toHaveBeenCalledTimes(1);
    await styleBitmap(own(), () => true);
    expect(changes).toHaveBeenCalledTimes(1);
    forgetFailedStyles();
    expect(lineOf(design())).toBeNull();
    expect(changes).toHaveBeenCalledTimes(2);
    stop();
  });

  it('goes by the last draw of the canvas, whatever the sizes of the draws that failed', async () => {
    still.error = new FrameLimitError('too many nodes');
    for (const width of [1280, 1920, 2560]) await styleBitmap(own(width), () => true);
    expect(lineOf(design())).toBe('Not drawn: this style draws too much in one frame.');
    still.fail = false;
    await styleBitmap(own(3200), () => true);
    expect(lineOf(design())).toBeNull();
    await styleBitmap(own(1920), () => true);
    expect(lineOf(design())).toBe('Not drawn: this style draws too much in one frame.');
  });

  it('is not cleared by a tile of the style that draws', async () => {
    still.error = new FrameLimitError('too many nodes');
    await styleBitmap(own(), () => true);
    still.fail = false;
    await styleBitmap(own(320), () => true, 'tile');
    expect(lineOf(design())).toBe('Not drawn: this style draws too much in one frame.');
    await styleBitmap(own(3200), () => true);
    expect(lineOf(design())).toBeNull();
  });

  it('says why a tile of the style is not drawn while the canvas draws it', async () => {
    still.error = new FrameLimitError('too many nodes');
    await styleBitmap(own(320), () => true, 'tile');
    still.fail = false;
    expect(await styleBitmap(own(), () => true)).toBe('picture');
    expect(lineOf(design())).toBe('Not drawn: this style draws too much in one frame.');
  });

  it('says why a picture of the style shows nothing of it, and forgets it when one does', async () => {
    still.fail = false;
    still.undrawn = { styleId: STYLE, reason: 'this style could not be drawn' };
    await styleBitmap(own(), () => true);
    expect(lineOf(design())).toBe('Not drawn: this style could not be drawn.');
    expect(lineOf(design({ styleHidden: true }))).toBeNull();
    still.undrawn = null;
    await styleBitmap(own(), () => true);
    expect(lineOf(design())).toBeNull();
  });

  it('says nothing of another style', async () => {
    await styleBitmap(request('a'.repeat(64)), () => true);
    expect(lineOf(design())).toBeNull();
  });
});
