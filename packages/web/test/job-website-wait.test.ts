/**
 * How long a job waits for the osu! website, and what it is made with then: from the export dialog
 * (a play opened just now), on the command line, and as the second of two on the command line.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkExportJob } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { sampleReplayJob } from '../../../test-support/export-job.ts';
import { bridgeTo, fixture, quickClient } from '../../../test-support/website-application.ts';
import type { ClientSetup } from '../../../test-support/website-application.ts';
import { previewJobOnline, replayOnline } from '../src/export/play-online.ts';
import type { JobOnline } from '../src/export/play-online.ts';
import { INCOMPLETE_LEADERBOARD_MESSAGE } from '../src/playback/widget-sources.ts';
import { facts } from '../../core/test/edit-fixtures.ts';
import { newVideo } from '../../core/test/two-plays-fixtures.ts';
import { newTimeline } from './project-fixtures.ts';
import { MD5, PLAYER, ROUTES, TARGET, exportPlay, openPlay, serve, timed } from './website-play.ts';

const MONTH = 31 * 24 * 3600_000;
const BEATMAP = { setId: TARGET.setId, md5: MD5 };
let app: ClientSetup;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  app = quickClient();
  vi.spyOn(Date, 'now').mockImplementation(app.clock.now);
  serve(app);
  vi.stubGlobal('window', { ord: bridgeTo(app) });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function dialog(timeline = newTimeline()): Promise<JobOnline> {
  const told = await previewJobOnline(openPlay().feed, {
    waiting: () => {},
    open: () => true,
    timeline,
    cardPlaces: () => undefined,
  });
  if (typeof told === 'string') throw new Error(told);
  return told;
}

const commandLine = (timeline = newTimeline()) =>
  replayOnline('imported:r1', BEATMAP, timeline, exportPlay());

const WAYS = {
  dialog: { job: dialog, before: async () => {} },
  'command line': { job: commandLine, before: async () => {} },
  batch: { job: commandLine, before: async () => void (await timed(commandLine())) },
};

const never = new Promise<never>(() => {});
const slow = (ms: number) => () => {
  for (const route of Object.values(ROUTES)) {
    const answer = app.website.routes.get(route)!;
    app.website.on(route, async (...asked) => {
      await app.clock.sleep(ms);
      return answer(...asked);
    });
  }
};
const WEBSITES = {
  'is quick': () => {},
  'takes 12 s': slow(12_000),
  'takes 45 s': slow(45_000),
  'is silent': () => {
    for (const route of Object.values(ROUTES)) app.website.on(route, () => never);
  },
  fails: () => {
    app.website.offline = new TypeError('fetch failed');
  },
  'has had its requests of the minute': async () => {
    for (let n = 0; n < 30; n++) await app.limiter.acquire();
  },
  'has just asked to wait 60 s': () => app.limiter.pauseFor(60_000),
};

/** What a job of nothing kept is made without when the website gives nothing. */
const NOTHING_HAD = [
  'The leaderboard is missing: its requests to the osu! website failed.',
  'The player’s data is missing: its request to the osu! website failed.',
  'The beatmap’s data is missing: its request to the osu! website failed.',
];

/**
 * How long each way in waits, in seconds, and whether it has the website's data then; last, how long
 * with expired data, of whose difficulty there is a leaderboard to wait for as well.
 */
type Waits = [seconds: number, isHad: boolean, expired?: number];
const WAITS: Record<keyof typeof WEBSITES, Record<keyof typeof WAYS, Waits>> = {
  'is quick': { dialog: [0, true], 'command line': [0, true], batch: [0, true] },
  'takes 12 s': { dialog: [24, true], 'command line': [24, true], batch: [0, true] },
  'takes 45 s': {
    dialog: [20, false, 30],
    'command line': [20, false, 40],
    batch: [20, false, 40],
  },
  'is silent': { dialog: [20, false, 30], 'command line': [20, false, 40], batch: [20, false, 40] },
  fails: { dialog: [0, false], 'command line': [0, false], batch: [0, false] },
  'has had its requests of the minute': {
    ...{ dialog: [30, false], 'command line': [60, true], batch: [0, true] },
  },
  'has just asked to wait 60 s': {
    dialog: [30, false],
    'command line': [60, true],
    batch: [0, true],
  },
};

describe.each(Object.keys(WAYS) as (keyof typeof WAYS)[])('a job from the %s', (way) => {
  const { job, before } = WAYS[way];

  describe.each(Object.keys(WEBSITES) as (keyof typeof WEBSITES)[])(
    'while the website %s',
    (website) => {
      const [waits, isHad, waitsWithExpired = waits] = WAITS[website][way];

      it('waits no longer than it may, and says what it lacks', async () => {
        await WEBSITES[website]();
        await before();
        const { value, seconds } = await timed(job());
        expect({ seconds, lacks: value.lacks }).toEqual({
          seconds: waits,
          lacks: isHad ? [] : NOTHING_HAD,
        });
        expect(value.online.player !== null).toBe(isHad);
        expect((value.online.boards[0]!.scores ?? []).length > 0).toBe(isHad);
        expect(checkExportJob({ ...sampleReplayJob(), online: value.online })).toBeNull();
      });

      it('has the expired data that is kept, which it does not lack', async () => {
        const fresh = (await timed(job())).value.online;
        app.clock.time += MONTH;
        await WEBSITES[website]();
        await before();
        const { value, seconds } = await timed(job());
        expect({ seconds, lacks: value.lacks }).toEqual({ seconds: waitsWithExpired, lacks: [] });
        expect(value.online).toEqual({
          ...fresh,
          player: { ...fresh.player, fetchedAt: value.online.player!.fetchedAt },
        });
        expect(value.online.player!.fetchedAt > fresh.player!.fetchedAt).toBe(isHad);
      });
    },
  );
});

/** The time line of a new project, its leaderboard that of the plays with one of `modsCombos`. */
function withFilter(modsCombos = 'DT'): EditTimeline {
  const timeline = structuredClone(newTimeline());
  for (const clip of elementClipsOf(timeline)) {
    if (clip.type === 'leaderboard') {
      clip.options = { ...clip.options, modsMode: 'custom', modsCombos };
    }
  }
  return timeline;
}

describe.each(['dialog', 'command line'] as const)('a job from the %s', (way) => {
  const { job } = WAYS[way];

  it('says that a leaderboard lists less than it should', async () => {
    const answer = app.website.routes.get(ROUTES.board)!;
    const failNightcore = () =>
      app.website.on(ROUTES.board, (url, init) =>
        url.searchParams.getAll('mods[]').includes('NC')
          ? { status: 503, json: {} }
          : answer(url, init),
      );
    failNightcore();
    const { value } = await timed(job(withFilter()));
    expect(value.lacks).toEqual([INCOMPLETE_LEADERBOARD_MESSAGE]);
    app.website.on(ROUTES.board, answer);
    expect((await timed(job(withFilter()))).value.lacks).toEqual([]);
    app.clock.time += MONTH;
    failNightcore();
    expect((await timed(job(withFilter()))).value.lacks).toEqual([]);
  });

  it.each([
    [
      ROUTES.best,
      'The player’s best scores are missing: their request to the osu! website failed.',
    ],
    [ROUTES.board, NOTHING_HAD[0]],
  ])('says that one part alone is missing (%s)', async (route, lack) => {
    app.website.on(route, { status: 503, json: {} });
    expect((await timed(job())).value.lacks).toEqual([lack]);
  });

  it('asks for the best scores of one play, and for none of two', async () => {
    const asked = (): number =>
      app.website.sent.filter((sent) => JSON.stringify(sent).includes('scores/best')).length;
    await timed(job());
    expect(asked()).toBe(1);
    app.clock.time += MONTH;
    const ofTwo = { ...newTimeline(), others: newVideo(facts({}), facts({})).others! };
    const { value } = await timed(job(ofTwo));
    expect(asked()).toBe(1);
    expect(value.online).toMatchObject({ topPlays: null, player: { username: PLAYER } });
    expect(value.lacks).toEqual([]);
  });

  it('does not lack what the website says there is none of', async () => {
    const none = { status: 404, json: { error: null } };
    app.website.on(ROUTES.beatmap, none);
    app.website.on(ROUTES.player, none);
    const { value } = await timed(job());
    expect(value.online).toMatchObject({ beatmap: null, player: null });
    expect(value.lacks).toEqual([]);
  });

  it('lacks nothing while the osu! API is not connected', async () => {
    await app.store.clear();
    const { value } = await timed(job());
    expect(value.lacks).toEqual([]);
    expect(app.website.sent).toEqual([]);
  });

  it('lacks nothing while only a newer version can read the credentials', async () => {
    const ord = bridgeTo(app);
    vi.stubGlobal('window', {
      ord: {
        invoke: async (channel: 'osuApi.status', request: never) => {
          const answer = await ord.invoke(channel, request);
          return channel === 'osuApi.status' && answer.ok
            ? { ok: true, value: { ...answer.value, state: 'newerFile' } }
            : answer;
        },
      },
    });
    const { value } = await timed(job());
    expect(value.lacks).toEqual([]);
    expect(app.website.sent).toEqual([]);
  });

  it('gives the pictures the time that is left', async () => {
    const cover = 'https://assets.ppy.sh/user-profile-covers/61/made-up.jpg';
    app.website.on(ROUTES.player, async () => {
      await app.clock.sleep(5000);
      return { json: { ...fixture('user'), cover: { url: cover } } };
    });
    const most = way === 'dialog' ? 30 : 120;
    let hasNone = false;
    const asked: string[] = [];
    vi.stubGlobal('window', {
      ord: bridgeTo(app, async (url, withinMs) => {
        asked.push(url);
        if (hasNone) return false;
        await app.clock.sleep(withinMs ?? 1e9);
        return null;
      }),
    });
    const { value, seconds } = await timed(job());
    expect(seconds).toBe(most);
    expect(value.online).toMatchObject({ avatars: [], pictures: [] });
    expect(asked).toContain(cover);
    expect(value.lacks).toEqual([
      'Some profile pictures could not be downloaded: drawn with the players’ initials.',
      'Some covers or badges could not be downloaded: the cards are drawn without them.',
    ]);
    hasNone = true;
    expect((await timed(job())).value.lacks).toEqual([]);
  });
});

describe('a job from the dialog', () => {
  const wait = {
    waiting: () => {},
    open: () => true,
    timeline: newTimeline(),
    cardPlaces: () => undefined,
  };

  it('is refused only when the values of the play are not there in time', async () => {
    const ord = bridgeTo(app);
    vi.stubGlobal('window', {
      ord: {
        invoke: (channel: 'pp.difficulty', request: never) =>
          channel === 'pp.difficulty' ? never : ord.invoke(channel, request),
      },
    });
    const { value, seconds } = await timed(previewJobOnline(openPlay().feed, wait));
    expect(value).toBe('loading');
    expect(seconds).toBe(30);
  });

  it('waits 30 s in all when the values of the play take some of them', async () => {
    const ord = bridgeTo(app);
    vi.stubGlobal('window', {
      ord: {
        invoke: async (channel: 'pp.difficulty', request: never) => {
          if (channel === 'pp.difficulty') await app.clock.sleep(10_000);
          return ord.invoke(channel, request);
        },
      },
    });
    app.limiter.pauseFor(60_000);
    const { value, seconds } = await timed(previewJobOnline(openPlay().feed, wait));
    expect(value).toMatchObject({ lacks: NOTHING_HAD });
    expect(seconds).toBe(30);
  });

  it('has its data shown by the preview, which asks for none of it again', async () => {
    const answer = app.website.routes.get(ROUTES.player)!;
    app.website.on(ROUTES.player, { status: 503, json: {} });
    const { feed } = openPlay();
    await timed(feed.settled);
    expect(feed.sources!.player).toBeNull();
    app.website.on(ROUTES.player, answer);
    const heard = vi.fn();
    feed.onBoardsChange(heard);
    const before = app.website.apiRequests().length;
    const { value } = await timed(previewJobOnline(feed, wait));
    expect(value).toMatchObject({ online: { player: { username: PLAYER } } });
    await vi.waitFor(() => expect(feed.sources!.player?.username).toBe(PLAYER));
    expect(heard).toHaveBeenCalled();
    expect(feed.isWanting).toBe(false);
    // The player and the best scores, which nobody had asked for.
    expect(app.website.apiRequests()).toHaveLength(before + 2);
  });

  it('is made again and again when a large board has used up the requests of a minute', async () => {
    const large = withFilter('EZ, NF, HR, DT, FL, SO, EZDT, HRDT');
    await timed(commandLine(large));
    app.clock.time += MONTH;
    app.website.offline = new TypeError('fetch failed');
    const start = app.website.sent.length;
    const { value, seconds } = await timed(
      (async () => {
        const made = [];
        for (let round = 0; round < 3; round++) made.push(await dialog(large));
        return made;
      })(),
    );
    expect(value.map((told) => told.lacks)).toEqual([[], [], []]);
    expect(value.every((told) => told.online.boards[0]!.scores!.length > 0)).toBe(true);
    const minutes = Math.floor(seconds / 60) + 1;
    expect(app.website.sent.length - start).toBeLessThanOrEqual(30 * minutes);
  });

  it('has its cards judged as the preview judges them only when that knows as much', async () => {
    const answer = app.website.routes.get(ROUTES.player)!;
    app.website.on(ROUTES.player, { status: 503, json: {} });
    const { feed } = openPlay();
    await timed(feed.settled);
    app.website.on(ROUTES.player, answer);
    const preview = () => true;
    const judgeOf = async () => {
      const { value } = await timed(previewJobOnline(feed, { ...wait, cardPlaces: () => preview }));
      return (value as JobOnline).drawsPlace;
    };
    const own = await judgeOf();
    expect(own).toBeDefined();
    expect(own).not.toBe(preview);
    await vi.waitFor(() => expect(feed.sources!.player).not.toBeNull());
    expect(await judgeOf()).toBe(preview);
  });

  it('is nobody’s once the playback was closed', async () => {
    const { value } = await timed(
      previewJobOnline(openPlay().feed, { ...wait, open: () => false }),
    );
    expect(value).toBe('closed');
  });

  it('says that it waits only when there is something to wait for', async () => {
    const waiting = vi.fn();
    const { feed } = openPlay();
    await timed(previewJobOnline(feed, { ...wait, waiting }));
    expect(waiting).toHaveBeenCalledOnce();
    await timed(feed.settled);
    await timed(previewJobOnline(feed, { ...wait, waiting }));
    expect(waiting).toHaveBeenCalledOnce();
  });
});
