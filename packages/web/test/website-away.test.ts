/**
 * The osu! website away while a play is drawn: what the play view, the studio, an export of the
 * playback and one made on the command line have of it then, and how many requests they send.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BOARD_QUERY, checkExportJob } from '@ord/core';
import type { BoardQuery, CardPlaceJudge, OsuBeatmap } from '@ord/core';
import { sampleReplayJob } from '../../../test-support/export-job.ts';
import {
  bridgeTo,
  fixture,
  makeTempRoot,
  removeTempRoot,
  setupClient,
} from '../../../test-support/website-application.ts';
import type { ClientSetup } from '../../../test-support/website-application.ts';
import { previewOnline } from '../src/export/job-online.ts';
import { previewJobOnline, replayOnline } from '../src/export/play-online.ts';
import { askThrough } from '../src/playback/online-play.ts';
import type { PlaybackSetup } from '../src/playback/playback-setup.ts';
import type { BoardsFor, WidgetPlay } from '../src/playback/widget-sources.ts';
import { projectBoards } from '../src/playback/project-boards.ts';
import { loadPlayScenes } from '../src/studio/preview/play-scenes.ts';
import { newTimeline } from './project-fixtures.ts';
import { clipBoards } from './clip-boards.ts';
import { MD5, PLAYER, ROUTES, TARGET, exportPlay, openPlay, serve } from './website-play.ts';

const MONTH = 31 * 24 * 3600_000;
const HIDDEN: BoardQuery = {
  ...DEFAULT_BOARD_QUERY,
  mods: { ...DEFAULT_BOARD_QUERY.mods, mode: 'custom', combos: ['HD'], hd: false },
};

let root: string;
let app: ClientSetup;

beforeEach(async () => {
  root = await makeTempRoot();
  app = setupClient(root);
  vi.spyOn(Date, 'now').mockImplementation(app.clock.now);
  serve(app);
  vi.stubGlobal('window', { ord: bridgeTo(app) });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await removeTempRoot(root);
});

/** A playback of a replay of the player, its website's data in or not had. */
async function playView(more: Partial<WidgetPlay> = {}) {
  const played = openPlay(more);
  await played.feed.settled;
  return played;
}

type PlayView = Awaited<ReturnType<typeof playView>>;

const studio = async ({
  feed,
  setup,
  result,
}: Omit<PlayView, 'setup'> & { setup: Pick<PlaybackSetup, 'data' | 'rules' | 'replay'> }) =>
  (await loadPlayScenes({
    setup,
    target: TARGET,
    signal: new AbortController().signal,
    bestScores: true,
    session: () => ({ widgetSources: feed.sources, widgetFeed: feed, result }) as never,
  }))!.data;

const TIMELINE = newTimeline();

async function exported({ feed }: Pick<PlayView, 'feed'>, waiting = () => {}) {
  const told = await previewJobOnline(feed, {
    waiting,
    open: () => true,
    timeline: TIMELINE,
    cardPlaces: () => feed.cardPlaces,
  });
  if (typeof told === 'string') throw new Error(told);
  return told.online;
}

const savedFrame = ({ feed }: PlayView) =>
  previewOnline(askThrough(window.ord!), feed, TIMELINE, {
    waiting: () => {},
    open: () => true,
    boards: () => [DEFAULT_BOARD_QUERY],
  });

const commandLine = async () => {
  const beatmap = { setId: TARGET.setId, md5: MD5 };
  return (await replayOnline('imported:r1', beatmap, TIMELINE, exportPlay())).online;
};

/** What every entrance has of the website for the play. */
async function everywhere() {
  const played = await playView();
  const { sources } = played.feed;
  const inStudio = await studio(played);
  const reads = played.feed.reads!;
  const inExport = await exported(played);
  return {
    reads,
    view: {
      player: sources!.player,
      scores: sources!.boards(DEFAULT_BOARD_QUERY)?.scores,
      page: sources!.playText,
    },
    studio: { online: inStudio.online, beatmap: inStudio.beatmap, player: inStudio.player },
    export: inExport,
    commandLine: await commandLine(),
  };
}

describe('a play whose kept data of the website has expired', () => {
  it('is drawn and exported with it everywhere while the website is away', async () => {
    const { client, website, clock } = app;
    const had = clock.time;
    const { reads: _, ...fresh } = await everywhere();
    // Every entrance shares one request for each question.
    expect(website.apiRequests()).toHaveLength(4);
    expect(fresh.view.scores!.length).toBeGreaterThan(0);
    expect(fresh.studio.online!.topPlays.length).toBeGreaterThan(0);
    expect(fresh.export.topPlays!.length).toBeGreaterThan(0);

    clock.time += MONTH;
    website.offline = new TypeError('fetch failed');
    const { reads, ...away } = await everywhere();
    expect(away).toEqual(fresh);
    expect(away.commandLine.boards).toEqual(away.export.boards);
    expect(away.commandLine.topPlays).toEqual(away.export.topPlays);
    const expired = { state: 'expired', fetchedAt: had, reason: 'unreachable' };
    expect(reads).toMatchObject({ beatmap: expired, player: expired, topPlays: expired });
    expect(reads.boards).toMatchObject([expired]);
    // What does not belong to a play has the error, as before.
    await expect(client.beatmap(MD5)).rejects.toMatchObject({ code: 'API_UNREACHABLE' });
  });

  it('is asked for once by a playback, and once more by each export of it', async () => {
    const { website, clock } = app;
    await everywhere();
    clock.time += MONTH;
    website.offline = new TypeError('fetch failed');
    const before = website.sent.length;
    const played = await playView();
    await studio(played);
    // The beatmap, the player, the board, the best scores.
    expect(website.sent.length - before).toBe(4);
    // A frame saved meanwhile and another look of the studio ask nothing.
    await savedFrame(played);
    await studio(played);
    expect(website.sent.length - before).toBe(4);
    const waiting = vi.fn();
    await exported(played, waiting);
    expect(website.sent.length - before).toBe(8);
    expect(waiting).toHaveBeenCalledOnce();
  });

  it('is replaced by what the website has once it is back, by one request for each part', async () => {
    const { website, clock } = app;
    await everywhere();
    clock.time += MONTH;
    website.offline = new TypeError('fetch failed');
    const played = await playView();
    await studio(played);
    const { feed } = played;
    const version = feed.boardsVersion;
    const heard = vi.fn();
    feed.onBoardsChange(heard);
    website.offline = null;
    website.on(ROUTES.beatmap, {
      json: { ...fixture('beatmap-lookup'), passcount: 99 },
    });
    const before = website.apiRequests().length;
    expect(feed.isWanting).toBe(true);
    await feed.askAgain();
    expect(website.apiRequests().length - before).toBe(4);
    expect(feed.isWanting).toBe(false);
    const now = { state: 'fresh', fetchedAt: clock.time };
    expect(feed.reads).toMatchObject({ beatmap: now, player: now, topPlays: now, boards: [now] });
    expect((await exported(played)).beatmap?.passCount).toBe(99);
    expect(feed.boardsVersion).toBeGreaterThan(version);
    expect(heard).toHaveBeenCalled();
    // All of it is fresh: asking again sends nothing.
    await feed.askAgain();
    expect(website.apiRequests().length - before).toBe(4);
  });
});

describe('a leaderboard the website is asked for', () => {
  const combos = ['DT'];
  const filtered: BoardQuery = { ...HIDDEN, mods: { ...HIDDEN.mods, combos, hd: true } };

  it('sends its requests once: a play opened again has what the API client keeps', async () => {
    const { website } = app;
    const boards = clipBoards([filtered]);
    await playView({ boards });
    expect(website.apiRequests().filter((request) => request.includes('/scores?'))).toHaveLength(4);
    const before = website.sent.length;
    const { feed } = await playView({ boards });
    expect(feed.reads!.boards.map((read) => read?.state)).toEqual(Array(4).fill('fresh'));
    expect(website.sent.length).toBe(before);
  });

  it('is in a job without its scores when it could not be had, and the job is a valid one', async () => {
    app.website.on(ROUTES.board, { status: 503, json: {} });
    const online = await exported(await playView());
    expect(online.beatmap).not.toBeNull();
    expect(online.boards).toMatchObject([{ scores: null }]);
    expect(checkExportJob({ ...sampleReplayJob(), online })).toBeNull();
  });
});

describe('a play whose beatmap could not be looked up', () => {
  const failLookup = () => app.website.on(ROUTES.beatmap, { status: 503, json: {} });
  const recover = () => app.website.on(ROUTES.beatmap, () => ({ json: fixture('beatmap-lookup') }));

  it('has its page and its board once it is asked again, the parts it has left alone', async () => {
    failLookup();
    const played = await playView();
    const { feed } = played;
    expect(feed.sources!.boards(DEFAULT_BOARD_QUERY)).toBeNull();
    expect(feed.reads).toMatchObject({
      beatmap: { state: 'missing', reason: 'other' },
      player: { state: 'fresh' },
      topPlays: null,
      boards: [],
    });
    recover();
    const before = app.website.apiRequests().length;
    await feed.askAgain();
    expect(app.website.apiRequests().slice(before)).toEqual([
      expect.stringContaining('/beatmaps/lookup'),
      expect.stringContaining('/beatmaps/9000001/scores'),
    ]);
    expect(feed.sources!.boards(DEFAULT_BOARD_QUERY)!.scores.length).toBeGreaterThan(0);
    expect((await studio(played)).beatmap).toEqual((await studio(await playView())).beatmap);
    expect(feed.online!.beatmap).toMatchObject({
      beatmapId: 9000001,
    } satisfies Partial<OsuBeatmap>);
  });

  it('has them in an export, and when it is opened again', async () => {
    failLookup();
    const played = await playView();
    recover();
    const online = await exported(played);
    expect(online.beatmap?.beatmapId).toBe(9000001);
    expect(online.boards[0]!.scores!.length).toBeGreaterThan(0);
    failLookup();
    // Kept now: the playback opened next needs no lookup.
    expect((await playView()).feed.reads?.beatmap).toMatchObject({ state: 'fresh' });
  });

  it('has the board of a card that draws its place only with the beatmap', async () => {
    failLookup();
    const card = {} as Parameters<CardPlaceJudge>[0];
    const boards: BoardsFor = (draws) =>
      clipBoards(draws === undefined || draws(card, 'horizontal') ? [DEFAULT_BOARD_QUERY] : []);
    const { feed } = await playView({
      boards,
      cardPlaces:
        ({ online }) =>
        () =>
          online.beatmap !== null,
    });
    recover();
    await feed.askAgain();
    expect(feed.reads!.boards).toMatchObject([{ state: 'fresh' }]);
    expect(feed.cardPlaces!(card, 'horizontal')).toBe(true);
  });

  it('has the boards of the project as it is by then', async () => {
    failLookup();
    const { feed } = await playView();
    let wanted = [DEFAULT_BOARD_QUERY];
    await feed.ensure(() => clipBoards(wanted));
    wanted = [HIDDEN];
    recover();
    await feed.askAgain();
    expect(feed.sources!.boards(HIDDEN)).not.toBeNull();
    expect(feed.reads!.boards.length).toBeGreaterThan(0);
  });
});

describe('what became of the parts of a play', () => {
  it('is told when only the reason or the date of a part changes, with nothing drawn again', async () => {
    const { website, clock } = app;
    await everywhere();
    clock.time += MONTH;
    website.offline = new TypeError('fetch failed');
    const { feed } = await playView();
    const drawn = vi.fn();
    const told = vi.fn();
    feed.onReadsChange(told);
    website.offline = null;
    website.on(ROUTES.player, { status: 503, json: {} });
    website.on(ROUTES.beatmap, { status: 503, json: {} });
    website.on(ROUTES.board, { status: 503, json: {} });
    await feed.askAgain();
    expect(feed.reads!.player).toMatchObject({ state: 'expired', reason: 'other' });
    // The beatmap, the player and the board.
    expect(told).toHaveBeenCalledTimes(3);
    feed.onBoardsChange(drawn);
    const { boardsVersion } = feed;
    website.on(ROUTES.player, () => ({ json: fixture('user') }));
    await feed.askAgain();
    expect(feed.reads!.player).toMatchObject({ state: 'fresh', fetchedAt: clock.time });
    expect(told).toHaveBeenCalledTimes(4);
    // The profile itself says when it was had, which nothing draws.
    expect(feed.boardsVersion - boardsVersion).toBeLessThanOrEqual(1);
  });

  it('is told once the play is shown, and when boards already known are asked for', async () => {
    const { feed } = openPlay();
    const boards: (number | undefined)[] = [];
    feed.onReadsChange(() => boards.push(feed.reads?.boards.length));
    await feed.settled;
    expect(boards).toEqual([1]);
    await feed.ensure(clipBoards([DEFAULT_BOARD_QUERY, HIDDEN]));
    boards.length = 0;
    const before = app.website.sent.length;
    await feed.ensure(clipBoards([DEFAULT_BOARD_QUERY]));
    expect(app.website.sent).toHaveLength(before);
    expect(boards).toEqual([1]);
  });

  it('is told when a beatmap turns out to have no leaderboard', async () => {
    const { website, clock } = app;
    await playView();
    clock.time += MONTH;
    website.offline = new TypeError('fetch failed');
    const { feed } = await playView();
    expect(feed.reads!.boards).toHaveLength(1);
    let boards: number | undefined;
    feed.onReadsChange(() => (boards = feed.reads?.boards.length));
    website.offline = null;
    website.on(ROUTES.beatmap, { status: 404, json: { error: null } });
    await feed.askAgain();
    expect(feed.reads!.boards).toEqual([]);
    expect(boards).toBe(0);
  });

  it('is told when other boards are asked for, and not after the listener has left', async () => {
    const { feed } = await playView();
    const told = vi.fn();
    const stop = feed.onReadsChange(told);
    await feed.ensure(clipBoards([DEFAULT_BOARD_QUERY, HIDDEN]));
    expect(told).toHaveBeenCalled();
    told.mockClear();
    stop();
    await feed.ensure(clipBoards([DEFAULT_BOARD_QUERY]));
    expect(told).not.toHaveBeenCalled();
  });
});

describe('a play that lacks one part of the website’s data', () => {
  it('has its player, whose own replays show their picture, once asked again', async () => {
    app.website.on(ROUTES.player, { status: 503, json: {} });
    const { invoke } = window.ord!;
    const counts = { n300: 1, n100: 0, n50: 0, geki: 0, katu: 0, miss: 0 };
    const replay = {
      ...{ id: `imported:${'1'.repeat(32)}`, fileName: 'a.osr', beatmapMd5: MD5 },
      ...{ playerName: PLAYER, client: 'stable', version: 20260101, mods: [], timestamp: 0 },
      ...{ counts, score: 1, maxCombo: 1, perfect: true, pp: 1 },
    };
    window.ord!.invoke = ((channel: string, request: never) =>
      channel === 'library.listReplays'
        ? Promise.resolve({ ok: true, value: [replay] })
        : invoke(channel as never, request)) as typeof invoke;
    const own: BoardQuery = { ...DEFAULT_BOARD_QUERY, scoresFrom: 'local' };
    const { feed } = await playView({ boards: clipBoards([own]) });
    const picture = () => feed.rowsOf(own)!.find(({ row }) => !row.live)!.row.pictureOf;
    expect(feed.sources!.player).toBeNull();
    expect(picture()).toBeUndefined();
    app.website.on(ROUTES.player, () => ({ json: fixture('user') }));
    await feed.askAgain();
    expect(feed.sources!.player?.username).toBe(PLAYER);
    expect(picture()).toBe((fixture('user') as { id: number }).id);
  });

  it('asks for no picture of its cards while its difficulty is not known', async () => {
    const cover = 'https://assets.ppy.sh/user-profile-covers/61/made-up.jpg';
    app.website.on(ROUTES.player, { json: { ...fixture('user'), cover: { url: cover } } });
    const played = await playView();
    expect(played.feed.sources!.player!.coverUrl).toBe(cover);
    const { invoke } = window.ord!;
    const asked: string[] = [];
    window.ord!.invoke = ((channel: string, request: never) => {
      asked.push(channel);
      return invoke(channel as never, request);
    }) as typeof invoke;
    const unknown = { ...played.setup, replay: null };
    expect((await studio({ ...played, setup: unknown })).player).not.toBeNull();
    expect(asked).toContain('library.listBeatmapSets');
    expect(asked.filter((channel) => channel.startsWith('osuApi.'))).toEqual([]);
  });

  it('has its scenes made again once the best scores are had', async () => {
    app.website.on(ROUTES.best, { status: 503, json: {} });
    const played = await playView();
    expect((await studio(played)).online!.topPlays).toEqual([]);
    const { feed } = played;
    const version = feed.boardsVersion;
    const heard = vi.fn();
    feed.onBoardsChange(heard);
    await feed.askAgain();
    expect(feed.boardsVersion).toBe(version);
    app.website.on(ROUTES.best, () => ({ json: fixture('user-best') }));
    await feed.askAgain();
    expect(feed.boardsVersion).toBeGreaterThan(version);
    expect(heard).toHaveBeenCalledOnce();
    expect((await studio(played)).online!.topPlays.length).toBeGreaterThan(0);
  });

  it('is drawn from other sources once the board is had', async () => {
    app.website.on(ROUTES.board, { status: 503, json: {} });
    const { feed } = await playView();
    const { sources } = feed;
    app.website.on(ROUTES.board, () => ({ json: fixture('leaderboard') }));
    await feed.askAgain();
    expect(feed.sources).not.toBe(sources);
    expect(feed.sources!.boards(DEFAULT_BOARD_QUERY)!.scores.length).toBeGreaterThan(0);
  });
});

describe('a play the website knows nothing of', () => {
  it('is told apart from one it could not be asked about', async () => {
    const { website } = app;
    const none = { status: 404, json: { error: null } };
    website.on(ROUTES.beatmap, none);
    website.on(ROUTES.player, none);
    const { feed } = await playView();
    expect(feed.reads).toMatchObject({ beatmap: { state: 'none' }, player: { state: 'none' } });
    const before = website.sent.length;
    expect(feed.isWanting).toBe(false);
    await feed.askAgain();
    expect(website.sent).toHaveLength(before);
  });

  it('has nothing while the osu! API is not connected, and sends nothing', async () => {
    app = setupClient(root, { stored: null });
    vi.spyOn(Date, 'now').mockImplementation(app.clock.now);
    vi.stubGlobal('window', { ord: bridgeTo(app) });
    const played = await playView({ boards: () => projectBoards(TIMELINE, 'horizontal') });
    const missing = { state: 'missing', reason: 'notConfigured' };
    expect(played.feed.reads).toMatchObject({ beatmap: missing, player: missing });
    const waiting = vi.fn();
    const online = await exported(played, waiting);
    expect(online).toMatchObject({ beatmap: null, player: null, topPlays: null });
    expect(app.website.sent).toEqual([]);
    // Nothing is on its way that the user would be told to wait for.
    expect(waiting).not.toHaveBeenCalled();
  });
});
