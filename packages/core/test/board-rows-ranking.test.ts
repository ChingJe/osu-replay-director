/**
 * What a leaderboard lists when its clip changed rows (`BoardRows`): the rows left off or listed
 * again, the values typed and the rows added, all ranked by the values they show, the board cut to
 * its size, and the live row placed among them. A board of a clip with no rows is what it always
 * was.
 */
import { describe, expect, it } from 'vitest';
import { boardRowEntries } from '../src/widgets/board-row-entries.ts';
import {
  boardRows,
  liveLeaderboard,
  livePlace,
  livePlaceKnown,
} from '../src/widgets/leaderboard.ts';
import type { BoardRows } from '../src/widgets/board-rows.ts';
import type { LeaderboardSource } from '../src/widgets/widget-data.ts';
import { followFrame } from '../src/style-packs/run/follow.ts';
import type { Item } from '../src/style-packs/run/values.ts';
import { SCORES, score, sources } from './leaderboard-fixtures.ts';

const LIVE = {
  score: 850_000,
  accuracy: 0.98,
  combo: 10,
  maxCombo: 10,
  misses: 0,
  health: 1,
  grade: 'A' as const,
};

/** Alpha 100pp / 900k, Bravo 130pp / 800k, Charlie 60pp / 700k (ids are the totals). */
/** Fifty scores from 150 pp down by one. */
const MANY = Array.from({ length: 50 }, (_, i) => score(`P${i}`, 150 - i, 100_000 + i));

const ALPHA = 's:900000';
const BRAVO = 's:800000';
const CHARLIE = 's:700000';

function board(
  rows: BoardRows | undefined,
  order: 'pp' | 'score' = 'pp',
  extra: Partial<LeaderboardSource> = {},
): LeaderboardSource {
  return { scores: SCORES, order, ...(rows === undefined ? {} : { rows }), ...extra };
}

/** The rows the live leaderboard lists, as `name:rank`, with the live row as `*`. */
function names(source: LeaderboardSource, pp = 80, client: 'lazer' | 'stable' = 'lazer'): string[] {
  const here = sources({ client, leaderboard: source });
  return liveLeaderboard(source, here, LIVE, pp, 'A').rows.map(
    (row) => `${row.live ? '*' : row.username}:${row.rank}`,
  );
}

describe('a board with no rows of its own', () => {
  it('lists the website’s scores best first with the live row placed, as it always did', () => {
    expect(names(board(undefined))).toEqual(['Bravo:1', 'Alpha:2', '*:3', 'Charlie:4']);
    expect(names(board(undefined, 'score'), 80)).toEqual([
      'Alpha:1',
      '*:2',
      'Bravo:3',
      'Charlie:4',
    ]);
    // Empty rows change nothing either.
    expect(names(board({ edits: {}, added: [] }))).toEqual(names(board(undefined)));
  });

  it('keeps the first `size` scores as the website gave them, then sorts them', () => {
    expect(names({ scores: SCORES, order: 'pp', size: 50 })).toEqual(names(board(undefined)));
    // The 51st score has the highest pp but is cut: the board lists the first 50 as given.
    const many = [...MANY, score('Cut', 5000, 1)];
    const rows = liveLeaderboard(
      { scores: many, order: 'pp', size: 50 },
      sources(),
      LIVE,
      1000,
      'A',
    ).rows;
    expect(rows.map((row) => row.username)).not.toContain('Cut');
    expect(rows).toHaveLength(51);
    expect(rows[0]).toMatchObject({ live: true, rank: 1 });
  });

  it('gives each row the id of its score', () => {
    const rows = liveLeaderboard(board(undefined), sources(), LIVE, 80, 'A').rows;
    expect(rows.filter((row) => !row.live).map((row) => row.id)).toEqual([BRAVO, ALPHA, CHARLIE]);
    expect(rows.find((row) => row.live)!.id).toBeUndefined();
  });
});

describe('a row left off', () => {
  it('leaves the board and the places below it move up; ticking it again lists it', () => {
    const off = board({ edits: { [BRAVO]: { shown: false } }, added: [] });
    expect(names(off)).toEqual(['Alpha:1', '*:2', 'Charlie:3']);
    const again = board({ edits: { [BRAVO]: { shown: true } }, added: [] });
    expect(names(again)).toEqual(names(board(undefined)));
  });

  it('keeps what is typed for a row that is not there, and uses it when the row returns', () => {
    const gone = board({ edits: { 's:424242': { name: 'Nobody', pp: 999 } }, added: [] });
    expect(names(gone)).toEqual(names(board(undefined)));
    const back = {
      scores: [...SCORES, { ...score('Delta', 10, 424_242), scoreId: 424_242 }],
      order: 'pp' as const,
      rows: gone.rows!,
    };
    expect(names(back, 80)).toEqual(['Nobody:1', 'Bravo:2', 'Alpha:3', '*:4', 'Charlie:5']);
  });

  it('a live row below every listed row of a full board has no place', () => {
    const full = board({ edits: { [BRAVO]: { shown: false } }, added: [] }, 'pp', {
      limits: [SCORES[2]!],
    });
    expect(names(full, 10)).toEqual(['Alpha:1', 'Charlie:2', '*:null']);
    expect(livePlaceKnown(full, sources(), 10)).toBe(false);
    expect(livePlace(full, sources(), 80)).toBe(1);
  });
});

describe('values typed for a row', () => {
  it('rank the row by what it shows: a typed pp moves it in a pp board', () => {
    const typed = board({ edits: { [CHARLIE]: { pp: 200 } }, added: [] });
    expect(names(typed)).toEqual(['Charlie:1', 'Bravo:2', 'Alpha:3', '*:4']);
    const rows = liveLeaderboard(typed, sources(), LIVE, 80, 'A').rows;
    expect(rows[0]).toMatchObject({ username: 'Charlie', pp: 200, score: 200, total: 700_000 });
  });

  it('rank the row by its typed score in a score board and keep its pp', () => {
    const typed = board({ edits: { [CHARLIE]: { score: 5_000_000 } }, added: [] }, 'score');
    expect(names(typed)).toEqual(['Charlie:1', 'Alpha:2', '*:3', 'Bravo:4']);
    const first = liveLeaderboard(typed, sources(), LIVE, 80, 'A').rows[0]!;
    expect(first).toMatchObject({ pp: 60, score: 5_000_000, total: 5_000_000 });
    // A typed pp in a score board changes what the row shows, not where it is.
    const ppOnly = board({ edits: { [CHARLIE]: { pp: 1000 } }, added: [] }, 'score');
    expect(names(ppOnly)).toEqual(names(board(undefined, 'score')));
  });

  it('show the name, accuracy, combo and mods that were typed, and say what was typed', () => {
    const typed = board({
      edits: {
        [ALPHA]: {
          name: 'Anon',
          accuracy: 0.5,
          combo: 7,
          mods: 'HDDT',
          avatar: { asset: null, frame: { x: 0, y: 0, scale: 1 } },
        },
      },
      added: [],
    });
    const row = liveLeaderboard(typed, sources(), LIVE, 80, 'A').rows.find((r) => r.id === ALPHA)!;
    expect(row).toMatchObject({ username: 'Anon', accuracy: 0.5, maxCombo: 7, mods: ['HD', 'DT'] });
    expect(row.typed).toEqual({
      name: true,
      avatar: { asset: null, frame: { x: 0, y: 0, scale: 1 } },
    });
    // A row nothing was typed for says nothing.
    expect(
      liveLeaderboard(typed, sources(), LIVE, 80, 'A').rows.find((r) => r.id === BRAVO)!.typed,
    ).toBeUndefined();
    // No mods typed is a row with none.
    const none = board({ edits: { [ALPHA]: { mods: '' } }, added: [] });
    expect(
      liveLeaderboard(none, sources(), LIVE, 80, 'A').rows.find((r) => r.id === ALPHA)!.mods,
    ).toEqual([]);
  });

  it('leave the rate of the play behind when the mods are typed, and only then', () => {
    const fast = {
      ...SCORES[0]!,
      mods: [{ acronym: 'DT', settings: { speed_change: 1.15 } }],
    };
    const rowOf = (edit: { mods?: string; name?: string }) =>
      liveLeaderboard(
        { ...board({ edits: { [ALPHA]: edit }, added: [] }), scores: [fast] },
        sources(),
        LIVE,
        80,
        'A',
      ).rows.find((r) => r.id === ALPHA)!;
    expect(rowOf({ name: 'Anon' })).toMatchObject({ mods: ['DT'], rate: 1.15 });
    expect(rowOf({ mods: 'DT' })).not.toHaveProperty('rate');
  });

  it('do not change the live row', () => {
    const typed = board({ edits: { [ALPHA]: { name: 'Anon', pp: 1 } }, added: [] });
    const live = liveLeaderboard(typed, sources(), LIVE, 80, 'A').rows.find((r) => r.live)!;
    expect(live).toMatchObject({ username: 'Player', pp: 80, accuracy: 0.98, maxCombo: 10 });
    expect(live.typed).toBeUndefined();
  });

  it('list a score a stable play has no stable total for only when a score is typed for it', () => {
    const lazerOnly = { ...score('Echo', 50, 500_000), legacyTotalScore: null };
    const scores = [...SCORES.map((s) => ({ ...s, legacyTotalScore: s.totalScore })), lazerOnly];
    const rows = (edits: BoardRows['edits']): string[] =>
      names({ scores, order: 'score', rows: { edits, added: [] } }, 80, 'stable');
    expect(rows({})).not.toContain('Echo:3');
    expect(rows({ [rowIdOf(lazerOnly)]: { score: 5_000_000 } })[0]).toBe('Echo:1');
  });
});

function rowIdOf(score: { scoreId: number }): string {
  return `s:${score.scoreId}`;
}

describe('rows added', () => {
  const added = (extra: Partial<BoardRows['added'][number]> = {}) => ({
    id: 'mine',
    name: 'Made up',
    score: 850_000,
    accuracy: 0.9,
    combo: 5,
    mods: 'HD',
    pp: 90,
    ...extra,
  });

  it('are ranked with the others by the value the board is ordered by', () => {
    expect(names(board({ edits: {}, added: [added()] }))).toEqual([
      'Bravo:1',
      'Alpha:2',
      'Made up:3',
      '*:4',
      'Charlie:5',
    ]);
    expect(names(board({ edits: {}, added: [added({ score: 860_000 })] }, 'score'), 80)).toEqual([
      'Alpha:1',
      'Made up:2',
      '*:3',
      'Bravo:4',
      'Charlie:5',
    ]);
    // An added row with the play's own score ranks below the play.
    expect(names(board({ edits: {}, added: [added()] }, 'score'), 80)).toEqual([
      'Alpha:1',
      '*:2',
      'Made up:3',
      'Bravo:4',
      'Charlie:5',
    ]);
  });

  it('have the values they were given, a grade and no website player', () => {
    const row = liveLeaderboard(
      board({ edits: {}, added: [added({ pp: null })] }),
      sources(),
      LIVE,
      80,
      'A',
    ).rows.find((r) => r.id === 'a:mine')!;
    expect(row).toMatchObject({
      username: 'Made up',
      userId: null,
      pp: null,
      total: 850_000,
      accuracy: 0.9,
      maxCombo: 5,
      misses: 0,
      mods: ['HD'],
      grade: 'A',
      live: false,
      typed: { name: true, avatar: undefined },
    });
    // A row with no pp ranks as 0 pp in a pp board: last.
    expect(names(board({ edits: {}, added: [added({ pp: null })] })).at(-1)).toBe('Made up:5');
  });

  it('can be left off with the tick, and the board is cut to its size after they are ranked', () => {
    const off = board({ edits: { 'a:mine': { shown: false } }, added: [added()] });
    expect(names(off)).toEqual(names(board(undefined)));
    // Fifty scores fill the board: an added row that ranks above the lowest takes its place.
    const full = board(undefined) && { scores: MANY, order: 'pp' as const, size: 50 as const };
    const top = names({ ...full, rows: { edits: {}, added: [added({ pp: 1000 })] } }, 1);
    expect(top[0]).toBe('Made up:1');
    expect(top).not.toContain('P49:51');
    expect(top.filter((name) => !name.startsWith('*'))).toHaveLength(50);
    // One that ranks below them all is not listed.
    const bottom = names({ ...full, rows: { edits: {}, added: [added({ pp: 1 })] } }, 1);
    expect(bottom.some((name) => name.startsWith('Made up'))).toBe(false);
  });
});

describe('a board its size cuts', () => {
  const added = (id: string, pp: number) => ({
    id,
    name: `Made up ${id}`,
    score: 1,
    accuracy: 0.9,
    combo: 5,
    mods: '',
    pp,
  });
  // 49 scores of the website and two rows added above them all: 51 rows, the lowest cut off.
  const cut: LeaderboardSource = {
    scores: MANY.slice(0, 49),
    order: 'pp',
    size: 50,
    rows: { edits: {}, added: [added('one', 500), added('two', 400)] },
  };
  const below = 1;

  it('counts the row it cut off above a play below every row', () => {
    expect(livePlace(cut, sources(), below)).toBe(51);
    expect(livePlaceKnown(cut, sources(), below)).toBe(true);
    const live = liveLeaderboard(cut, sources(), LIVE, below, 'A');
    expect(live.liveRank).toBe(52);
    expect(live.rows).toHaveLength(51);
    expect(live.rows.at(-1)).toMatchObject({ live: true, rank: 52 });
    expect(live.rows.at(-2)).toMatchObject({ username: 'P47', rank: 50 });
  });

  it('gives a play above the row it cut off the place it had', () => {
    expect(livePlace(cut, sources(), 102.5)).toBe(50);
    expect(liveLeaderboard(cut, sources(), LIVE, 102.5, 'A').liveRank).toBe(51);
  });

  it('gives no place among the rows it cut off when the website has more scores', () => {
    const full: LeaderboardSource = { ...cut, scores: [...MANY, score('More', 1, 1)] };
    expect(livePlaceKnown(full, sources(), 103.5)).toBe(true);
    expect(livePlace(full, sources(), 102.5)).toBe(50);
    expect(livePlaceKnown(full, sources(), 102.5)).toBe(false);
    expect(liveLeaderboard(full, sources(), LIVE, 102.5, 'A').liveRank).toBeNull();
  });

  it('shows the place in a window that follows the play', () => {
    const items = liveLeaderboard(cut, sources(), LIVE, below, 'A').rows as unknown as Item[];
    const options = { rows: 8, anchor: 'bottom', duration: 0, places: 4, stretch: 3 } as const;
    const frame = followFrame(options, items, null, 0)!;
    expect(frame.rows.at(-1)).toMatchObject({ live: true, rank: 52, 'rank.text': '52' });
  });
});

describe('the website’s score that is this replay', () => {
  const own = score('Player', 70, 600_000);
  const taken = (rows?: BoardRows): LeaderboardSource => ({
    scores: SCORES,
    order: 'pp',
    taken: [own],
    ...(rows === undefined ? {} : { rows }),
  });

  it('is left off by default and listed as a row of its own when ticked', () => {
    expect(names(taken())).toEqual(names(board(undefined)));
    const entry = boardRowEntries(taken(), false).find((e) => e.id === 's:600000')!;
    expect(entry).toMatchObject({
      origin: 'replay',
      shown: false,
      automatic: false,
      edited: false,
    });
    expect(names(taken({ edits: { 's:600000': { shown: true } }, added: [] }), 80)).toEqual([
      'Bravo:1',
      'Alpha:2',
      '*:3',
      'Player:4',
      'Charlie:5',
    ]);
  });
});

describe('the list of rows', () => {
  it('has every row, listed or not, with what was typed and where it came from', () => {
    const source = board({
      edits: { [BRAVO]: { shown: false }, [ALPHA]: { name: 'Anon' } },
      added: [{ id: 'x', name: 'Mine', score: 1, accuracy: 0.5, combo: 1, mods: '', pp: 1 }],
    });
    const entries = boardRows(source, { client: 'lazer' });
    expect(entries.map((e) => [e.id, e.shown, e.edited, e.origin])).toEqual([
      [BRAVO, false, false, 'website'],
      [ALPHA, true, true, 'website'],
      [CHARLIE, true, false, 'website'],
      ['a:x', true, false, 'added'],
    ]);
    expect(entries[1]!.source.username).toBe('Alpha');
    expect(entries[1]!.row.username).toBe('Anon');
    // A row the user added starts with the values it was added with.
    expect(entries[3]!.source).toEqual(entries[3]!.row);
    expect(entries[3]!.source.username).toBe('Mine');
  });

  it('is made again for other rows and the same for the same source', () => {
    const one = board({ edits: { [ALPHA]: { shown: false } }, added: [] });
    const two = board({ edits: { [ALPHA]: { shown: true } }, added: [] });
    expect(boardRows(one, { client: 'lazer' })).toBe(boardRows(one, { client: 'lazer' }));
    expect(boardRows(one, { client: 'lazer' })).not.toBe(boardRows(two, { client: 'lazer' }));
    const edited = { ...one, rows: { edits: { [ALPHA]: { shown: true } }, added: [] } };
    expect(boardRows(edited, { client: 'lazer' }).find((e) => e.id === ALPHA)!.shown).toBe(true);
  });
});
