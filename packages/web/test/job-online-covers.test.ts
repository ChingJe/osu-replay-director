/**
 * The covers an export job keeps for a results card that lists best scores of its own: the rows in
 * view of the card's list, not of the website's (the covers of the data are those around the place
 * the website gives this play). They are pictures from the picture host: no more API requests.
 */
import { describe, expect, it } from 'vitest';
import type { IpcChannel, OsuBeatmap, OsuScore } from '@ord/core';
import { cardClipsOf } from '@ord/core/edit';
import { replyOn } from '../../../test-support/website-answer.ts';
import { SAMPLE_USER, sampleScore } from '../../../test-support/scene-data.ts';
import { jobOnline } from '../src/export/job-online.ts';
import type { Ask } from '../src/playback/online-play.ts';
import { newTimeline } from './project-fixtures.ts';
import { loadTopPlays } from '../src/playback/online-play.ts';
import { websiteOf } from './website-of.ts';

const PLAYER = SAMPLE_USER;
const coverOf = (at: number): string => `https://assets.example/c${at}.jpg`;
/** Twenty best scores, 800 pp down by ten, each with a cover named by its place. */
const BEST: OsuScore[] = Array.from({ length: 20 }, (_, at) => ({
  ...sampleScore(800 - at * 10, { beatmapId: 100 + at }),
  beatmap: { title: 't', version: 'v', coverUrl: coverOf(at) },
}));
const BEATMAP = { beatmapId: 9001, beatmapsetId: 3001, status: 'ranked' } as OsuBeatmap;
const PARTS = { beatmap: BEATMAP, player: PLAYER, avatars: [] };
/** A play of 795 pp: the second place on the website. */
const PLAY = { pp: 795, failed: false, mods: [], client: 'stable' as const };

/** The requests made, in order; the website answers the best scores, and a picture by its address. */
function website(): { ask: Ask; channels: IpcChannel[] } {
  const channels: IpcChannel[] = [];
  const ask = (async (channel: IpcChannel, request: unknown) => {
    channels.push(channel);
    if (channel === 'osuApi.userBest') return replyOn(channel, BEST);
    if (channel === 'osuApi.pictures') {
      return (request as { urls: string[] }).urls.map((_, at) => String(at % 10).repeat(64));
    }
    return null;
  }) as Ask;
  return { ask, channels };
}

const urlsOf = (online: { pictures: readonly { url: string }[] }): string[] =>
  online.pictures.map((picture) => picture.url);

describe('the covers a job keeps for a results card', () => {
  it('are those around the place the website gives the play for a card that changed nothing', async () => {
    const { ask } = website();
    const job = await jobOnline(
      ask,
      PARTS,
      () => loadTopPlays(websiteOf(ask), PLAYER),
      [],
      newTimeline(),
      PLAY,
    );
    // The play is second: the first nine places, the play one of them.
    expect(urlsOf(job).filter((url) => url.includes('/c'))).toEqual(
      [0, 1, 2, 3, 4, 5, 6, 7].map(coverOf),
    );
  });

  it('are those of the rows in view of the list the card has, and cost no request', async () => {
    const timeline = newTimeline();
    const card = cardClipsOf(timeline).find((entry) => entry.scene === 'results')!;
    // The first fifteen scores are left off: this play is first and five scores are left.
    card.topPlays = {
      edits: Object.fromEntries(
        BEST.slice(0, 15).map((score) => [`s:${score.scoreId}`, { shown: false }]),
      ),
      added: [],
    };
    const { ask, channels } = website();
    const job = await jobOnline(
      ask,
      PARTS,
      () => loadTopPlays(websiteOf(ask), PLAYER),
      [],
      timeline,
      PLAY,
    );
    expect(urlsOf(job).filter((url) => url.includes('/c'))).toEqual(
      [0, 1, 2, 3, 4, 5, 6, 7, 15, 16, 17, 18, 19].map(coverOf),
    );
    // One request for each kind: the best scores, the pictures of the data and the card's own.
    expect(channels.filter((channel) => channel === 'osuApi.userBest')).toHaveLength(1);
    expect(
      channels.filter(
        (channel) =>
          channel.startsWith('osuApi.') &&
          channel !== 'osuApi.pictures' &&
          channel !== 'osuApi.userBest',
      ),
    ).toEqual([]);
  });
});
