/**
 * A leaderboard whose `Scores from` nobody chose: the library's replays without credentials of the
 * osu! API, the website's scores with them or in a project that keeps the website's data, in the
 * preview (`BoardPool`), in the inspector and in an export job. Every name and number is made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_STYLES,
  boardQueryOf,
  builtinSceneLooks,
  checkExportJob,
  playEndPlace,
  widgetFrameAt,
} from '@ord/core';
import type {
  BoardQuery,
  BoardRows,
  IpcResult,
  KeptWebsite,
  OrdBridge,
  OsuApiState,
  OsuBeatmap,
  ReplayInfo,
  WidgetSources,
} from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { ElementClip } from '@ord/core/edit';
import { replyOn } from '../../../test-support/website-answer.ts';
import { sampleScore } from '../../../test-support/scene-data.ts';
import { buildExportJob } from '../src/export/build-job.ts';
import { BoardPool } from '../src/playback/board-pool.ts';
import { askThrough } from '../src/playback/online-play.ts';
import { PlayWebsite } from '../src/playback/play-website.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { ModsDraft } from '../src/studio/panel/mods-draft.ts';
import { clipBoardDataRows } from '../src/studio/panel/board-data.ts';
import { boardBadgeText } from '../src/studio/timeline/board-badge.ts';
import { allOf, installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

const MD5 = '0123456789abcdef0123456789abcdef';
const RANKED = { beatmapId: 42, status: 'ranked' } as OsuBeatmap;

const REPLAY: ReplayInfo = {
  id: `imported:${'1'.padStart(32, '0')}`,
  fileName: '1.osr',
  beatmapMd5: MD5,
  playerName: 'Local player',
  client: 'lazer',
  version: 30_000_000,
  mods: [],
  timestamp: 0,
  counts: { n300: 100, n100: 0, n50: 0, geki: 0, katu: 0, miss: 0 },
  score: 1_000_000,
  maxCombo: 100,
  perfect: true,
  pp: 100,
};
const RIVAL = sampleScore(300, { userId: 77, username: 'Website player', beatmapId: 42 });

/** An application at `state`, whose library has one replay and whose website lists one score. */
function application(state: OsuApiState) {
  const now = { state, status: null as Promise<void> | null };
  const asked: string[] = [];
  const invoke = async (channel: string) => {
    asked.push(channel);
    if (channel === 'osuApi.status') {
      const answer = { ok: true, value: { state: now.state } };
      await now.status;
      return answer;
    }
    if (channel === 'library.listReplays') return { ok: true, value: [REPLAY] };
    if (channel === 'osuApi.leaderboard') {
      return { ok: true, value: replyOn(channel, { beatmapId: 42, mods: [], scores: [RIVAL] }) };
    }
    return { ok: false, error: { code: 'INTERNAL', message: 'x' } } as IpcResult<never>;
  };
  return { now, asked, bridge: { invoke } as unknown as Pick<OrdBridge, 'invoke'> };
}

async function playOn(state: OsuApiState, kept?: KeptWebsite) {
  const app = application(state);
  const website = new PlayWebsite(app.bridge);
  website.keeping(() => kept);
  await website.learnState();
  const pool = new BoardPool(RANKED, [], 'lazer', website, {
    ask: askThrough(app.bridge),
    md5: MD5,
    playedId: null,
  });
  pool.setPlay({ client: 'lazer', hasPp: true });
  return { ...app, website, pool };
}

function board(options: Record<string, unknown> = {}, rows?: BoardRows): BoardQuery {
  const styleId = 'builtin:leaderboard.classic';
  return boardQueryOf(BUILTIN_STYLES, {
    shape: 'horizontal',
    type: 'leaderboard',
    styleId,
    options,
    rows,
  });
}
const CARD: BoardQuery = boardQueryOf(BUILTIN_STYLES, {
  shape: 'horizontal',
  type: 'results',
  styleId: builtinSceneLooks().results[0]!.styleId,
  options: {},
});
const ONE_ROW: BoardRows = {
  edits: {},
  added: [{ id: 'a', name: 'Added player', score: 9, accuracy: 0.9, combo: 9, mods: '', pp: 900 }],
};

function sourcesOf(pool: BoardPool): WidgetSources {
  return {
    client: 'lazer',
    mods: [],
    clockRate: 1,
    firstObjectTime: 0,
    lastObjectEnd: 1000,
    introStart: 0,
    bpm: [],
    difficulty: null,
    performance: {
      points: [{ time: 0, starRating: 1, pp: 200, fcPp: 200 }],
      finalPp: 200,
      fcPp: 200,
      ssPp: 200,
      calculatorVersion: 'test',
    },
    boards: pool.lookup,
    player: null,
    playerName: 'This player',
    avatars: [],
    markedFailTime: null,
    sliderBreakTimes: [],
  };
}

const LIVE = {
  score: 80_000,
  accuracy: 1,
  combo: 1,
  maxCombo: 1,
  misses: 0,
  health: 1,
  grade: 'A' as const,
};
const RECORD = { scores: [] } as unknown as Parameters<typeof playEndPlace>[1];

/** The rows drawn of `query` as `rank name`, best first; null when nothing is drawn. */
function drawn(pool: BoardPool, query: BoardQuery): string[] | null {
  const shown = widgetFrameAt(sourcesOf(pool), LIVE, 500).board(query);
  return shown?.rows.map((row) => `${row.rank ?? '-'} ${row.username}`) ?? null;
}

const OF_LIBRARY = ['1 This player', '2 Local player'];
const OF_WEBSITE = ['1 Website player', '2 This player'];
const UNUSABLE = ['notConfigured', 'keychainUnavailable', 'newerFile'] as const;

beforeEach(() => installFakeDom());
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a leaderboard that chose no source', () => {
  it.each(UNUSABLE)('lists the library’s replays while the API is %s', async (state) => {
    const { pool, asked } = await playOn(state);
    await pool.ensure([board()]);
    expect(drawn(pool, board())).toEqual(OF_LIBRARY);
    expect(asked).not.toContain('osuApi.leaderboard');
  });

  it.each(['connected', 'unreachable', 'invalidCredentials'] as const)(
    'lists the website’s scores with credentials, though the API is %s',
    async (state) => {
      const { pool, asked } = await playOn(state);
      await pool.ensure([board()]);
      expect(drawn(pool, board())).toEqual(OF_WEBSITE);
      expect(asked).not.toContain('library.listReplays');
    },
  );

  it('lists the website’s in a project that keeps its data, without credentials', async () => {
    const kept = { version: 1, boards: [] } as unknown as KeptWebsite;
    const { website, pool } = await playOn('notConfigured', kept);
    expect(website.unsetScoresFrom).toBe('osuWebsite');
    expect(pool.isAsked(board())).toBe(false);
    expect(pool.requestsOf(board())).toEqual([[]]);
  });

  it('comes to the website’s when credentials are stored, and back when they are taken away', async () => {
    const { now, website, pool } = await playOn('notConfigured');
    await pool.ensure([board()]);
    const told = vi.fn();
    pool.onChange(told);
    now.state = 'connected';
    expect(website.setState('connected')).toBe(true);
    expect(told).toHaveBeenCalledTimes(1);
    // The website was not asked for the board yet: nothing is drawn before it answers.
    expect(drawn(pool, board())).toBeNull();
    expect(pool.isAsked(board())).toBe(false);
    await pool.ensure([board()]);
    expect(drawn(pool, board())).toEqual(OF_WEBSITE);
    website.setState('notConfigured');
    expect(drawn(pool, board())).toEqual(OF_LIBRARY);
  });

  it('is not put back by an older answer about the credentials', async () => {
    const app = application('notConfigured');
    let answer = (): void => {};
    app.now.status = new Promise((resolve) => (answer = resolve));
    const website = new PlayWebsite(app.bridge);
    const learnt = website.learnState();
    website.setState('connected');
    answer();
    await learnt;
    expect(website.unsetScoresFrom).toBe('osuWebsite');
  });

  it('waits for the difficulty of a website that is only now asked', async () => {
    const app = application('notConfigured');
    const website = new PlayWebsite(app.bridge);
    await website.have('osuApi.beatmap', { md5: MD5 });
    const local = { ask: askThrough(app.bridge), md5: MD5, playedId: null };
    const pool = new BoardPool(null, [], 'lazer', website, local);
    pool.setPlay({ client: 'lazer', hasPp: true });
    website.setState('connected');
    expect(drawn(pool, board())).toBeNull();
    app.now.state = 'connected';
    website.forgetTries();
    await website.have('osuApi.beatmap', { md5: MD5 });
    expect(drawn(pool, board())).toEqual(['- This player']);
  });
});

describe('a leaderboard of the website that has none', () => {
  it('draws the play alone, without a rank, and ranks it once a row is added', async () => {
    const { pool } = await playOn('notConfigured');
    const chosen = { scoresFrom: 'osuWebsite' };
    await pool.ensure([board(chosen)]);
    expect(drawn(pool, board(chosen))).toEqual(['- This player']);
    expect(drawn(pool, board(chosen, ONE_ROW))).toEqual(['1 Added player', '2 This player']);
    const off: BoardRows = { ...ONE_ROW, edits: { 'a:a': { shown: false } } };
    expect(drawn(pool, board(chosen, off))).toEqual(['- This player']);
  });

  it('gives the cards, the texts and the thumbnail no place', async () => {
    const { pool } = await playOn('notConfigured');
    await pool.ensure([CARD]);
    expect(drawn(pool, CARD)).toBeNull();
    expect(playEndPlace(sourcesOf(pool), RECORD, CARD)).toBeNull();
    // Nor does a card in the credentials' absence list the library's replays.
    expect(CARD).not.toHaveProperty('scoresFrom');
  });
});

/** A project with two leaderboards that chose nothing. */
function twoBoards(): { state: StudioState; a: string; b: string } {
  const state = newState(loadProject('replay:1', builtinSceneLooks(), projectMemory()));
  while (boardsOf(state).length < 2) {
    expect(state.edit({ op: 'addElement', type: 'leaderboard', at: 5000 }).ok).toBe(true);
  }
  const [a, b] = boardsOf(state);
  return { state, a: a!.id, b: b!.id };
}

const boardsOf = (state: StudioState): ElementClip[] =>
  elementClipsOf(state.timeline).filter((clip) => clip.type === 'leaderboard');
const clipOf = (state: StudioState, id: string): ElementClip =>
  boardsOf(state).find((clip) => clip.id === id)!;

const dataOf = (state: StudioState, ids: string[], unset: 'osuWebsite' | 'local'): FakeElement[] =>
  clipBoardDataRows(
    state,
    ids.map((id) => clipOf(state, id)),
    [],
    new ModsDraft(),
    null,
    unset,
  ) as unknown as FakeElement[];
const sourceButton = (rows: FakeElement[], value: string): FakeElement =>
  rows
    .flatMap((row) => allOf(row, '[data-segmented="leaderboard-scores-from"] button'))
    .find((button) => button.dataset.value === value)!;
const shownSource = (rows: FakeElement[]): string | undefined =>
  ['osuWebsite', 'local', 'both'].find(
    (value) => sourceButton(rows, value).getAttribute('aria-checked') === 'true',
  );
const resetOf = (rows: FakeElement[]): FakeElement =>
  rows.flatMap((row) => allOf(row, '[data-studio="leaderboard-scores-from-reset"]'))[0]!;

describe('the Data of a leaderboard', () => {
  it('stores no source until one is chosen, and shows the one that is used', () => {
    const { state, a } = twoBoards();
    expect(clipOf(state, a).options).not.toHaveProperty('scoresFrom');
    expect(shownSource(dataOf(state, [a], 'local'))).toBe('local');
    expect(shownSource(dataOf(state, [a], 'osuWebsite'))).toBe('osuWebsite');
    expect(boardBadgeText(clipOf(state, a), 'horizontal', [], undefined, 'local')).toContain(
      'Local',
    );
    expect(boardBadgeText(clipOf(state, a), 'horizontal', [], undefined, 'osuWebsite')).toContain(
      'Global',
    );
    expect(resetOf(dataOf(state, [a], 'local')).style.visibility).toBe('hidden');
  });

  it('stores Website when it is chosen, also where it is the one used', () => {
    for (const unset of ['local', 'osuWebsite'] as const) {
      const { state, a, b } = twoBoards();
      const before = JSON.stringify(clipOf(state, b));
      sourceButton(dataOf(state, [a], unset), 'osuWebsite').click();
      expect(clipOf(state, a).options.scoresFrom).toBe('osuWebsite');
      expect(shownSource(dataOf(state, [a], 'local'))).toBe('osuWebsite');
      // The other leaderboard still follows the credentials.
      expect(JSON.stringify(clipOf(state, b))).toBe(before);
      expect(shownSource(dataOf(state, [b], 'local'))).toBe('local');
    }
  });

  it('forgets the choice with the reset of the row, and keeps it through a style and Reset options', () => {
    const { state, a, b } = twoBoards();
    sourceButton(dataOf(state, [a, b], 'local'), 'both').click();
    const styleId = 'builtin:leaderboard.arc';
    expect(state.edit({ op: 'setLook', clips: [a], styleId }).ok).toBe(true);
    expect(state.edit({ op: 'setLook', clips: [a], resetOptions: true }).ok).toBe(true);
    expect(clipOf(state, a).options.scoresFrom).toBe('both');
    const reset = resetOf(dataOf(state, [a], 'local'));
    expect(reset.style.visibility).toBe('visible');
    reset.click();
    expect(clipOf(state, a).options).not.toHaveProperty('scoresFrom');
    expect(clipOf(state, b).options.scoresFrom).toBe('both');
    expect(
      state.edit({ op: 'setLook', clips: [a], styleId: 'builtin:leaderboard.classic' }).ok,
    ).toBe(true);
    expect(clipOf(state, a).options).not.toHaveProperty('scoresFrom');
  });

  it('is as it was after the project is opened again', () => {
    const memory = projectMemory();
    const first = newState(loadProject('replay:1', builtinSceneLooks(), memory));
    if (boardsOf(first).length === 0) {
      first.edit({ op: 'addElement', type: 'leaderboard', at: 5000 });
    }
    const [clip] = boardsOf(first);
    const option = { key: 'scoresFrom', value: 'osuWebsite' };
    expect(first.edit({ op: 'setLook', clips: [clip!.id], option }).ok).toBe(true);
    expect(clipOf(first, clip!.id).options.scoresFrom).toBe('osuWebsite');
    expect(JSON.parse(JSON.stringify(clipOf(first, clip!.id))).options.scoresFrom).toBe(
      'osuWebsite',
    );
  });
});

describe('an export job', () => {
  it.each(['osuWebsite', 'local'] as const)('carries the source used, %s', (unset) => {
    const { state, a, b } = twoBoards();
    const option = { key: 'scoresFrom', value: 'both' };
    expect(state.edit({ op: 'setLook', clips: [b], option }).ok).toBe(true);
    const job = buildExportJob({
      source: {
        kind: 'replay',
        replayId: 'stable:0123abcd',
        beatmap: { setId: 'imported:Some Set', md5: MD5 },
        utcOffset: 0,
      },
      prefs: DEFAULT_PREFS,
      project: { ...state.project, skipIntro: false },
      unsetScoresFrom: unset,
      local: { rows: [] },
    });
    expect(checkExportJob(job)).toBeNull();
    const boards = elementClipsOf(job.timeline).filter((clip) => clip.type === 'leaderboard');
    expect(boards.find((clip) => clip.id === a)!.options.scoresFrom).toBe(unset);
    expect(boards.find((clip) => clip.id === b)!.options.scoresFrom).toBe('both');
    // The project keeps no choice of it.
    expect(clipOf(state, a).options).not.toHaveProperty('scoresFrom');
  });

  it('draws the rows the preview does', async () => {
    const { pool } = await playOn('notConfigured');
    for (const options of [{}, { scoresFrom: 'osuWebsite' }, { scoresFrom: 'both' }]) {
      await pool.ensure([board(options)]);
      const used = board({ scoresFrom: 'local', ...options });
      const exported = new BoardPool(null, [], 'lazer');
      exported.seed(pool.exported([board(options)]), pool.exportedLocal([board(options)]));
      exported.setPlay({ client: 'lazer', hasPp: true });
      expect(drawn(exported, used)).toEqual(drawn(pool, board(options)));
    }
  });
});
