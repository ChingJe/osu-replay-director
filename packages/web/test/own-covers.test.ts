/**
 * The covers the preview downloads for a results card that lists best scores of its own
 * (`withOwnCovers`): only those of the rows in view that the play's data has none of, and nothing
 * for a card that keeps the website's list.
 */
import { describe, expect, it, vi } from 'vitest';
import { sceneDataForCard } from '@ord/core';
import type { OsuScore, PictureRef } from '@ord/core';
import { sampleSceneData, sampleScore } from '../../../test-support/scene-data.ts';
import { withOwnCovers } from '../src/scenes/own-covers.ts';

const coverOf = (at: number): string => `https://assets.example/c${at}.jpg`;
const BEST: OsuScore[] = Array.from({ length: 20 }, (_, at) => ({
  ...sampleScore(800 - at * 10, { beatmapId: 100 + at }),
  beatmap: { title: 't', version: 'v', coverUrl: coverOf(at) },
}));

/** The data of a play of 795 pp, second among the scores, with the covers around it downloaded. */
function data() {
  const base = sampleSceneData({ online: true, failed: false });
  base.play.pp = 795;
  base.online = {
    ...base.online!,
    topPlays: BEST,
    topPlayIndex: 1,
    countsAs: { pp: 795, supersededPp: null },
  };
  base.pictures = Object.fromEntries(
    [0, 1, 2, 3, 4, 5, 6, 7].map((at) => [coverOf(at), 'a'.repeat(64)]),
  );
  return base;
}

const answer = (urls: readonly string[]): Promise<PictureRef[]> =>
  Promise.resolve(urls.map((url) => ({ url, sha256: 'b'.repeat(64) })));

describe('the covers of a card with best scores of its own', () => {
  it('are not asked for when the card keeps the website’s list', async () => {
    const covers = vi.fn(answer);
    const kept = data();
    expect(await withOwnCovers(kept, covers)).toBe(kept);
    expect(covers).not.toHaveBeenCalled();
  });

  it('are those of the rows now in view that the data lacks, added to its pictures', async () => {
    const covers = vi.fn(answer);
    const own = sceneDataForCard(data(), {
      topPlays: {
        edits: Object.fromEntries(
          BEST.slice(0, 15).map((score) => [`s:${score.scoreId}`, { shown: false }]),
        ),
        added: [],
      },
    });
    const made = await withOwnCovers(own, covers);
    expect(covers).toHaveBeenCalledTimes(1);
    expect(covers.mock.calls[0]![0]).toEqual([15, 16, 17, 18, 19].map(coverOf));
    expect(Object.keys(made.pictures)).toEqual(expect.arrayContaining([0, 7, 15, 19].map(coverOf)));
    // The data the cards share is not changed.
    expect(Object.keys(own.pictures)).toHaveLength(8);
  });

  it('are left out when they cannot be had: the card draws without them', async () => {
    const own = sceneDataForCard(data(), {
      topPlays: { edits: { [`s:${BEST[0]!.scoreId}`]: { shown: false } }, added: [] },
    });
    expect(await withOwnCovers(own, () => Promise.resolve([]))).toBe(own);
  });
});
