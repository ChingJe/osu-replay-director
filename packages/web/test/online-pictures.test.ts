/**
 * The website's pictures of a play's scenes, asked through `osuApi.pictures`: each address with
 * the hash the main process kept it under, the ones that could not be had left out, and nothing
 * asked at all when there is nothing to ask for.
 */
import { describe, expect, it } from 'vitest';
import { MAX_PICTURES_PER_REQUEST } from '@ord/core';
import type { OsuUser } from '@ord/core';
import { sampleScore } from '../../../test-support/scene-data.ts';
import { loadPictures, loadScenePictures, pictureMap } from '../src/playback/online-pictures.ts';
import type { Ask } from '../src/playback/online-play.ts';

const A = 'https://assets.ppy.sh/profile-badges/a.png';
const B = 'https://assets.ppy.sh/profile-badges/b.png';
const C = 'https://assets.ppy.sh/profile-badges/c.png';

/** An `Ask` that answers `hashes` (or null) to `osuApi.pictures` and logs what it was asked. */
function asking(hashes: (string | null)[] | null): { ask: Ask; asked: string[][] } {
  const asked: string[][] = [];
  const ask = (async (channel: string, request: { urls: string[] }) => {
    if (channel !== 'osuApi.pictures') throw new Error(channel);
    asked.push(request.urls);
    return hashes;
  }) as unknown as Ask;
  return { ask, asked };
}

describe('loadPictures', () => {
  it('lists the pictures that were kept, by address and hash, in the order asked', async () => {
    const { ask, asked } = asking(['a'.repeat(64), null, 'c'.repeat(64)]);
    expect(await loadPictures(ask, [A, B, C])).toEqual([
      { url: A, sha256: 'a'.repeat(64) },
      { url: C, sha256: 'c'.repeat(64) },
    ]);
    expect(asked).toEqual([[A, B, C]]);
  });

  it('asks nothing for no address, and finds nothing when the call fails', async () => {
    const none = asking([]);
    expect(await loadPictures(none.ask, [])).toEqual([]);
    expect(none.asked).toEqual([]);
    expect(await loadPictures(asking(null).ask, [A])).toEqual([]);
  });

  it('asks for at most the most a request takes', async () => {
    const urls = Array.from({ length: MAX_PICTURES_PER_REQUEST + 10 }, (_, n) => `${A}?${n}`);
    const { ask, asked } = asking(urls.map(() => 'a'.repeat(64)));
    const pictures = await loadPictures(ask, urls);
    expect(asked[0]).toHaveLength(MAX_PICTURES_PER_REQUEST);
    expect(pictures).toHaveLength(MAX_PICTURES_PER_REQUEST);
  });
});

describe('loadScenePictures', () => {
  const user = (extra: Partial<OsuUser>): OsuUser =>
    ({ userId: 1, badgeList: [], coverUrl: null, ...extra }) as OsuUser;

  it('asks for the player’s cover and badges and the covers of the scores in view', async () => {
    const cover = 'https://assets.ppy.sh/beatmaps/1/covers/card.jpg';
    const score = { ...sampleScore(500), beatmap: { title: 't', version: 'v', coverUrl: cover } };
    const player = user({
      coverUrl: A,
      badgeList: [{ imageUrl: B, description: '' }],
    });
    const { ask, asked } = asking(['a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64)]);
    const pictures = await loadScenePictures(ask, player, [score], null);
    expect(asked).toEqual([[A, B, cover]]);
    expect(pictures.map((picture) => picture.url)).toEqual([A, B, cover]);
  });

  it('asks nothing for a player with no pictures', async () => {
    const { ask, asked } = asking([]);
    expect(await loadScenePictures(ask, user({}), [sampleScore(500)], 0)).toEqual([]);
    expect(asked).toEqual([]);
  });
});

describe('pictureMap', () => {
  it('keeps the hash of each address', () => {
    expect(pictureMap([{ url: A, sha256: 'a'.repeat(64) }])).toEqual({ [A]: 'a'.repeat(64) });
    expect(pictureMap([])).toEqual({});
  });
});
