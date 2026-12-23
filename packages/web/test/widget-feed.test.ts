/**
 * The player's online data of a play (`feedWidgets`, `WidgetFeed`) and what a job keeps of it
 * (`previewOnline`, `jobOnline`, `drawnAvatars`): the widgets show as soon as the website has
 * answered, with the players' initials, and the pictures replace them as they arrive; a job is
 * made only once all of it has settled (or not at all), with the best scores only when the video
 * shows scenes, and only the pictures its video draws; pictures deleted with the API cache are
 * downloaded again before a job names them. Every name and number is made up.
 */
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  DEFAULT_BOARD_QUERY,
  applyBuiltinLayoutPreset,
  boardRows,
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_STYLES,
  createRules,
  modsFilterFromOptions,
  parseBeatmap,
  processBeatmap,
} from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type {
  AddedRow,
  BoardQuery,
  ExportBoard,
  ExportLocal,
  IpcChannel,
  IpcRequest,
  IpcResult,
  OrdBridge,
  OsuScore,
  Replay,
  ReplayInfo,
} from '@ord/core';
import { replyOn } from '../../../test-support/website-answer.ts';
import { osuFile } from '../../../test-support/osu-file.ts';
import { SAMPLE_USER, sampleScore } from '../../../test-support/scene-data.ts';
import { drawnAvatars, jobOnline, previewOnline } from '../src/export/job-online.ts';
import { apiCacheCleared } from '../src/playback/api-cache.ts';
import { BoardPool } from '../src/playback/board-pool.ts';
import { askThrough, loadTopPlays } from '../src/playback/online-play.ts';
import type { PlayData } from '../src/playback/load.ts';
import { WidgetFeed, feedWidgets } from '../src/playback/widget-sources.ts';
import { newTimeline } from './project-fixtures.ts';
import { quietFor, until, untilTurns } from '../../../test-support/timing.ts';
import { clipBoards } from './clip-boards.ts';
import { PlayWebsite } from '../src/playback/play-website.ts';

const MD5 = 'abcdef0123456789'.repeat(2);
const PLAYER = { ...SAMPLE_USER, avatarUrl: 'https://a.ppy.sh/4242?1.png' };
const RIVAL: OsuScore = (() => {
  const score = sampleScore(700, { userId: 77, username: 'Fake Rival', beatmapId: 9001 });
  return { ...score, user: { ...score.user, avatarUrl: 'https://a.ppy.sh/77?1.png' } };
})();
const TOP: OsuScore[] = [sampleScore(800, { beatmapId: 1 })];

/** What a bridge's `leaderboard` answers for a request that fails. */
const FAILS = Symbol('fails');

/**
 * A bridge with the website's answers for the play; the pictures come when `release` is called.
 * `asked` lists the channels asked, in order.
 */
function bridge(
  options: {
    leaderboard?: (request: { mods: string[] }) => unknown;
    /** More answers (the pp calculator's, say). */
    more?: Partial<Record<IpcChannel, (request: never) => unknown>>;
  } = {},
) {
  const asked: { channel: IpcChannel; request: unknown }[] = [];
  let release = () => {};
  let answered = 0;
  let pictures = new Promise<void>((resolve) => {
    release = resolve;
  });
  const answers: Partial<Record<IpcChannel, (request: never) => unknown>> = {
    'osuApi.status': () => ({ state: 'connected' }),
    'osuApi.beatmap': () => ({ beatmapId: 9001, beatmapsetId: 3001, status: 'ranked' }),
    'osuApi.leaderboard': (request: { mods: string[] }) =>
      options.leaderboard?.(request) ?? {
        beatmapId: 9001,
        mods: [],
        scores: [RIVAL],
        fetchedAt: 0,
      },
    'osuApi.user': () => PLAYER,
    'osuApi.userBest': () => TOP,
    'library.listSkins': () => [],
    ...options.more,
  };
  const ord: Pick<OrdBridge, 'invoke'> = {
    invoke: async <C extends IpcChannel>(channel: C, request: IpcRequest<C>) => {
      asked.push({ channel, request });
      if (channel === 'osuApi.pictures') {
        await pictures;
        answered++;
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
      const value = answer(request as never);
      if (value === FAILS) {
        return { ok: false, error: { code: 'API_RATE_LIMITED', message: 'x' } } as IpcResult<never>;
      }
      return { ok: true, value: replyOn(channel, value) } as IpcResult<never>;
    },
  };
  return {
    ord,
    asked,
    channels: () => asked.map((entry) => entry.channel),
    release: () => release(),
    /** The next pictures wait again; the returned function lets those held by this call go. */
    hold: () => {
      let gate = () => {};
      pictures = new Promise<void>((resolve) => {
        gate = resolve;
        release = resolve;
      });
      return gate;
    },
    /** How many requests for pictures were answered. */
    pictureAnswers: () => answered,
  };
}

/** Feeds a play of the made-up player into a new feed. */
function feed(
  ord: Pick<OrdBridge, 'invoke'>,
  notice?: (message: string) => void,
  events: Parameters<typeof feedWidgets>[1] = [],
): WidgetFeed {
  vi.stubGlobal('window', { ord });
  const parsed = parseBeatmap(osuFile({ hitObjects: ['100,100,1000,1,0'] }), 'stable');
  const rules = createRules({ client: 'stable', mods: [] });
  const fed = new WidgetFeed(notice);
  feedWidgets(fed, events, {
    data: { parsed, beatmap: processBeatmap(parsed, { mods: [] }) } as PlayData,
    rules,
    target: { setId: 'imported:set', filename: 'a.osu', skinId: 'builtin:clean' },
    replay: { beatmapMd5: MD5, playerName: PLAYER.username } as Replay,
    startTime: 0,
    playedAt: 0,
    boards: clipBoards([DEFAULT_BOARD_QUERY]),
  });
  return fed;
}

/** `timeline` without its cards and failure effects. */
function withoutScenes(timeline: EditTimeline): EditTimeline {
  return {
    ...timeline,
    video: timeline.video.map((track) => ({
      ...track,
      clips: track.clips.filter((clip) => clip.kind !== 'scene' && clip.kind !== 'fail'),
    })),
  };
}

const byNumber = (a: number, b: number): number => a - b;

const WITH_SCENES = newTimeline();
const NO_SCENES = withoutScenes(WITH_SCENES);

afterEach(() => vi.unstubAllGlobals());

describe('the widgets’ online data', () => {
  it('shows before the pictures, which replace the initials as they come', async () => {
    const website = bridge();
    const fed = feed(website.ord);
    await untilTurns(() => fed.sources !== null);
    // The website has answered; the pictures are still coming: initials meanwhile.
    expect(fed.sources?.boards(DEFAULT_BOARD_QUERY)?.scores).toEqual([RIVAL]);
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
    const pictures = () => website.channels().filter((channel) => channel === 'osuApi.pictures');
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
    const pictures = () => website.channels().filter((channel) => channel === 'osuApi.pictures');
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
  it('waits for the preview’s to settle, and is made without the pictures that take too long', async () => {
    const website = bridge();
    const fed = feed(website.ord);
    const ask = askThrough(website.ord);
    const waiting = vi.fn();
    const open = () => true;
    expect(
      await previewOnline(ask, fed, NO_SCENES, {
        waiting,
        open,
        boards: [DEFAULT_BOARD_QUERY],
        waitMs: 50,
      }),
    ).toMatchObject({ player: PLAYER, avatars: [], boards: [{ scores: [RIVAL] }] });
    expect(waiting).toHaveBeenCalledOnce();
    const later = previewOnline(ask, fed, NO_SCENES, {
      waiting,
      open,
      boards: [DEFAULT_BOARD_QUERY],
      waitMs: 10_000,
    });
    website.release();
    const online = await later;
    expect(online).toMatchObject({
      boards: [expect.objectContaining({ scores: [RIVAL] })],
      player: PLAYER,
      topPlays: null,
    });
    expect(typeof online === 'object' && online.avatars).toHaveLength(2);
    // Settled: nothing to say.
    await previewOnline(ask, fed, NO_SCENES, {
      waiting,
      open,
      boards: [DEFAULT_BOARD_QUERY],
    });
    expect(waiting).toHaveBeenCalledTimes(2);
  });

  it('is no job’s once the playback was closed while it waited', async () => {
    const website = bridge();
    const fed = feed(website.ord);
    const ask = askThrough(website.ord);
    let open = true;
    const later = previewOnline(ask, fed, NO_SCENES, {
      waiting: () => {},
      open: () => open,
      boards: [DEFAULT_BOARD_QUERY],
    });
    open = false;
    website.release();
    expect(await later).toBe('closed');
    // Without a feed too, and on time running out.
    expect(
      await previewOnline(ask, null, NO_SCENES, {
        waiting: () => {},
        open: () => false,
        boards: [DEFAULT_BOARD_QUERY],
      }),
    ).toBe('closed');
    const slow = feed(bridge().ord);
    expect(
      await previewOnline(ask, slow, NO_SCENES, {
        waiting: () => {},
        open: () => false,
        boards: [DEFAULT_BOARD_QUERY],
        waitMs: 10,
      }),
    ).toBe('closed');
  });

  it('keeps the best scores only for a video with scenes', async () => {
    const website = bridge();
    const ask = askThrough(website.ord);
    const parts = { beatmap: null, player: PLAYER, avatars: [] };
    const best = () => loadTopPlays(new PlayWebsite(website.ord), PLAYER);
    expect((await jobOnline(ask, parts, best, [], NO_SCENES)).topPlays).toBeNull();
    expect(website.channels()).toEqual([]);
    const scenes = WITH_SCENES;
    expect((await jobOnline(ask, parts, best, [], scenes)).topPlays).toEqual(TOP);
    expect(await jobOnline(ask, null, best, [], scenes)).toEqual({
      beatmap: null,
      boards: [],
      player: null,
      topPlays: null,
      avatars: [],
      pictures: [],
    });
  });

  it('keeps only the pictures its video draws', () => {
    const online = {
      boards: [
        {
          filter: JSON.stringify({ mode: 'global', combos: [], hd: true, sd: true, pf: true }),
          order: null,
          scores: [RIVAL],
          incomplete: false,
          limits: [],
        },
      ],
      player: PLAYER,
      avatars: [
        { userId: 4242, sha256: 'a'.repeat(64) },
        { userId: 77, sha256: 'b'.repeat(64) },
      ],
    };
    const showcase = BUILTIN_LAYOUT_PRESETS.find((preset) => preset.id === 'builtin:showcase')!;
    const boards = withoutScenes(
      newTimeline(applyBuiltinLayoutPreset(showcase, BUILTIN_STYLES).tracks),
    );
    // The leaderboard with avatars: every player's.
    expect(drawnAvatars(online, boards)).toEqual(online.avatars);
    // Its avatars off, and no other element with a picture: none.
    const off = structuredClone(boards);
    for (const clip of elementClipsOf(off)) {
      if (clip.type === 'leaderboard') clip.options = { ...clip.options, avatar: false };
      if (clip.type === 'mapInfo') clip.disabled = true;
    }
    expect(drawnAvatars(online, off)).toEqual([]);
    // The player info: the player's alone; scenes too.
    const own = NO_SCENES;
    expect(drawnAvatars(online, own)).toEqual([online.avatars[0]]);
    const hidden = structuredClone(own);
    for (const clip of elementClipsOf(hidden)) {
      if (clip.type === 'playerInfo') clip.disabled = true;
    }
    expect(drawnAvatars(online, hidden)).toEqual([]);
    // With the cards, which show it, the player's picture is drawn whatever the elements say.
    const cards = structuredClone(WITH_SCENES);
    for (const clip of elementClipsOf(cards)) {
      if (clip.type === 'playerInfo') clip.disabled = true;
    }
    expect(drawnAvatars(online, cards)).toEqual([online.avatars[0]]);
  });
});

describe('the rows a clip added, without the osu! API', () => {
  const row = (id: string, name: string): AddedRow => ({
    id,
    name,
    score: 1000,
    accuracy: 0.9,
    combo: 1,
    mods: '',
    pp: 10,
  });
  const rows = { edits: {}, added: [row('one', 'Player one'), row('two', 'Player two')] };
  const withRows: BoardQuery = { ...DEFAULT_BOARD_QUERY, rows };

  it('are drawn and listed for that clip alone; unticked, they are listed only', async () => {
    const website = bridge({ more: { 'osuApi.status': () => ({ state: 'notConfigured' }) } });
    const fed = feed(website.ord);
    await fed.settled;
    const names = (query: BoardQuery) => fed.rowsOf(query)?.map((entry) => entry.row.username);
    expect(names(withRows)).toEqual(['Player one', 'Player two']);
    expect(fed.sources!.boards(withRows)).not.toBeNull();
    expect(fed.sources!.boards(DEFAULT_BOARD_QUERY)).toBeNull();
    expect(fed.rowsOf(DEFAULT_BOARD_QUERY)).toBeNull();

    const off = { 'a:one': { shown: false }, 'a:two': { shown: false } };
    const unticked: BoardQuery = { ...withRows, rows: { ...rows, edits: off } };
    expect(fed.sources!.boards(unticked)).toBeNull();
    expect(names(unticked)).toEqual(['Player one', 'Player two']);
    expect(fed.orderOf(unticked)).toBe(fed.orderOf(withRows));
    expect(website.channels().filter((channel) => channel.startsWith('osuApi.'))).toEqual([
      'osuApi.status',
    ]);
  });
});

describe('the boards follow the project', () => {
  /** The website's answer for a request: a player per mods asked, so that boards differ by filter. */
  const boardFor = (request: { mods: string[] }) => {
    const text = request.mods.join('');
    const user = [...text].reduce((sum, char) => sum + char.charCodeAt(0), 500);
    const score = sampleScore(900, { userId: user, username: `Fake ${text}`, beatmapId: 9001 });
    return {
      beatmapId: 9001,
      mods: request.mods,
      scores: [
        {
          ...score,
          user: { ...score.user, avatarUrl: `https://a.ppy.sh/${user}?1.png` },
          legacyTotalScore: 900,
          mods: request.mods.map((acronym) => ({ acronym })),
        },
      ],
      fetchedAt: 0,
    };
  };
  const dt = (extra: Record<string, boolean> = {}): BoardQuery => ({
    order: 'score',
    size: 100,
    mods: modsFilterFromOptions({ modsMode: 'custom', modsCombos: 'DT', ...extra }),
  });
  const everyone: BoardQuery = { ...DEFAULT_BOARD_QUERY, order: 'score' };
  /** The players of the board `query` names as the widgets draw it. */
  const names = (fed: WidgetFeed, query: BoardQuery = DEFAULT_BOARD_QUERY): string[] | undefined =>
    fed.sources?.boards(query)?.scores.map((score) => score.user.username);
  const filtered = (request: { mods: string[] }) =>
    request.mods.length === 0 ? undefined : boardFor(request);

  describe('the player’s own uploaded score', () => {
    /** The play's own score on the website: a stable play without mods, of the calculator's pp. */
    const OWN: OsuScore = {
      ...sampleScore(40.2, { beatmapId: 9001 }),
      mods: [],
      legacyScoreId: 5,
      legacyTotalScore: 123,
    };
    const calculator = {
      'pp.difficulty': () => ({
        starRating: 3,
        maxCombo: 1,
        ssPp: 50,
        timedStars: [],
        strains: { sectionMs: 400, startTime: 0, skills: {} },
        calculatorVersion: '1',
      }),
      'pp.play': () => ({ points: [], finalPp: 40, fcPp: 45, ssPp: 50, calculatorVersion: '1' }),
    };
    const board = (request: { mods: string[] }) => ({
      beatmapId: 9001,
      mods: request.mods,
      scores: [RIVAL, OWN],
      fetchedAt: 0,
    });
    const pp = (): BoardQuery => ({
      order: 'pp',
      size: 100,
      mods: modsFilterFromOptions({ modsMode: 'custom', modsCombos: 'DT' }),
    });

    it('is left off the board when the board is loaded and loaded again for another filter', async () => {
      const website = bridge({ leaderboard: board, more: calculator });
      website.release();
      const fed = feed(website.ord);
      await fed.settled;
      expect(names(fed)).toEqual(['Fake Rival']);
      await fed.ensure(clipBoards([DEFAULT_BOARD_QUERY, pp()]));
      expect(names(fed, pp())).toEqual(['Fake Rival']);
      expect(fed.sources?.boards(pp())?.filter).toBe('DT');
      // A job keeps the website's board as it came; its sources leave the play off again.
      expect(fed.pool!.merged(pp())!.scores!.map((score) => score.user.username)).toEqual([
        'Fake Rival',
        'Sample Player',
      ]);
    });

    it('stays on the board of a play that failed, which is not that score', async () => {
      const website = bridge({ leaderboard: board, more: calculator });
      website.release();
      const fed = feed(website.ord, undefined, [{ type: 'failed', time: 1 }]);
      await fed.settled;
      expect(names(fed)).toEqual(['Fake Rival', 'Sample Player']);
      await fed.ensure(clipBoards([DEFAULT_BOARD_QUERY, pp()]));
      expect(names(fed, pp())).toContain('Sample Player');
    });
  });

  it('loads the boards a clip asks for besides the first, with the filter text and the pictures', async () => {
    const website = bridge({ leaderboard: filtered });
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    expect(names(fed)).toEqual(['Fake Rival']);
    expect(fed.sources?.boards(DEFAULT_BOARD_QUERY)?.filter).toBe('');
    await fed.ensure(clipBoards([DEFAULT_BOARD_QUERY, dt()]));
    // DT and NC, each without and with HD: the four boards of one player each.
    expect(names(fed, dt())?.sort()).toEqual(
      ['Fake DT', 'Fake DTHD', 'Fake NC', 'Fake NCHD'].sort(),
    );
    expect(fed.sources?.boards(dt())?.filter).toBe('DT');
    // The board the first clip asked for is there still: each clip has its own.
    expect(names(fed)).toEqual(['Fake Rival']);
    expect(fed.pool!.merged(dt())!.scores).toHaveLength(4);
    // The sources and what a job keeps are the same board.
    expect(fed.sources?.boards(dt())?.scores).toEqual(fed.pool!.merged(dt())!.scores);
  });

  it('tells a listener when a board loaded for a clip changes what the boards give, with no picture coming', async () => {
    const website = bridge({ leaderboard: filtered });
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    const changed = vi.fn();
    const stop = fed.onBoardsChange(changed);
    await fed.ensure(clipBoards([DEFAULT_BOARD_QUERY, dt()]));
    expect(changed).toHaveBeenCalled();
    const told = changed.mock.calls.length;
    // Nothing new: nothing to tell.
    await fed.ensure(clipBoards([DEFAULT_BOARD_QUERY, dt()]));
    expect(changed).toHaveBeenCalledTimes(told);
    stop();
    await fed.ensure(
      clipBoards([
        DEFAULT_BOARD_QUERY,
        { ...dt(), mods: modsFilterFromOptions({ modsMode: 'custom', modsCombos: 'HR' }) },
      ]),
    );
    expect(changed).toHaveBeenCalledTimes(told);
  });

  it('shows a loaded board before its pictures, which an export still waits for', async () => {
    const website = bridge({ leaderboard: filtered });
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    expect(fed.sources?.avatars.map((avatar) => avatar.userId).sort(byNumber)).toEqual([77, 4242]);
    // The next downloads of pictures do not end until released.
    website.hold();
    await fed.ensure(clipBoards([dt()]));
    // The scores are on the screen; the pictures of its players are not there yet.
    expect(names(fed, dt())).toHaveLength(4);
    expect(fed.sources?.avatars).toEqual([{ userId: 4242, sha256: 'a'.repeat(64) }]);
    expect(fed.online?.avatars).toEqual(fed.sources?.avatars);
    expect(fed.waitsFor([dt()])).toBe(true);
    let exported = false;
    const waiting = fed.current([dt()]).then((online) => {
      exported = true;
      return online;
    });
    // Time enough for the export to be done if it did not wait for the pictures.
    await quietFor(50);
    expect(exported).toBe(false);
    website.release();
    const online = await waiting;
    // The job is made of the pictures of the boards it has.
    expect(online?.avatars.map((avatar) => avatar.userId).sort(byNumber)).toEqual(
      [4242, ...(fed.pool!.merged(dt())!.scores ?? []).map((score) => score.user.userId)].sort(
        byNumber,
      ),
    );
    expect(fed.sources?.avatars).toEqual(online?.avatars);
    expect(fed.waitsFor([dt()])).toBe(false);
  });

  it('keeps the pictures it has for the players on the boards asked for, and drops the others’', async () => {
    const website = bridge({ leaderboard: filtered });
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    website.hold();
    await fed.ensure(clipBoards([dt()]));
    // The rival of the global board is not on this one: their picture is not either.
    expect(fed.sources?.avatars.map((avatar) => avatar.userId)).toEqual([4242]);
    website.release();
    await fed.current();
    website.hold();
    // Back to the global board: the rival's picture is downloaded again, the player's stays.
    await fed.ensure(clipBoards([everyone]));
    expect(fed.sources?.avatars.map((avatar) => avatar.userId)).toEqual([4242]);
    website.release();
    await fed.current();
    expect(fed.sources?.avatars.map((avatar) => avatar.userId).sort(byNumber)).toEqual([77, 4242]);
  });

  it('never gives an older download’s pictures to a newer one', async () => {
    const website = bridge({ leaderboard: filtered });
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    // Each board's pictures wait at a gate of their own, so that the older board's end last.
    const releaseOlder = website.hold();
    await fed.ensure(clipBoards([dt()]));
    const releaseNewer = website.hold();
    await fed.ensure(clipBoards([everyone]));
    const answeredBefore = website.pictureAnswers();
    releaseNewer();
    await until(() => website.pictureAnswers() === answeredBefore + 1, {
      what: 'the newer board’s pictures',
    });
    await fed.current();
    const shown = fed.sources?.avatars.map((avatar) => avatar.userId).sort(byNumber);
    expect(shown).toEqual([77, 4242]);
    releaseOlder();
    await until(() => website.pictureAnswers() === answeredBefore + 2, {
      what: 'the older board’s pictures',
    });
    // Time for what follows the answer to run: the older board's pictures must not show.
    await quietFor(50);
    expect(fed.sources?.avatars.map((avatar) => avatar.userId).sort(byNumber)).toEqual([77, 4242]);
    expect(fed.online?.avatars).toEqual(fed.sources?.avatars);
  });

  it('merges SD and PF away from what it holds, asking the website nothing new', async () => {
    const website = bridge({
      leaderboard: (request) => {
        if (request.mods.length === 0) return undefined;
        const board = boardFor(request);
        const withSd = { ...board.scores[0]!, mods: [...board.scores[0]!.mods, { acronym: 'SD' }] };
        return { ...board, scores: [withSd] };
      },
    });
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    await fed.ensure(clipBoards([dt()]));
    expect(names(fed, dt())).toHaveLength(4);
    const asked = website.channels().length;
    await fed.ensure(clipBoards([dt({ modsSd: false })]));
    // Every record has SD: none is kept.
    expect(fed.sources?.boards(dt({ modsSd: false }))?.scores).toEqual([]);
    await fed.ensure(clipBoards([dt({ modsSd: true })]));
    expect(names(fed, dt({ modsSd: true }))).toHaveLength(4);
    expect(website.channels().slice(asked)).not.toContain('osuApi.leaderboard');
  });

  it('asks a request once when two boards need it, however they are asked for', async () => {
    const website = bridge({ leaderboard: filtered });
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    const before = website.channels().filter((channel) => channel === 'osuApi.leaderboard').length;
    // The same filter in two orders, asked at once and again: the four requests are made once.
    await Promise.all([
      fed.ensure(clipBoards([dt()])),
      fed.ensure(clipBoards([{ ...dt(), order: 'pp' }])),
      fed.ensure(clipBoards([dt(), { ...dt(), order: 'pp' }])),
    ]);
    const after = website.channels().filter((channel) => channel === 'osuApi.leaderboard').length;
    expect(after - before).toBe(4);
    expect(names(fed, dt())?.sort()).toEqual(names(fed, { ...dt(), order: 'pp' })?.sort());
  });

  it('tells the user when some requests of the filter failed', async () => {
    const website = bridge({
      leaderboard: (request) => {
        if (request.mods.length === 0) return undefined;
        return request.mods.join('') === 'NC' ? FAILS : boardFor(request);
      },
    });
    website.release();
    const notice = vi.fn();
    const fed = feed(website.ord, notice);
    await fed.settled;
    expect(notice).not.toHaveBeenCalled();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await fed.ensure(clipBoards([DEFAULT_BOARD_QUERY, dt()]));
    // The three requests that answered are listed, and the board says it is not complete.
    expect(names(fed, dt())).toHaveLength(3);
    expect(fed.pool!.incomplete(dt())).toBe(true);
    expect(notice).toHaveBeenCalledOnce();
    expect(notice.mock.calls[0]![0]).toContain('incomplete');
    // A job made of it keeps that, so that the export can say so.
    const job = await previewOnline(askThrough(website.ord), fed, NO_SCENES, {
      waiting: () => {},
      open: () => true,
      boards: [dt()],
    });
    if (job === 'loading' || job === 'closed') throw new Error('not settled');
    expect(job.boards.some((board) => board.incomplete)).toBe(true);
    vi.restoreAllMocks();
  });

  it('tells of an incomplete board once, not again when the same board is asked for again', async () => {
    const website = bridge({
      leaderboard: (request) => {
        if (request.mods.length === 0) return undefined;
        return request.mods.join('') === 'NC' ? FAILS : boardFor(request);
      },
    });
    website.release();
    const notice = vi.fn();
    const fed = feed(website.ord, notice);
    await fed.settled;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await fed.ensure(clipBoards([dt()]));
    expect(notice).toHaveBeenCalledOnce();
    // Boards that are complete, then the incomplete one again: told each time it is new.
    await fed.ensure(clipBoards([everyone]));
    await fed.ensure(clipBoards([dt()]));
    expect(notice).toHaveBeenCalledTimes(2);
    // The same boards again: nothing more is said.
    await fed.ensure(clipBoards([dt()]));
    expect(notice).toHaveBeenCalledTimes(2);
    vi.restoreAllMocks();
  });

  describe('a request that failed 5 s ago', () => {
    /** A play whose website fails until `recover`, 5 s after its board was asked for. */
    const failedFeed = async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
      let failing = true;
      const website = bridge({ leaderboard: () => (failing ? FAILS : undefined) });
      website.release();
      const fed = feed(website.ord);
      await fed.settled;
      clock.mockReturnValue(6000);
      return {
        website,
        fed,
        recover: () => {
          failing = false;
        },
        asked: () => website.channels().filter((one) => one === 'osuApi.leaderboard').length,
      };
    };
    const jobOf = async (
      { website, fed }: Awaited<ReturnType<typeof failedFeed>>,
      waiting = () => {},
    ) => {
      const online = await previewOnline(askThrough(website.ord), fed, NO_SCENES, {
        waiting,
        open: () => true,
        boards: [DEFAULT_BOARD_QUERY],
        askAgain: true,
      });
      if (online === 'loading' || online === 'closed') throw new Error('not settled');
      return online;
    };

    afterEach(() => vi.restoreAllMocks());

    it('is made again by an export, whose job then has the website’s rows', async () => {
      const play = await failedFeed();
      play.recover();
      const waiting = vi.fn();
      expect((await jobOf(play, waiting)).boards[0]!.scores).toEqual([RIVAL]);
      expect(waiting).toHaveBeenCalledOnce();
      expect(play.asked()).toBe(2);
      expect(play.fed.sources?.boards(DEFAULT_BOARD_QUERY)?.scores).toEqual([RIVAL]);
      // Answered: another export asks nothing.
      await jobOf(play);
      expect(play.asked()).toBe(2);
    });

    it('is made once more by each export while it fails, which goes on without it', async () => {
      const play = await failedFeed();
      expect((await jobOf(play)).boards[0]!.scores).toBeNull();
      expect(play.asked()).toBe(2);
      expect((await jobOf(play)).boards[0]!.scores).toBeNull();
      expect(play.asked()).toBe(3);
    });

    it('is not made again by an edit', async () => {
      const play = await failedFeed();
      play.recover();
      const boards = clipBoards([DEFAULT_BOARD_QUERY]);
      expect(play.fed.leaderboardAsked(boards)).toBe(true);
      await play.fed.ensure(boards);
      expect(play.asked()).toBe(1);
    });

    it('is made again when the playback is opened again', async () => {
      const play = await failedFeed();
      play.recover();
      const reopened = feed(play.website.ord);
      await reopened.settled;
      expect(play.asked()).toBe(2);
      expect(reopened.sources?.boards(DEFAULT_BOARD_QUERY)?.scores).toEqual([RIVAL]);
    });
  });

  it('waits for a board to load, and says so, when the project asks for one it has not', async () => {
    const website = bridge({ leaderboard: filtered });
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    expect(fed.waitsFor([DEFAULT_BOARD_QUERY, { ...DEFAULT_BOARD_QUERY, order: 'score' }])).toBe(
      false,
    );
    expect(fed.waitsFor([dt()])).toBe(true);
    expect(fed.leaderboardAsked(clipBoards([dt()]))).toBe(false);
    const waiting = vi.fn();
    await previewOnline(askThrough(website.ord), fed, NO_SCENES, {
      waiting,
      open: () => true,
      boards: [dt()],
    });
    expect(waiting).toHaveBeenCalledOnce();
    expect(fed.leaderboardAsked(clipBoards([dt()]))).toBe(true);
  });

  it('names the leaderboard when a job cannot load it', async () => {
    const website = bridge({ leaderboard: filtered });
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    vi.spyOn(fed, 'ensure').mockRejectedValue(new Error('offline'));
    await expect(
      previewOnline(askThrough(website.ord), fed, NO_SCENES, {
        waiting: () => {},
        open: () => true,
        boards: [dt()],
      }),
    ).rejects.toThrow('The leaderboard could not be loaded for its filter: offline');
  });

  it('gives a job the boards the clips ask for now: it loads the ones it does not have', async () => {
    const website = bridge({ leaderboard: filtered });
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    const ask = askThrough(website.ord);
    const online = await previewOnline(ask, fed, NO_SCENES, {
      waiting: () => {},
      open: () => true,
      boards: [DEFAULT_BOARD_QUERY, dt()],
    });
    if (online === 'loading' || online === 'closed') throw new Error('not settled');
    // The global board once (its order is no matter), the filtered one in the order it asked.
    expect(online.boards.map((board) => board.order)).toEqual([null, 'score']);
    expect(online.boards[1]!.scores).toHaveLength(4);
    expect(online.boards[1]!.scores).toEqual(fed.sources?.boards(dt())?.scores);
  });

  it('shows a job the boards as they are when the project still asks for them', async () => {
    const website = bridge();
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    const before = website.channels().length;
    const online = await previewOnline(askThrough(website.ord), fed, NO_SCENES, {
      waiting: () => {},
      open: () => true,
      boards: [DEFAULT_BOARD_QUERY],
    });
    if (online === 'loading' || online === 'closed') throw new Error('not settled');
    expect(online.boards).toHaveLength(1);
    expect(online.boards[0]!.scores).toEqual([RIVAL]);
    expect(website.channels().slice(before)).not.toContain('osuApi.leaderboard');
  });
});

describe('the players a library replay’s row can show the picture of', () => {
  /** The website's answer: one player per filter, so that each board has players of its own. */
  const answer = (request: { mods: string[] }) => {
    const text = request.mods.join('');
    const user = text === 'DT' ? 600 : 600 + [...text].reduce((sum, c) => sum + c.charCodeAt(0), 0);
    const made = sampleScore(900, { userId: user, username: `Fake ${text}`, beatmapId: 9001 });
    const score: OsuScore =
      text === ''
        ? RIVAL
        : {
            ...made,
            user: { ...made.user, avatarUrl: `https://a.ppy.sh/${user}?1.png` },
            legacyTotalScore: 900,
          };
    return { beatmapId: 9001, mods: request.mods, scores: [score], fetchedAt: 0 };
  };
  /** A replay of the library of the play's difficulty, of the player `name`. */
  const replayOf = (n: number, name: string): ReplayInfo => ({
    id: `imported:${n.toString(16).padStart(32, '0')}`,
    fileName: `${n}.osr`,
    beatmapMd5: MD5,
    playerName: name,
    client: 'stable',
    version: 20_000_000,
    mods: [],
    timestamp: 0,
    counts: { n300: 1, n100: 0, n50: 0, geki: 0, katu: 0, miss: 0 },
    score: 1_000 + n,
    maxCombo: 1,
    perfect: true,
    pp: 10 + n,
  });
  /** The library lists a replay of the global board's player and one of the DT board's only. */
  const LIBRARY = [replayOf(1, 'fake rival'), replayOf(2, 'FAKE DT')];
  /** A clip's board that lists the website's scores and the library's replays. */
  const BOTH: BoardQuery = { ...DEFAULT_BOARD_QUERY, scoresFrom: 'both' };
  /** The board only the thumbnail asks for: it filters DT, which no clip does. */
  const THUMBNAIL: BoardQuery = {
    order: 'score',
    size: 100,
    mods: modsFilterFromOptions({ modsMode: 'custom', modsCombos: 'DT' }),
  };
  const DT_PLAYER = 600;

  /** Feeds the play into a new feed, with the boards `boards` gives. */
  function fedWith(
    ord: Pick<OrdBridge, 'invoke'>,
    boards: Parameters<typeof feedWidgets>[2]['boards'],
  ): WidgetFeed {
    vi.stubGlobal('window', { ord });
    const parsed = parseBeatmap(osuFile({ hitObjects: ['100,100,1000,1,0'] }), 'stable');
    const fed = new WidgetFeed();
    feedWidgets(fed, [], {
      data: { parsed, beatmap: processBeatmap(parsed, { mods: [] }) } as PlayData,
      rules: createRules({ client: 'stable', mods: [] }),
      target: { setId: 'imported:set', filename: 'a.osu', skinId: 'builtin:clean' },
      replay: { beatmapMd5: MD5, playerName: PLAYER.username } as Replay,
      startTime: 0,
      playedAt: 0,
      boards,
    });
    return fed;
  }

  /** The players' pictures the rows of the library's replays of `board` show, by name. */
  const pictures = (board: Parameters<typeof boardRows>[0] | null | undefined) =>
    Object.fromEntries(
      boardRows(board!, { client: 'stable' })
        .filter((entry) => entry.origin === 'local')
        .map((entry) => [entry.row.username, entry.row.pictureOf]),
    );

  /** What the exported video draws: a pool made of the job of the clips' boards. */
  const exported = (fed: WidgetFeed, clips: BoardQuery[]) => {
    const job = JSON.parse(
      JSON.stringify({ boards: fed.exportedBoards(clips), local: fed.exportedLocal(clips) }),
    ) as { boards: ExportBoard[]; local: ExportLocal | null };
    const drawn = new BoardPool(null, [], 'stable');
    drawn.setPlay({ client: 'stable', hasPp: true });
    drawn.seed(job.boards, job.local);
    return pictures(drawn.boardFor(BOTH));
  };

  const website = () => {
    const site = bridge({
      leaderboard: answer,
      more: { 'library.listReplays': () => LIBRARY },
    });
    site.release();
    return site;
  };

  it('are not those of a board only the thumbnail asks for, in the preview as in the export', async () => {
    const fed = fedWith(website().ord, () => ({ clips: [BOTH], thumbnail: [THUMBNAIL] }));
    await fed.settled;
    await fed.current();
    // The thumbnail's board is loaded and its player's picture downloaded, for the thumbnail.
    expect(fed.sources?.boards(THUMBNAIL)?.scores.map((score) => score.user.userId)).toContain(
      DT_PLAYER,
    );
    expect(fed.sources?.avatars.map((avatar) => avatar.userId)).toContain(DT_PLAYER);
    // A replay of a player of a clip's board has their picture; one of the thumbnail's has none.
    const preview = pictures(fed.sources?.boards(BOTH));
    expect(preview).toEqual({ 'fake rival': RIVAL.user.userId, 'FAKE DT': undefined });
    expect(exported(fed, [BOTH])).toEqual(preview);
  });

  it('follow the boards the project asks for: the thumbnail’s count once a clip asks for it too', async () => {
    const fed = fedWith(website().ord, () => ({ clips: [BOTH], thumbnail: [] }));
    await fed.settled;
    await fed.ensure({ clips: [BOTH], thumbnail: [THUMBNAIL] });
    await fed.current();
    expect(fed.sources?.avatars.map((avatar) => avatar.userId)).toContain(DT_PLAYER);
    expect(pictures(fed.sources?.boards(BOTH))).toEqual({
      'fake rival': RIVAL.user.userId,
      'FAKE DT': undefined,
    });
    expect(exported(fed, [BOTH])).toEqual(pictures(fed.sources?.boards(BOTH)));
    // The project asking the same again has nothing to bring; a clip asking for the thumbnail's
    // board, loaded as it is, has the match to make among its players.
    expect(fed.leaderboardAsked({ clips: [BOTH], thumbnail: [THUMBNAIL] })).toBe(true);
    expect(fed.leaderboardAsked({ clips: [BOTH, THUMBNAIL], thumbnail: [THUMBNAIL] })).toBe(false);
    // A clip asks for the thumbnail's board as well: the job keeps it, and the match is made there.
    const clips = [BOTH, THUMBNAIL];
    await fed.ensure(() => ({ clips, thumbnail: [THUMBNAIL] }));
    await fed.current();
    expect(pictures(fed.sources?.boards(BOTH))).toEqual({
      'fake rival': RIVAL.user.userId,
      'FAKE DT': DT_PLAYER,
    });
    expect(exported(fed, clips)).toEqual(pictures(fed.sources?.boards(BOTH)));
  });

  it('requires the clips’ boards when the feed is shown', () => {
    // Only the clips' boards have their players matched; the thumbnail's boards are loaded but
    // not matched, so the feed has no sensible default for which boards to match.
    type Shown = Parameters<WidgetFeed['show']>[3];
    expectTypeOf<
      Record<string, never> extends Pick<Shown, 'matched'> ? 'optional' : 'required'
    >().toEqualTypeOf<'required'>();
    expectTypeOf<Shown['matched']>().toEqualTypeOf<readonly Readonly<BoardQuery>[]>();
  });

  it('keep the thumbnail’s board and its players’ pictures in view after an export asks for the clips’', async () => {
    const boards = { clips: [BOTH], thumbnail: [THUMBNAIL] };
    const fed = fedWith(website().ord, () => boards);
    await fed.settled;
    await fed.current();
    const before = fed.sources?.avatars.map((avatar) => avatar.userId);
    // An export job asks for the boards of the clips alone.
    await fed.current([BOTH]);
    expect(fed.sources?.avatars.map((avatar) => avatar.userId)).toEqual(before);
    expect(fed.sources?.avatars.map((avatar) => avatar.userId)).toContain(DT_PLAYER);
    expect(pictures(fed.sources?.boards(BOTH))).toEqual({
      'fake rival': RIVAL.user.userId,
      'FAKE DT': undefined,
    });
    expect(fed.leaderboardAsked(boards)).toBe(true);
  });
});
