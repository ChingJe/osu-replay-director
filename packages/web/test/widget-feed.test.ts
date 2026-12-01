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
  modsFilterFromOptions,
  parseBeatmap,
  processBeatmap,
} from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { IpcChannel, IpcRequest, IpcResult, OrdBridge, OsuScore, Replay } from '@ord/core';
import { osuFile } from '../../../test-support/osu-file.ts';
import { SAMPLE_USER, sampleScore } from '../../../test-support/scene-data.ts';
import { drawnAvatars, jobOnline, previewOnline } from '../src/export/job-online.ts';
import { apiCacheCleared } from '../src/playback/api-cache.ts';
import { DEFAULT_LEADERBOARD_QUERY, askThrough } from '../src/playback/online-play.ts';
import type { LeaderboardQuery } from '../src/playback/online-play.ts';
import type { PlayData } from '../src/playback/load.ts';
import { WidgetFeed, feedWidgets } from '../src/playback/widget-sources.ts';
import { newTimeline } from './project-fixtures.ts';
import { quietFor, until, untilTurns } from '../../../test-support/timing.ts';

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
      return { ok: true, value } as IpcResult<never>;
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
  const parsed = parseBeatmap(osuFile({ hitObjects: ['100,100,1000,1,0'] }));
  const rules = createRules({ client: 'stable', mods: [] });
  const fed = new WidgetFeed(notice);
  feedWidgets(fed, events, {
    data: { parsed, beatmap: processBeatmap(parsed, { mods: [] }) } as PlayData,
    rules,
    target: { setId: 'imported:set', filename: 'a.osu', skinId: 'builtin:clean' },
    replay: { beatmapMd5: MD5, playerName: PLAYER.username } as Replay,
    startTime: 0,
    playedAt: 0,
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
  it('waits for the preview’s to settle, and is not made of less', async () => {
    const website = bridge();
    const fed = feed(website.ord);
    const ask = askThrough(website.ord);
    const waiting = vi.fn();
    const open = () => true;
    expect(
      await previewOnline(ask, fed, NO_SCENES, {
        waiting,
        open,
        leaderboard: DEFAULT_LEADERBOARD_QUERY,
        waitMs: 50,
      }),
    ).toBe('loading');
    expect(waiting).toHaveBeenCalledOnce();
    const later = previewOnline(ask, fed, NO_SCENES, {
      waiting,
      open,
      leaderboard: DEFAULT_LEADERBOARD_QUERY,
      waitMs: 10_000,
    });
    website.release();
    const online = await later;
    expect(online).toMatchObject({ leaderboard: [RIVAL], player: PLAYER, topPlays: null });
    expect(typeof online === 'object' && online.avatars).toHaveLength(2);
    // Settled: nothing to say.
    await previewOnline(ask, fed, NO_SCENES, {
      waiting,
      open,
      leaderboard: DEFAULT_LEADERBOARD_QUERY,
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
      leaderboard: DEFAULT_LEADERBOARD_QUERY,
    });
    open = false;
    website.release();
    expect(await later).toBe('closed');
    // Without a feed too, and on time running out.
    expect(
      await previewOnline(ask, null, NO_SCENES, {
        waiting: () => {},
        open: () => false,
        leaderboard: DEFAULT_LEADERBOARD_QUERY,
      }),
    ).toBe('closed');
    const slow = feed(bridge().ord);
    expect(
      await previewOnline(ask, slow, NO_SCENES, {
        waiting: () => {},
        open: () => false,
        leaderboard: DEFAULT_LEADERBOARD_QUERY,
        waitMs: 10,
      }),
    ).toBe('closed');
  });

  it('keeps the best scores only for a video with scenes', async () => {
    const website = bridge();
    const ask = askThrough(website.ord);
    const parts = {
      beatmap: null,
      leaderboard: [RIVAL],
      leaderboardIncomplete: false,
      leaderboardLimits: [],
      player: PLAYER,
      avatars: [],
    };
    expect((await jobOnline(ask, parts, NO_SCENES)).topPlays).toBeNull();
    expect(website.channels()).toEqual([]);
    const scenes = WITH_SCENES;
    expect((await jobOnline(ask, parts, scenes)).topPlays).toEqual(TOP);
    expect(await jobOnline(ask, null, scenes)).toEqual({
      beatmap: null,
      leaderboard: null,
      leaderboardIncomplete: false,
      leaderboardLimits: [],
      player: null,
      topPlays: null,
      avatars: [],
      pictures: [],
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

describe('the leaderboard follows the time line', () => {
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
  const dt = (extra: Record<string, boolean> = {}): LeaderboardQuery => ({
    order: 'score',
    size: 100,
    mods: modsFilterFromOptions({ modsMode: 'custom', modsCombos: 'DT', ...extra }),
  });
  const names = (fed: WidgetFeed): string[] | undefined =>
    fed.sources?.leaderboard?.scores.map((score) => score.user.username);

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
    const pp = (): LeaderboardQuery => ({
      order: 'pp',
      size: 100,
      mods: modsFilterFromOptions({ modsMode: 'custom', modsCombos: 'DT' }),
    });
    const players = (fed: WidgetFeed): string[] | undefined =>
      fed.sources?.leaderboard?.scores.map((score) => score.user.username);

    it('is left off the board when the board is loaded and loaded again for another filter', async () => {
      const website = bridge({ leaderboard: board, more: calculator });
      website.release();
      const fed = feed(website.ord);
      await fed.settled;
      expect(players(fed)).toEqual(['Fake Rival']);
      await fed.reloadLeaderboard(pp());
      expect(players(fed)).toEqual(['Fake Rival']);
      expect(fed.sources?.leaderboard?.filter).toBe('DT');
      // A job keeps the website's board as it came; its sources leave the play off again.
      expect(fed.online?.leaderboard?.map((score) => score.user.username)).toEqual([
        'Fake Rival',
        'Sample Player',
      ]);
    });

    it('stays on the board of a play that failed, which is not that score', async () => {
      const website = bridge({ leaderboard: board, more: calculator });
      website.release();
      const fed = feed(website.ord, undefined, [{ type: 'failed', time: 1 }]);
      await fed.settled;
      expect(players(fed)).toEqual(['Fake Rival', 'Sample Player']);
      await fed.reloadLeaderboard(pp());
      expect(players(fed)).toContain('Sample Player');
    });
  });

  it('loads the leaderboard again for another filter, with its filter text and pictures', async () => {
    const website = bridge({
      leaderboard: (request) => (request.mods.length === 0 ? undefined : boardFor(request)),
    });
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    expect(names(fed)).toEqual(['Fake Rival']);
    expect(fed.sources?.leaderboard?.filter).toBe('');
    await fed.reloadLeaderboard(dt());
    // DT and NC, each without and with HD: the four boards of one player each.
    expect(names(fed)?.sort()).toEqual(['Fake DT', 'Fake DTHD', 'Fake NC', 'Fake NCHD'].sort());
    expect(fed.sources?.leaderboard?.filter).toBe('DT');
    expect(fed.online?.leaderboard).toHaveLength(4);
    // The sources and what a job keeps are the same board.
    expect(fed.sources?.leaderboard?.scores).toEqual(fed.online?.leaderboard);
  });

  it('shows a reloaded board before its pictures, which an export still waits for', async () => {
    const website = bridge({
      leaderboard: (request) => (request.mods.length === 0 ? undefined : boardFor(request)),
    });
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    expect(fed.sources?.avatars.map((avatar) => avatar.userId).sort(byNumber)).toEqual([77, 4242]);
    // The next downloads of pictures do not end until released.
    website.hold();
    await fed.reloadLeaderboard(dt());
    // The scores are on the screen; the pictures of its players are not there yet.
    expect(names(fed)).toHaveLength(4);
    expect(fed.sources?.avatars).toEqual([{ userId: 4242, sha256: 'a'.repeat(64) }]);
    expect(fed.online?.avatars).toEqual(fed.sources?.avatars);
    expect(fed.waitsFor(dt())).toBe(true);
    let exported = false;
    const waiting = fed.current(dt()).then((online) => {
      exported = true;
      return online;
    });
    // Time enough for the export to be done if it did not wait for the pictures.
    await quietFor(50);
    expect(exported).toBe(false);
    website.release();
    const online = await waiting;
    // The job is made of the pictures of the board it has.
    expect(online?.avatars.map((avatar) => avatar.userId).sort(byNumber)).toEqual(
      [4242, ...(online?.leaderboard ?? []).map((score) => score.user.userId)].sort(byNumber),
    );
    expect(fed.sources?.avatars).toEqual(online?.avatars);
    expect(fed.waitsFor(dt())).toBe(false);
  });

  it('keeps the pictures it has for the players on both boards, and drops the others’', async () => {
    const website = bridge({
      leaderboard: (request) => (request.mods.length === 0 ? undefined : boardFor(request)),
    });
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    website.hold();
    await fed.reloadLeaderboard(dt());
    // The rival of the global board is not on this one: their picture is not either.
    expect(fed.sources?.avatars.map((avatar) => avatar.userId)).toEqual([4242]);
    website.release();
    await fed.current();
    website.hold();
    // Back to the global board: the rival's picture is downloaded again, the player's stays.
    await fed.reloadLeaderboard({ order: 'score', size: 100, mods: modsFilterFromOptions({}) });
    expect(fed.sources?.avatars.map((avatar) => avatar.userId)).toEqual([4242]);
    website.release();
    await fed.current();
    expect(fed.sources?.avatars.map((avatar) => avatar.userId).sort(byNumber)).toEqual([77, 4242]);
  });

  it('never gives an older board’s pictures to a newer one', async () => {
    const website = bridge({
      leaderboard: (request) => (request.mods.length === 0 ? undefined : boardFor(request)),
    });
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    // Each board's pictures wait at a gate of their own, so that the older board's end last.
    const releaseOlder = website.hold();
    await fed.reloadLeaderboard(dt());
    const releaseNewer = website.hold();
    await fed.reloadLeaderboard({ order: 'score', size: 100, mods: modsFilterFromOptions({}) });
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
    expect(names(fed)).toEqual(['Fake Rival']);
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
    await fed.reloadLeaderboard(dt());
    expect(fed.sources?.leaderboard?.scores).toHaveLength(4);
    await fed.reloadLeaderboard(dt({ modsSd: false }));
    // Every record has SD: none is kept.
    expect(fed.sources?.leaderboard?.scores).toEqual([]);
    await fed.reloadLeaderboard(dt({ modsSd: true }));
    expect(fed.sources?.leaderboard?.scores).toHaveLength(4);
  });

  it('never shows an older load over a newer one', async () => {
    let releaseOld = () => {};
    const old = new Promise<void>((resolve) => {
      releaseOld = resolve;
    });
    const website = bridge({
      leaderboard: (request) => (request.mods.length === 0 ? undefined : boardFor(request)),
    });
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    // The first reload is held at its first request to the website: it answers last.
    const invoke = website.ord.invoke.bind(website.ord);
    let held = false;
    (website.ord as { invoke: typeof invoke }).invoke = async (channel, request) => {
      const filtered = (request as { mods?: string[] }).mods?.length;
      if (!held && channel === 'osuApi.leaderboard' && filtered) {
        held = true;
        await old;
      }
      return invoke(channel, request);
    };
    const slow = fed.reloadLeaderboard(dt());
    const quick = fed.reloadLeaderboard({
      order: 'pp',
      size: 100,
      mods: modsFilterFromOptions({}),
    });
    await quick;
    releaseOld();
    await slow;
    // The newer ask was the global leaderboard by pp.
    expect(names(fed)).toEqual(['Fake Rival']);
    expect(fed.sources?.leaderboard?.order).toBe('pp');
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
    await fed.reloadLeaderboard(dt());
    // The three requests that answered are listed, and the board says it is not complete.
    expect(names(fed)).toHaveLength(3);
    expect(fed.online?.leaderboardIncomplete).toBe(true);
    expect(notice).toHaveBeenCalledOnce();
    expect(notice.mock.calls[0]![0]).toContain('incomplete');
    // A job made of it keeps that, so that the export can say so.
    const job = await previewOnline(askThrough(website.ord), fed, NO_SCENES, {
      waiting: () => {},
      open: () => true,
      leaderboard: dt(),
    });
    if (job === 'loading' || job === 'closed') throw new Error('not settled');
    expect(job.leaderboardIncomplete).toBe(true);
    vi.restoreAllMocks();
  });

  it('tells of an incomplete board once, not again when the same board is loaded again', async () => {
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
    await fed.reloadLeaderboard(dt());
    expect(notice).toHaveBeenCalledOnce();
    // Another board, then the incomplete one again after a complete one: told each time it is new.
    await fed.reloadLeaderboard({ order: 'pp', size: 100, mods: modsFilterFromOptions({}) });
    await fed.reloadLeaderboard(dt());
    expect(notice).toHaveBeenCalledTimes(2);
    // The same board again (asked for what is shown): nothing more is said.
    await fed.reloadLeaderboard(dt());
    expect(notice).toHaveBeenCalledTimes(2);
    vi.restoreAllMocks();
  });

  it('waits for a leaderboard to load, and says so, when the one shown is another', async () => {
    const website = bridge({
      leaderboard: (request) => (request.mods.length === 0 ? undefined : boardFor(request)),
    });
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    expect(fed.waitsFor({ order: 'pp', size: 100, mods: modsFilterFromOptions({}) })).toBe(false);
    expect(fed.waitsFor(dt())).toBe(true);
    const waiting = vi.fn();
    await previewOnline(askThrough(website.ord), fed, NO_SCENES, {
      waiting,
      open: () => true,
      leaderboard: dt(),
    });
    expect(waiting).toHaveBeenCalledOnce();
  });

  it('names the leaderboard when a job cannot load it', async () => {
    const website = bridge({
      leaderboard: (request) => (request.mods.length === 0 ? undefined : boardFor(request)),
    });
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    vi.spyOn(fed, 'reloadLeaderboard').mockRejectedValue(new Error('offline'));
    await expect(
      previewOnline(askThrough(website.ord), fed, NO_SCENES, {
        waiting: () => {},
        open: () => true,
        leaderboard: dt(),
      }),
    ).rejects.toThrow('The leaderboard could not be loaded for its filter: offline');
  });

  it('gives a job the board of the time line of now: it loads it when it is another', async () => {
    const website = bridge({
      leaderboard: (request) => (request.mods.length === 0 ? undefined : boardFor(request)),
    });
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    const ask = askThrough(website.ord);
    const online = await previewOnline(ask, fed, NO_SCENES, {
      waiting: () => {},
      open: () => true,
      leaderboard: dt(),
    });
    if (online === 'loading' || online === 'closed') throw new Error('not settled');
    expect(online.leaderboard).toHaveLength(4);
    expect(online.leaderboard).toEqual(fed.sources?.leaderboard?.scores);
  });

  it('shows a job the board as it is when the time line still asks for it', async () => {
    const website = bridge();
    website.release();
    const fed = feed(website.ord);
    await fed.settled;
    const before = website.channels().length;
    const online = await previewOnline(askThrough(website.ord), fed, NO_SCENES, {
      waiting: () => {},
      open: () => true,
      leaderboard: DEFAULT_LEADERBOARD_QUERY,
    });
    if (online === 'loading' || online === 'closed') throw new Error('not settled');
    expect(online.leaderboard).toEqual([RIVAL]);
    expect(website.channels().slice(before)).not.toContain('osuApi.leaderboard');
  });
});
