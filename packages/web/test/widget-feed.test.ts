/**
 * The player's online data of a play (`feedWidgets`, `WidgetFeed`) and what a job keeps of it
 * (`previewOnline`, `jobOnline`, `drawnAvatars`): the widgets show as soon as the website has
 * answered, with the players' initials, and the pictures replace them as they arrive; a job is
 * made only once all of it has settled (or not at all), with the best scores only when the video
 * shows scenes, and only the pictures its video draws; pictures deleted with the API cache are
 * downloaded again before a job names them. Every name and number is made up.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyBuiltinLayoutPreset,
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_STYLES,
  createRules,
  defaultLayout,
  parseBeatmap,
  processBeatmap,
} from '@ord/core';
import type { IpcChannel, IpcRequest, IpcResult, OrdBridge, OsuScore, Replay } from '@ord/core';
import { osuFile } from '../../../test-support/osu-file.ts';
import { SAMPLE_USER, sampleScore } from '../../../test-support/scene-data.ts';
import { drawnAvatars, jobOnline, previewOnline } from '../src/export/job-online.ts';
import { apiCacheCleared } from '../src/playback/api-cache.ts';
import { askThrough } from '../src/playback/online-play.ts';
import type { PlayData } from '../src/playback/load.ts';
import { WidgetFeed, feedWidgets } from '../src/playback/widget-sources.ts';
import { newTimeline } from './project-fixtures.ts';

const MD5 = 'abcdef0123456789'.repeat(2);
const PLAYER = { ...SAMPLE_USER, avatarUrl: 'https://a.ppy.sh/4242?1.png' };
const RIVAL: OsuScore = (() => {
  const score = sampleScore(700, { userId: 77, username: 'Fake Rival', beatmapId: 9001 });
  return { ...score, user: { ...score.user, avatarUrl: 'https://a.ppy.sh/77?1.png' } };
})();
const TOP: OsuScore[] = [sampleScore(800, { beatmapId: 1 })];

/**
 * A bridge with the website's answers for the play; the pictures come when `release` is called.
 * `asked` lists the channels asked, in order.
 */
function bridge() {
  const asked: { channel: IpcChannel; request: unknown }[] = [];
  let release = () => {};
  let pictures = new Promise<void>((resolve) => {
    release = resolve;
  });
  const answers: Partial<Record<IpcChannel, (request: never) => unknown>> = {
    'osuApi.status': () => ({ state: 'connected' }),
    'osuApi.beatmap': () => ({ beatmapId: 9001, beatmapsetId: 3001, status: 'ranked' }),
    'osuApi.leaderboard': () => ({ beatmapId: 9001, mods: [], scores: [RIVAL], fetchedAt: 0 }),
    'osuApi.user': () => PLAYER,
    'osuApi.userBest': () => TOP,
    'library.listSkins': () => [],
  };
  const ord: Pick<OrdBridge, 'invoke'> = {
    invoke: async <C extends IpcChannel>(channel: C, request: IpcRequest<C>) => {
      asked.push({ channel, request });
      if (channel === 'osuApi.avatars') {
        await pictures;
        const { urls } = request as { urls: string[] };
        return {
          ok: true,
          value: urls.map((url) => (url.includes('4242') ? 'a' : 'b').repeat(64)),
        } as IpcResult<never>;
      }
      const answer = answers[channel];
      if (answer === undefined) {
        return { ok: false, error: { code: 'INTERNAL', message: 'not here' } } as IpcResult<never>;
      }
      return { ok: true, value: answer(request as never) } as IpcResult<never>;
    },
  };
  return {
    ord,
    asked,
    channels: () => asked.map((entry) => entry.channel),
    release: () => release(),
    /** The next pictures wait again for `release`. */
    hold: () => {
      pictures = new Promise<void>((resolve) => {
        release = resolve;
      });
    },
  };
}

/** Feeds a play of the made-up player into a new feed. */
function feed(ord: Pick<OrdBridge, 'invoke'>): WidgetFeed {
  vi.stubGlobal('window', { ord });
  const parsed = parseBeatmap(osuFile({ hitObjects: ['100,100,1000,1,0'] }));
  const rules = createRules({ client: 'stable', mods: [] });
  const fed = new WidgetFeed();
  feedWidgets(fed, [], {
    data: { parsed, beatmap: processBeatmap(parsed, { mods: [] }) } as PlayData,
    rules,
    target: { setId: 'imported:set', filename: 'a.osu', skinId: 'builtin:clean' },
    replay: { beatmapMd5: MD5, playerName: PLAYER.username } as Replay,
    startTime: 0,
    playedAt: 0,
  });
  return fed;
}

/** Waits (a bounded number of turns) until `done`. */
async function until(done: () => boolean): Promise<void> {
  for (let turn = 0; turn < 200 && !done(); turn++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  expect(done()).toBe(true);
}

const WITH_SCENES = newTimeline();
const NO_SCENES = {
  ...WITH_SCENES,
  video: WITH_SCENES.video.map((track) => ({
    ...track,
    clips: track.clips.filter((clip) => clip.kind !== 'scene' && clip.kind !== 'fail'),
  })),
};

afterEach(() => vi.unstubAllGlobals());

describe('the widgets’ online data', () => {
  it('shows before the pictures, which replace the initials as they come', async () => {
    const website = bridge();
    const fed = feed(website.ord);
    await until(() => fed.sources !== null);
    // The website has answered; the pictures are still coming: initials meanwhile.
    expect(fed.sources?.leaderboard?.scores).toEqual([RIVAL]);
    expect(fed.sources?.player).toEqual(PLAYER);
    expect(fed.sources?.avatars).toEqual([]);
    expect(fed.isSettled).toBe(false);
    website.release();
    await fed.settled;
    expect(fed.sources?.avatars).toEqual([
      { userId: 4242, sha256: 'a'.repeat(64) },
      { userId: 77, sha256: 'b'.repeat(64) },
    ]);
    expect(fed.online?.avatars).toEqual(fed.sources?.avatars);
  });

  it('downloads the pictures again for a job once the API cache was cleared', async () => {
    const website = bridge();
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    const pictures = () => website.channels().filter((channel) => channel === 'osuApi.avatars');
    expect(pictures()).toHaveLength(1);
    await fed.current();
    expect(pictures()).toHaveLength(1);
    apiCacheCleared();
    expect((await fed.current())?.avatars).toHaveLength(2);
    expect(pictures()).toHaveLength(2);
    await fed.current();
    expect(pictures()).toHaveLength(2);
  });

  it('downloads them again once for callers at the same time, each waiting for them', async () => {
    const website = bridge();
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    const pictures = () => website.channels().filter((channel) => channel === 'osuApi.avatars');
    website.hold();
    apiCacheCleared();
    const done: string[] = [];
    const first = fed.current().then(() => done.push('first'));
    const second = fed.current().then(() => done.push('second'));
    for (let turn = 0; turn < 20; turn++) await Promise.resolve();
    // Neither has the pictures before they are downloaded again.
    expect(done).toEqual([]);
    website.release();
    await Promise.all([first, second]);
    expect(done.sort()).toEqual(['first', 'second']);
    expect(pictures()).toHaveLength(2);
  });
});

describe('a job’s online data', () => {
  it('waits for the preview’s to settle, and is not made of less', async () => {
    const website = bridge();
    const fed = feed(website.ord);
    const ask = askThrough(website.ord);
    const waiting = vi.fn();
    const open = () => true;
    expect(await previewOnline(ask, fed, NO_SCENES, { waiting, open, waitMs: 50 })).toBe('loading');
    expect(waiting).toHaveBeenCalledOnce();
    const later = previewOnline(ask, fed, NO_SCENES, { waiting, open, waitMs: 10_000 });
    website.release();
    const online = await later;
    expect(online).toMatchObject({ leaderboard: [RIVAL], player: PLAYER, topPlays: null });
    expect(typeof online === 'object' && online.avatars).toHaveLength(2);
    // Settled: nothing to say.
    await previewOnline(ask, fed, NO_SCENES, { waiting, open });
    expect(waiting).toHaveBeenCalledTimes(2);
  });

  it('is no job’s once the playback was closed while it waited', async () => {
    const website = bridge();
    const fed = feed(website.ord);
    const ask = askThrough(website.ord);
    let open = true;
    const later = previewOnline(ask, fed, NO_SCENES, { waiting: () => {}, open: () => open });
    open = false;
    website.release();
    expect(await later).toBe('closed');
    // Without a feed too, and on time running out.
    expect(
      await previewOnline(ask, null, NO_SCENES, { waiting: () => {}, open: () => false }),
    ).toBe('closed');
    const slow = feed(bridge().ord);
    expect(
      await previewOnline(ask, slow, NO_SCENES, {
        waiting: () => {},
        open: () => false,
        waitMs: 10,
      }),
    ).toBe('closed');
  });

  it('keeps the best scores only for a video with scenes', async () => {
    const website = bridge();
    const ask = askThrough(website.ord);
    const parts = { beatmap: null, leaderboard: [RIVAL], player: PLAYER, avatars: [] };
    expect((await jobOnline(ask, parts, NO_SCENES)).topPlays).toBeNull();
    expect(website.channels()).toEqual([]);
    const scenes = WITH_SCENES;
    expect((await jobOnline(ask, parts, scenes)).topPlays).toEqual(TOP);
    expect(await jobOnline(ask, null, scenes)).toEqual({
      beatmap: null,
      leaderboard: null,
      player: null,
      topPlays: null,
      avatars: [],
    });
  });

  it('keeps only the pictures its video draws', () => {
    const online = {
      leaderboard: [RIVAL],
      player: PLAYER,
      avatars: [
        { userId: 4242, sha256: 'a'.repeat(64) },
        { userId: 77, sha256: 'b'.repeat(64) },
      ],
    };
    const showcase = BUILTIN_LAYOUT_PRESETS.find((preset) => preset.id === 'builtin:showcase')!;
    const boards = applyBuiltinLayoutPreset(showcase, BUILTIN_STYLES).layout;
    // The leaderboard with avatars: every player's.
    expect(drawnAvatars(online, boards, NO_SCENES)).toEqual(online.avatars);
    // Its avatars off, and no other element with a picture: none.
    const off = structuredClone(boards);
    for (const element of off.elements) {
      if (element.type === 'leaderboard') element.options = { ...element.options, avatar: false };
      if (element.type === 'mapInfo') element.visible = false;
    }
    expect(drawnAvatars(online, off, NO_SCENES)).toEqual([]);
    // The player info: the player's alone; scenes too.
    const layout = defaultLayout();
    const info = layout.elements.find((element) => element.type === 'playerInfo');
    expect(info?.visible).toBe(true);
    expect(drawnAvatars(online, layout, NO_SCENES)).toEqual([online.avatars[0]]);
    info!.visible = false;
    expect(drawnAvatars(online, layout, NO_SCENES)).toEqual([]);
    const scenes = WITH_SCENES;
    expect(drawnAvatars(online, layout, scenes)).toEqual([online.avatars[0]]);
  });
});
