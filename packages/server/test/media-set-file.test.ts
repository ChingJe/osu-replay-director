/**
 * The file of a beatmap set that the page names by URL (how a beatmap's video is imported): only
 * `ord://` URLs of the songs of the library and the local installations are looked up, and the
 * answer is a path for the main process, which names it to the page by a token (the inspection
 * shows its path, as for any file the user picked).
 */

import { NO_FFMPEG_MEDIA } from '@ord/core';
import { describe, expect, it, vi } from 'vitest';
import type { AssetLibrary } from '../src/assets/asset-library.ts';
import { MediaService } from '../src/media/media-service.ts';

function service(found: string | null) {
  const resolveFile = vi.fn(async () => found);
  const media = new MediaService({
    assets: {} as AssetLibrary,
    inspector: { inspect: async () => ({ facts: NO_FFMPEG_MEDIA, bytes: 0 }) as never },
    ffmpeg: { status: async () => ({}) as never },
    folder: () => '/library',
    indexed: async () => true,
    resolveFile,
  });
  return { media, resolveFile };
}

describe('the file of a beatmap set', () => {
  it.each([
    'ord://imported/songs/set1/video.avi',
    'ord://stable/songs/123/Video/clip.mp4',
    'ord://lazer/songs/abc/video.mp4',
  ])('is looked up for %s', async (url) => {
    const { media, resolveFile } = service('/songs/set1/video.avi');
    await expect(media.setFile(url)).resolves.toBe('/songs/set1/video.avi');
    expect(resolveFile).toHaveBeenCalledWith(url);
  });

  it.each([
    `ord://asset/${'a'.repeat(64)}`,
    'ord://imported/skins/skin1/cursor.png',
    'ord://imported/replays/x.osr',
    'ord://app/index.html',
    'https://example.com/songs/set1/video.mp4',
    'not a url',
  ])('is refused, and not looked up, for %s', async (url) => {
    const { media, resolveFile } = service('/anything');
    await expect(media.setFile(url)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(resolveFile).not.toHaveBeenCalled();
  });

  it('is not found when the set does not have it', async () => {
    const { media } = service(null);
    await expect(media.setFile('ord://imported/songs/set1/gone.mp4')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
