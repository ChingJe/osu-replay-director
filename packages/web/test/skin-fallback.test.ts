import { DEFAULT_SKIN_ID } from '@ord/core';
import { describe, expect, it, vi } from 'vitest';
import { SkinLoadError } from '../src/playback/load.ts';
import { setUpWithSkinFallback } from '../src/play/skin-fallback.ts';

describe('setting a playback up with a skin that cannot be loaded', () => {
  it('uses the skin when it loads', async () => {
    const setUp = vi.fn(async (skin: string) => `set up with ${skin}`);
    expect(await setUpWithSkinFallback('imported:A', setUp, () => false)).toEqual({
      setup: 'set up with imported:A',
      skinId: 'imported:A',
    });
    expect(setUp).toHaveBeenCalledTimes(1);
  });

  it('sets up again with the default skin when the skin cannot be loaded', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const setUp = vi.fn(async (skin: string) => {
      if (skin === 'imported:Broken') throw new SkinLoadError('unreadable');
      return `set up with ${skin}`;
    });
    expect(await setUpWithSkinFallback('imported:Broken', setUp, () => false)).toEqual({
      setup: `set up with ${DEFAULT_SKIN_ID}`,
      skinId: DEFAULT_SKIN_ID,
    });
    expect(setUp.mock.calls.map(([skin]) => skin)).toEqual(['imported:Broken', DEFAULT_SKIN_ID]);
    warn.mockRestore();
  });

  it('throws the error of the default skin when that fails too, and does not try twice for it', async () => {
    const setUp = vi.fn(async () => {
      throw new Error('the beatmap is damaged');
    });
    await expect(setUpWithSkinFallback(DEFAULT_SKIN_ID, setUp, () => false)).rejects.toThrow(
      'the beatmap is damaged',
    );
    expect(setUp).toHaveBeenCalledTimes(1);
  });

  it('shows an error that is not about the skin as it is, without a second set-up', async () => {
    const setUp = vi.fn(async () => {
      throw new Error('the audio cannot be decoded');
    });
    await expect(setUpWithSkinFallback('imported:Broken', setUp, () => false)).rejects.toThrow(
      'the audio cannot be decoded',
    );
    expect(setUp).toHaveBeenCalledTimes(1);
  });

  it('does not try again once the playback was replaced', async () => {
    const setUp = vi.fn(async () => {
      throw new SkinLoadError('late');
    });
    await expect(setUpWithSkinFallback('imported:Broken', setUp, () => true)).rejects.toThrow(
      'late',
    );
    expect(setUp).toHaveBeenCalledTimes(1);
  });
});
