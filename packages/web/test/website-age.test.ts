/**
 * An answer of the website is new for as long as its own date says, whoever remembers it: what a
 * project keeps of one past its lifetime, or of one being asked again, on the application with the
 * server package's made-up website and a made-up clock.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BOARD_QUERY } from '@ord/core';
import type { BoardQuery, KeptWebsite, OrdBridge } from '@ord/core';
import {
  bridgeTo,
  fixture,
  makeTempRoot,
  removeTempRoot,
  setupClient,
} from '../../../test-support/website-application.ts';
import type { ClientSetup } from '../../../test-support/website-application.ts';
import { quietFor, until } from '../../../test-support/timing.ts';
import { previewJobOnline } from '../src/export/play-online.ts';
import type { FeedReads } from '../src/playback/widget-sources.ts';
import { loadPrefs, savePrefs } from '../src/prefs/prefs-store.ts';
import { boardNeeds } from '../src/project/website-needs.ts';
import { clipBoards } from './clip-boards.ts';
import { MD5, PLAYER, ROUTES, serve } from './website-play.ts';
import { idle, openStudio } from './website-studio.ts';
import type { Studio } from './website-studio.ts';

vi.mock('../src/page-log.ts', () => ({ logToApp: () => {} }));

const MINUTE = 60_000;
/** Longer than the lifetime of every kind of answer. */
const LONG = 40 * 24 * 3600_000;

const HD: BoardQuery = {
  ...DEFAULT_BOARD_QUERY,
  mods: { ...DEFAULT_BOARD_QUERY.mods, mode: 'custom', combos: ['HD'], hd: false },
};
const BEATMAP_ID = (fixture('beatmap-lookup') as { id: number }).id;
const USER_ID = (fixture('user') as { id: number }).id;

const isHd = (board: { mods: string[] }) => board.mods.join('') === 'HD';
const without = (kept: KeptWebsite, part: 'beatmap' | 'player' | 'topPlays'): KeptWebsite => {
  const { [part]: _left, ...rest } = kept;
  return rest;
};

interface Kind {
  readonly channel: string;
  /** The website's path of the question. */
  readonly route: string;
  readonly read: (reads: FeedReads) => object | null | undefined;
  /** The date of what the project keeps of it; undefined when it keeps none. */
  readonly keptAt: (kept: KeptWebsite | undefined) => number | undefined;
  readonly without: (kept: KeptWebsite) => KeptWebsite;
  /** Puts a newer answer into the application's cache. */
  readonly anew: () => Promise<unknown>;
}

const KINDS: Readonly<Record<string, Kind>> = {
  board: {
    channel: 'osuApi.leaderboard',
    route: ROUTES.board,
    read: (reads) => reads.boards[0],
    keptAt: (kept) => kept?.boards.find(isHd)?.fetchedAt,
    without: (kept) => ({ ...kept, boards: kept.boards.filter((board) => !isHd(board)) }),
    anew: () => app.client.leaderboard(BEATMAP_ID, ['HD'], 100, { refresh: true }),
  },
  player: {
    channel: 'osuApi.user',
    route: ROUTES.player,
    read: (reads) => reads.player,
    keptAt: (kept) => kept?.player?.fetchedAt,
    without: (kept) => without(kept, 'player'),
    anew: () => app.client.user({ username: PLAYER }, { refresh: true }),
  },
  beatmap: {
    channel: 'osuApi.beatmap',
    route: ROUTES.beatmap,
    read: (reads) => reads.beatmap,
    keptAt: (kept) => kept?.beatmap?.fetchedAt,
    without: (kept) => without(kept, 'beatmap'),
    anew: () => app.client.beatmap(MD5, { refresh: true }),
  },
  'best scores': {
    channel: 'osuApi.userBest',
    route: ROUTES.best,
    read: (reads) => reads.topPlays,
    keptAt: (kept) => kept?.topPlays?.fetchedAt,
    without: (kept) => without(kept, 'topPlays'),
    anew: () => app.client.userBest(USER_ID, 100, { refresh: true }),
  },
};

let root: string;
let app: ClientSetup;
/** The boards the clips name now. */
let wanted: BoardQuery[];
/** The page's reads on `channel` are answered only once `release` is called. */
let held: { channel: string; answered: Promise<void> } | null;
let release: () => void;
/** Told of each answer the page has had. */
let answered: (channel: string) => void;
const toast = vi.fn();

beforeEach(async () => {
  root = await makeTempRoot();
  app = setupClient(root);
  serve(app);
  wanted = [HD];
  held = null;
  answered = () => {};
  toast.mockReset();
  vi.spyOn(Date, 'now').mockImplementation(app.clock.now);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const bridge = bridgeTo(app);
  const invoke = async (channel: string, request: never) => {
    if (held?.channel === channel) await held.answered;
    const told = await (bridge.invoke as (c: string, r: never) => unknown)(channel, request);
    answered(channel);
    return told;
  };
  vi.stubGlobal('window', { ord: { invoke, on: () => () => {} } as unknown as OrdBridge });
});

afterEach(async () => {
  release?.();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await removeTempRoot(root);
});

function hold(channel: string): void {
  held = {
    channel,
    answered: new Promise((resolve) => {
      release = () => {
        held = null;
        resolve();
      };
    }),
  };
}

const sentTo = ({ route }: Kind) =>
  app.website.apiRequests().filter((request) => request.split('?')[0] === route).length;
const keptAt = (kind: Kind, { state }: Studio) => kind.keptAt(state.committed.website);
const readOf = (kind: Kind, { feed }: Studio) => kind.read(feed.reads!);

async function use(opened: Studio, board: BoardQuery): Promise<void> {
  wanted = [board];
  await opened.feed.ensure(clipBoards(wanted));
}

/** A studio that has had every part of the play and the HD board; `at` is when. */
async function open() {
  const opened = await openStudio(toast, undefined, { boards: () => clipBoards(wanted) });
  await opened.feed.topPlays();
  return { opened, at: app.clock.time };
}

async function keep(opened: Studio): Promise<void> {
  opened.keeper.setKeep(true);
  await idle(opened);
}

describe.each(Object.entries(KINDS))('%s', (name, kind) => {
  /** A project that keeps data without this answer, which the studio had long ago. */
  async function lacking() {
    const { opened, at } = await open();
    await keep(opened);
    app.clock.time += LONG;
    const { state, keeper } = opened;
    if (name === 'board') {
      // Not in use at the update, which therefore drops it.
      await use(opened, DEFAULT_BOARD_QUERY);
      keeper.update();
      await idle(opened);
    }
    const take = async () => {
      if (name === 'board') return use(opened, HD);
      state.commit({ website: kind.without(state.committed.website!) }, 'Without it');
    };
    return { opened, at, take };
  }

  it('remembered past its lifetime is asked for again when needed, and kept as the new one', async () => {
    const { opened, at, take } = await lacking();
    const sent = sentTo(kind);
    hold(kind.channel);
    const taken = take();
    await until(() => (readOf(kind, opened) as { state?: string } | null)?.state === 'expired');
    expect(readOf(kind, opened)).toMatchObject({ fetchedAt: at });
    await quietFor(100);
    expect(keptAt(kind, opened)).toBeUndefined();
    release();
    await taken;
    await until(() => keptAt(kind, opened) === app.clock.time);
    expect(readOf(kind, opened)).toMatchObject({ state: 'fresh', fetchedAt: app.clock.time });
    expect(sentTo(kind)).toBe(sent + 1);
  });

  it('past its lifetime stays shown as expired after a failure, and is not kept', async () => {
    const { opened, at, take } = await lacking();
    app.website.offline = new TypeError('fetch failed');
    await take();
    const expired = { state: 'expired', fetchedAt: at, reason: 'unreachable' };
    await until(() => (readOf(kind, opened) as { reason?: string }).reason === 'unreachable');
    expect(readOf(kind, opened)).toMatchObject(expired);
    await quietFor(100);
    expect(keptAt(kind, opened)).toBeUndefined();
    app.website.offline = null;
    opened.status.retry();
    await until(() => keptAt(kind, opened) === app.clock.time);
  });

  it.each([10 * MINUTE, LONG])(
    'being asked again after Keep off and on, %i ms later, is not taken old',
    async (later) => {
      const { opened, at } = await open();
      await keep(opened);
      app.clock.time += later;
      const newer = app.clock.time;
      // Within the lifetime only the application's cache has a newer one.
      if (later < LONG) await kind.anew();
      const { state, keeper } = opened;
      const before = state.committed.website!;
      if (name === 'board') await use(opened, DEFAULT_BOARD_QUERY);
      hold(kind.channel);
      keeper.setKeep(false);
      // The play is looked up again, and the project keeps data before the answer is in.
      await until(() => opened.feed.isAsking);
      state.commit({ website: kind.without(before) }, 'Without it');
      const used = name === 'board' ? use(opened, HD) : null;
      await until(() => opened.feed.isAsking);
      await quietFor(100);
      expect(keptAt(kind, opened)).not.toBe(at);
      release();
      await used;
      await until(() => keptAt(kind, opened) === newer);
    },
  );

  it('asked again of a slow website is waited for by the switch and by Keep', async () => {
    const { opened } = await open();
    await keep(opened);
    app.clock.time += LONG;
    const { state, keeper } = opened;
    hold(kind.channel);
    keeper.setKeep(false);
    await until(() => opened.feed.isAsking);
    expect(keeper.loading).toBe(true);
    keeper.setKeep(true);
    await quietFor(100);
    expect(keeper.busy).toBe('keeping');
    expect(state.committed.website).toBeUndefined();
    release();
    await idle(opened);
    expect(keptAt(kind, opened)).toBe(app.clock.time);
    expect(keeper.loading).toBe(false);
  });

  it('past its lifetime is kept by Keep while the website is away', async () => {
    const { opened, at } = await open();
    app.clock.time += LONG;
    app.website.offline = new TypeError('fetch failed');
    await keep(opened);
    expect(keptAt(kind, opened)).toBe(at);
  });
});

describe('a play looked at after the lifetimes of its answers', () => {
  it('complains of none of them while nobody was refused a newer one', async () => {
    const { opened } = await open();
    const { feed, state, status } = opened;
    status.follow();
    app.clock.time += LONG;
    expect(feed.reads!.player).toMatchObject({ state: 'expired', reason: null });
    expect(status.hint([{ section: 'board', needs: boardNeeds([HD]) }])).toBeNull();
    expect(status.badge(state.timeline)).toBeNull();
    // So that an export still says it is waiting.
    expect(feed.isWanting).toBe(true);
  });

  it('asks each of them again, once, also for an export', async () => {
    // The board the video draws, so that the export needs no other one.
    wanted = [DEFAULT_BOARD_QUERY];
    const { opened } = await open();
    const { feed, state, status } = opened;
    const sent = app.website.apiRequests().length;
    app.clock.time += LONG;
    expect(feed.leaderboardAsked(clipBoards(wanted))).toBe(false);
    // So that an export says it is waiting.
    expect(feed.waitsFor([])).toBe(true);
    await feed.ensure(clipBoards(wanted));
    await feed.topPlays();
    expect(app.website.apiRequests()).toHaveLength(sent + 4);
    expect(feed.leaderboardAsked(clipBoards(wanted))).toBe(true);
    await until(() => !feed.waitsFor([]));
    const fresh = { state: 'fresh', fetchedAt: app.clock.time };
    expect(feed.reads).toMatchObject({ beatmap: fresh, player: fresh, topPlays: fresh });
    expect(status.hint([{ section: 'board', needs: boardNeeds([HD]) }])).toBeNull();
    const job = await previewJobOnline(feed, {
      waiting: () => {},
      open: () => true,
      timeline: state.timeline,
      cardPlaces: () => feed.cardPlaces,
    });
    expect(typeof job).not.toBe('string');
    expect(app.website.apiRequests()).toHaveLength(sent + 4);
  });

  it('tells the studio when asking starts and ends, though the answer is the same', async () => {
    const { opened } = await open();
    const { feed, status } = opened;
    app.clock.time += LONG;
    app.website.offline = new TypeError('fetch failed');
    await feed.ensure(clipBoards(wanted));
    await feed.topPlays();
    const told = vi.fn();
    status.follow();
    status.subscribe(told);
    hold(KINDS.player!.channel);
    const asked = feed.askAgain();
    await until(() => feed.isAsking);
    expect(told).toHaveBeenCalled();
    await quietFor(100);
    const before = told.mock.calls.length;
    release();
    await asked;
    expect(told.mock.calls.length).toBeGreaterThan(before);
  });

  it('shows another board at once, and asks nothing of the one no longer used', async () => {
    const { opened } = await open();
    const { feed } = opened;
    app.clock.time += LONG;
    await app.client.leaderboard(BEATMAP_ID, [], 100);
    const sent = sentTo(KINDS.board!);
    hold('osuApi.user');
    wanted = [DEFAULT_BOARD_QUERY];
    const used = feed.ensure(clipBoards(wanted));
    await until(() => feed.pool!.boardFor(DEFAULT_BOARD_QUERY) !== null);
    release();
    await used;
    expect(sentTo(KINDS.board!)).toBe(sent);
  });

  it('asks the boards of the difficulty the website names now', async () => {
    const { opened } = await open();
    app.clock.time += LONG;
    const beatmapId = BEATMAP_ID + 1;
    const json = { ...(fixture('beatmap-lookup') as object), id: beatmapId };
    app.website.on(ROUTES.beatmap, { json });
    app.website.on(`GET /beatmaps/${beatmapId}/scores`, () => ({ json: fixture('leaderboard') }));
    await use(opened, HD);
    expect(opened.feed.reads!.boards).toMatchObject([{ state: 'fresh', value: { beatmapId } }]);
  });

  it('is to be loaded again once a part is old, though the board in use is not', async () => {
    const { opened } = await open();
    app.clock.time += 30 * MINUTE;
    await use(opened, DEFAULT_BOARD_QUERY);
    expect(opened.feed.leaderboardAsked(clipBoards(wanted))).toBe(true);
    app.clock.time += 40 * MINUTE;
    expect(opened.feed.leaderboardAsked(clipBoards(wanted))).toBe(false);
  });

  it('does not add to what is kept an old word that there is no such player', async () => {
    app.website.on(ROUTES.player, { status: 404, json: { error: null } });
    const { opened } = await open();
    await keep(opened);
    app.clock.time += LONG;
    const { state } = opened;
    hold('osuApi.user');
    state.commit({ website: without(state.committed.website!, 'player') }, 'Without it');
    await quietFor(100);
    expect(state.committed.website!.player).toBeUndefined();
    release();
    await until(() => state.committed.website!.player?.fetchedAt === app.clock.time);
  });

  it.each([
    ['beatmap', ROUTES.beatmap],
    ['player', ROUTES.player],
    ['board', ROUTES.board],
  ])('keeps the word that there is no such %s with the date it was had', async (part, route) => {
    app.website.on(route, { status: 404, json: { error: null } });
    const { opened, at } = await open();
    app.clock.time += 10 * MINUTE;
    await keep(opened);
    const kept = opened.state.committed.website!;
    const none = { value: null, fetchedAt: at };
    if (part === 'board') expect(kept.boards).toMatchObject([{ scores: null, fetchedAt: at }]);
    else expect(kept[part as 'beatmap' | 'player']).toEqual(none);
    const { reads } = opened.feed;
    const read = part === 'board' ? reads!.boards[0] : reads![part as 'beatmap' | 'player'];
    expect(read).toEqual({ state: 'none', fetchedAt: at });
  });

  it('asks again whether there is still no such player before keeping it so', async () => {
    app.website.on(ROUTES.player, { status: 404, json: { error: null } });
    const { opened } = await open();
    app.clock.time += LONG;
    serve(app);
    await keep(opened);
    expect(opened.state.committed.website!.player).toMatchObject({
      value: { userId: USER_ID },
      fetchedAt: app.clock.time,
    });
  });
});

describe('what was asked again is shown in the preview', () => {
  it('follows the setting of the lifetime', async () => {
    const before = loadPrefs();
    const { opened } = await open();
    const stateOf = () => opened.feed.reads!.player!.state;
    app.clock.time += 20 * MINUTE;
    expect(stateOf()).toBe('fresh');
    savePrefs({ ...before, apiRefreshMs: 15 * MINUTE });
    expect(stateOf()).toBe('expired');
    savePrefs({ ...before, apiRefreshMs: 360 * MINUTE });
    app.clock.time += 120 * MINUTE;
    expect(stateOf()).toBe('fresh');
    savePrefs(before);
  });

  it('gives the player, and the pictures of a board’s new players', async () => {
    wanted = [DEFAULT_BOARD_QUERY];
    const { opened } = await open();
    const { feed } = opened;
    app.clock.time += LONG;
    const user = fixture('user') as { statistics: object };
    const statistics = { ...user.statistics, global_rank: 7 };
    app.website.on(ROUTES.player, { json: { ...user, statistics } });
    const board = fixture('leaderboard') as { scores: { user: object }[] };
    const [first] = board.scores;
    const newcomer = { ...first!.user, id: 4242, avatar_url: 'https://a.ppy.sh/4242?1.png' };
    const scores = [{ ...first, user_id: 4242, user: newcomer }];
    app.website.on(ROUTES.board, { json: { ...board, scores } });
    await feed.renew();
    expect(feed.online!.player).toMatchObject({ globalRank: 7 });
    await until(() => feed.sources!.avatars.some((avatar) => avatar.userId === 4242));
  });

  it('gives the scenes the best scores', async () => {
    const { opened } = await open();
    const { feed } = opened;
    app.clock.time += 40 * MINUTE;
    // The rest are had anew, so that the best scores are alone in being old later.
    await KINDS.player!.anew();
    await KINDS.board!.anew();
    feed.website!.lookAgain();
    await feed.ensure(clipBoards(wanted));
    app.clock.time += 30 * MINUTE;
    app.website.on(ROUTES.best, { json: [] });
    const version = feed.boardsVersion;
    await feed.renew();
    expect(feed.boardsVersion).toBeGreaterThan(version);
    expect(feed.reads!.topPlays).toMatchObject({ state: 'fresh', value: [] });
  });
});

describe('Update now while the clock moves', () => {
  /** The clock moves by `step` once the page has its first answer on `channel`. */
  function moveClock(channel: string, step: number): void {
    let moved = false;
    answered = (on) => {
      if (on !== channel || moved) return;
      moved = true;
      app.clock.time += step;
    };
  }

  const datesOf = (kept: KeptWebsite) => [
    kept.beatmap?.fetchedAt,
    kept.player?.fetchedAt,
    kept.topPlays?.fetchedAt,
    ...kept.boards.map((board) => board.fetchedAt),
  ];

  /** A project with data of `at`, ten minutes before the update that is about to be made. */
  async function old() {
    const { opened, at } = await open();
    await keep(opened);
    app.clock.time += 10 * MINUTE;
    return { opened, at };
  }

  async function update(opened: Studio): Promise<KeptWebsite> {
    opened.keeper.update();
    await idle(opened);
    // What `grow` adds after an update comes in its own time.
    await quietFor(100);
    expect(toast).toHaveBeenCalledWith('Website data updated.', 'success');
    return opened.state.committed.website!;
  }

  it.each([
    ['is put back a second in the middle', 'osuApi.user', -1000],
    ['is put back a second after the last answer', 'osuApi.leaderboard', -1000],
    ['has two hours of sleep in the middle', 'osuApi.user', 120 * MINUTE],
  ])('takes every part it was answered when the clock %s', async (_how, channel, step) => {
    const { opened, at } = await old();
    const sent = app.website.apiRequests().length;
    moveClock(channel, step);
    const dates = datesOf(await update(opened));
    expect(dates).toHaveLength(4);
    for (const date of dates) expect(date).toBeGreaterThan(at + 5 * MINUTE);
    // Nothing was left out to be asked for once more.
    expect(app.website.apiRequests()).toHaveLength(sent + 4);
  });

  it('takes the word that the website no longer has the beatmap, and no board of before', async () => {
    const { opened, at } = await old();
    app.website.on(ROUTES.beatmap, { status: 404, json: { error: null } });
    moveClock('osuApi.user', -1000);
    const kept = await update(opened);
    expect(kept.beatmap).toMatchObject({ value: null });
    expect(kept.beatmap!.fetchedAt).toBeGreaterThan(at + 5 * MINUTE);
    expect(kept.boards).toEqual([]);
  });

  it('puts back no board of a difficulty that has lost its leaderboard', async () => {
    const { opened } = await old();
    const json = { ...(fixture('beatmap-lookup') as object), status: 'pending' };
    app.website.on(ROUTES.beatmap, { json });
    const kept = await update(opened);
    expect(kept.beatmap).toMatchObject({ value: { status: 'pending' } });
    expect(kept.boards).toEqual([]);
  });

  it('takes the word that the website no longer has the player', async () => {
    const { opened, at } = await old();
    app.website.on(ROUTES.player, { status: 404, json: { error: null } });
    moveClock('osuApi.user', -1000);
    const kept = await update(opened);
    expect(kept.player).toMatchObject({ value: null });
    expect(kept.player!.fetchedAt).toBeGreaterThan(at + 5 * MINUTE);
    expect(kept.topPlays).toBeUndefined();
  });
});
