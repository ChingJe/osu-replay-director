/**
 * A thumbnail style that cannot be drawn is warned about once and not run again for every draw
 * and tile; another version of the pack, or opening the workspace again, tries it again.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const still = vi.hoisted(() => ({ calls: 0, fail: true, fonts: true }));

vi.mock('../src/render/pack/still-pack.ts', () => ({
  stillPack: () => ({
    picture: () => {
      still.calls++;
      return still.fail ? Promise.reject(new Error('broken pack')) : Promise.resolve('picture');
    },
  }),
}));
vi.mock('../src/thumbnail/fonts.ts', () => ({
  loadThumbnailFonts: () => (still.fonts ? Promise.resolve() : Promise.reject(new Error('fonts'))),
}));

const { forgetFailedStyles, styleBitmap } = await import('../src/thumbnail/style-layer.ts');

const request = (sha256: string | null, width = 1280) =>
  ({
    pack: { manifest: { id: 'example:thumbnail.broken' }, sha256 },
    size: { width, height: width / 2 },
  }) as never;

beforeEach(() => {
  still.calls = 0;
  still.fail = true;
  still.fonts = true;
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
    expect(await styleBitmap(request('a'.repeat(64)), () => true, true)).toBe('picture');
    still.fail = true;
    await expect(styleBitmap(request('b'.repeat(64)), () => true, true)).rejects.toThrow(
      'broken pack',
    );
    still.fail = false;
    expect(await styleBitmap(request('b'.repeat(64)), () => true)).toBe('picture');
  });

  it('throws when the fonts cannot be loaded', async () => {
    still.fonts = false;
    await expect(styleBitmap(request('a'.repeat(64)), () => true, true)).rejects.toThrow('fonts');
  });
});
