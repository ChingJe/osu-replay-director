/**
 * A thumbnail style that cannot be drawn is warned about once and not run again for every draw
 * and tile; another version of the pack, or opening the workspace again, tries it again.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const still = vi.hoisted(() => ({ calls: 0, fail: true }));

vi.mock('../src/render/pack/still-pack.ts', () => ({
  stillPack: () => ({
    picture: () => {
      still.calls++;
      return still.fail ? Promise.reject(new Error('broken pack')) : Promise.resolve('picture');
    },
  }),
}));
vi.mock('../src/thumbnail/fonts.ts', () => ({ loadThumbnailFonts: () => Promise.resolve() }));

const { forgetFailedStyles, styleBitmap } = await import('../src/thumbnail/style-layer.ts');

const request = (sha256: string | null) =>
  ({ pack: { manifest: { id: 'example:thumbnail.broken' }, sha256 } }) as never;

beforeEach(() => {
  still.calls = 0;
  still.fail = true;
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
});
