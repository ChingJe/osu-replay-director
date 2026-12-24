/** The website's data a project keeps comes before the website, which is not asked for it. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAX_KEPT_BOARDS } from '@ord/core';
import type { KeptWebsite, OrdBridge } from '@ord/core';
import { askingKept } from '../src/playback/kept-website.ts';
import type { Ask } from '../src/playback/online-play.ts';
import { PlayWebsite } from '../src/playback/play-website.ts';

const sample = (): KeptWebsite =>
  JSON.parse(
    readFileSync(new URL('../../core/test/fixtures/kept-website-1.json', import.meta.url), 'utf-8'),
  ) as KeptWebsite;

/** A play's questions, on a bridge that counts what reaches it and answers nothing. */
function play(kept: () => KeptWebsite | undefined) {
  const calls: string[] = [];
  const invoke = (channel: string) => {
    calls.push(channel);
    return Promise.resolve(
      channel === 'osuApi.status'
        ? { ok: true, value: { state: 'connected' } }
        : { ok: false, error: { code: 'API_UNREACHABLE', message: '' } },
    );
  };
  const website = new PlayWebsite({ invoke } as unknown as Pick<OrdBridge, 'invoke'>);
  website.keeping(kept);
  return { website, calls };
}

const BEATMAP = { md5: 'fedcba9876543210fedcba9876543210' };
const PLAYER = { username: 'Sample Player' };
const TOP = { userId: 4242, limit: 100 };
const board = (mods: string[]) => ({ beatmapId: 9001, mods, limit: 100 });

describe('a question about a play whose project keeps the answer', () => {
  it('is answered without the website, not even asking whether it is set up', async () => {
    const kept = sample();
    const { website, calls } = play(() => kept);
    const read = await website.have('osuApi.beatmap', BEATMAP);
    expect(read).toEqual({
      state: 'fresh',
      value: kept.beatmap!.value,
      fetchedAt: kept.beatmap!.fetchedAt,
    });
    expect(website.known('osuApi.user', PLAYER)).toMatchObject({ value: kept.player!.value });
    expect(await website.have('osuApi.userBest', TOP)).toMatchObject({
      value: kept.topPlays!.value,
    });
    expect(await website.have('osuApi.leaderboard', board([]))).toMatchObject({
      state: 'fresh',
      value: { beatmapId: 9001, mods: [], scores: kept.boards[0]!.scores },
    });
    // The website has none: said as it would say it, in whatever order the mods are named.
    expect(await website.have('osuApi.leaderboard', board(['DT', 'HD']))).toEqual({
      state: 'none',
      fetchedAt: kept.boards[1]!.fetchedAt,
    });
    expect(website.isSettled('osuApi.leaderboard', board([]))).toBe(true);
    expect(website.isPending('osuApi.leaderboard', board([]))).toBe(false);
    expect(calls).toEqual([]);
  });

  it('is asked of the website for what is not kept', async () => {
    const kept = sample();
    delete kept.topPlays;
    const { website, calls } = play(() => kept);
    expect(website.known('osuApi.userBest', TOP)).toBeNull();
    await website.have('osuApi.userBest', TOP);
    await website.have('osuApi.leaderboard', board(['HR']));
    await website.have('osuApi.leaderboard', { ...board([]), beatmapId: 5 });
    expect(calls.filter((channel) => channel !== 'osuApi.status')).toEqual([
      'osuApi.userBest',
      'osuApi.leaderboard',
      'osuApi.leaderboard',
    ]);
  });

  it('does not ask for a board the project has no room for', async () => {
    const kept = sample();
    kept.boards = Array.from({ length: MAX_KEPT_BOARDS }, (_, i) => ({
      mods: [`M${i}`],
      scores: null,
      fetchedAt: 1,
    }));
    const { website, calls } = play(() => kept);
    expect(await website.have('osuApi.leaderboard', board(['HR']))).toEqual({
      state: 'missing',
      reason: 'other',
    });
    expect(calls).toEqual([]);
  });

  it('follows the project as it keeps and gives up the data', async () => {
    let kept: KeptWebsite | undefined;
    const { website, calls } = play(() => kept);
    expect(website.known('osuApi.beatmap', BEATMAP)).toBeNull();
    kept = sample();
    expect(website.known('osuApi.beatmap', BEATMAP)).toMatchObject({ state: 'fresh' });
    kept = undefined;
    expect(website.known('osuApi.beatmap', BEATMAP)).toBeNull();
    expect(calls).toEqual([]);
  });

  it('goes into a job as it was when the job began', async () => {
    let kept: KeptWebsite | undefined = sample();
    const { website, calls } = play(() => kept);
    const job = website.forJob(1000);
    kept = undefined;
    expect(await job.have('osuApi.beatmap', BEATMAP)).toMatchObject({ state: 'fresh' });
    expect(calls).toEqual([]);
  });
});

describe('the pictures a project keeps', () => {
  const [cover] = sample().pictures;
  const face = 'https://a.ppy.sh/77?1700000000.png';
  const other = 'https://a.ppy.sh/5?1.png';

  function asking(kept: KeptWebsite | undefined) {
    const asked: string[][] = [];
    const ask = ((_channel: string, request: { urls: string[] }) => {
      asked.push(request.urls);
      return Promise.resolve(request.urls.map(() => 'd'.repeat(64)));
    }) as unknown as Ask;
    return { ask: askingKept(() => kept, ask), asked };
  }

  it('are answered without being asked for, the others as before', async () => {
    const { ask, asked } = asking(sample());
    expect(await ask('osuApi.pictures', { urls: [face, other, cover!.url] })).toEqual([
      'b'.repeat(64),
      'd'.repeat(64),
      'c'.repeat(64),
    ]);
    expect(asked).toEqual([[other]]);
  });

  it('are all asked for by a project that follows the website', async () => {
    const { ask, asked } = asking(undefined);
    await ask('osuApi.pictures', { urls: [face] });
    expect(asked).toEqual([[face]]);
  });

  it('are still had when the others cannot be', async () => {
    const down = (() => Promise.resolve(null)) as unknown as Ask;
    const ask = askingKept(() => sample(), down);
    expect(await ask('osuApi.pictures', { urls: [face, other] })).toEqual(['b'.repeat(64), null]);
    expect(await ask('osuApi.pictures', { urls: [other] })).toBeNull();
  });
});
