/**
 * The rows of a leaderboard as one kind of row: a score of the website, a replay of the library
 * and a row the user added all have the same nine values, each row starts with its own and a
 * typed value lies over them until it is put back. The rows are ranked by what they show; of
 * rows that show the same value, those that come from a source are first, then the play's own
 * row, then the rows the user added, so that adding a row never moves the play.
 */
import { describe, expect, it } from 'vitest';
import type { EditTimeline, ElementClip } from '../src/edit/edit-timeline.ts';
import { BOARD_ROW_FIELDS } from '../src/style-packs/row-reads.ts';
import { boardRowEntries } from '../src/widgets/board-row-entries.ts';
import { addedRowAtPlayEnd } from '../src/widgets/board-row-of-play.ts';
import type { BoardRowEntry } from '../src/widgets/board-row-entries.ts';
import { ROW_VALUE_FIELDS } from '../src/widgets/board-rows.ts';
import type { AddedRow, BoardRows, RowEdit } from '../src/widgets/board-rows.ts';
import { liveLeaderboard, livePlace, livePlaceKnown } from '../src/widgets/leaderboard.ts';
import { leaderboardPlaces, playEndPlace } from '../src/widgets/leaderboard-places.ts';
import type { LocalRow } from '../src/widgets/local-rows.ts';
import type { LeaderboardSource, LiveValues } from '../src/widgets/widget-data.ts';
import { element, timeline, videoTrack } from './edit-fixtures.ts';
import { clipOf, ok } from './edit-ops-fixtures.ts';
import { QUERY, RECORD, SCORES, score, sources } from './leaderboard-fixtures.ts';

const PICTURE = { sha256: 'b'.repeat(64), type: 'png' as const, name: 'me.png' };
const OWN = { asset: PICTURE, frame: { x: 0.5, y: 0, scale: 2 } };

const LIVE: LiveValues = {
  score: 850_000,
  accuracy: 0.98,
  combo: 10,
  maxCombo: 10,
  misses: 0,
  health: 1,
  grade: 'A',
};

/** Alpha 100 pp / 900k, Bravo 130 pp / 800k, Charlie 60 pp / 700k (the ids are the totals). */
const ALPHA = 's:900000';

/** A replay of the library: 110 pp, 950k, graded A with two misses. */
const LOCAL: LocalRow = {
  id: 'r:0123456789abcdef',
  name: 'Zed',
  source: 'imported',
  client: 'lazer',
  score: 950_000,
  accuracy: 0.97,
  combo: 99,
  misses: 2,
  mods: ['HD'],
  grade: 'A',
  pp: 110,
};

/** A row as a version before rows had grades stored one that was added: no grade, no misses. */
const OLD_ADDED: AddedRow = {
  id: 'old',
  name: 'Made up',
  score: 850_000,
  accuracy: 0.96,
  combo: 5,
  mods: 'HD',
  pp: 90,
};

function board(
  rows: BoardRows | undefined,
  order: 'pp' | 'score' = 'pp',
  extra: Partial<LeaderboardSource> = {},
): LeaderboardSource {
  return { scores: SCORES, order, ...(rows === undefined ? {} : { rows }), ...extra };
}

const entryOf = (source: LeaderboardSource, id: string): BoardRowEntry =>
  boardRowEntries(source, false).find((entry) => entry.id === id)!;

/** The rows the live leaderboard lists, as `name:rank`, with the live row as `*`. */
function names(source: LeaderboardSource, pp: number | null = 80, live = LIVE): string[] {
  return liveLeaderboard(source, sources({ leaderboard: source }), live, pp, 'A').rows.map(
    (row) => `${row.live ? '*' : row.username}:${row.rank}`,
  );
}

/** One leaderboard clip, to make the edits the inspector makes. */
function scenario(rows?: BoardRows): EditTimeline {
  return timeline({
    video: [
      videoTrack('boards', [
        element('a', 'leaderboard', 0, 4000, rows === undefined ? {} : { rows }),
      ]),
    ],
  });
}

const rowsOf = (tl: EditTimeline): BoardRows | undefined => (clipOf(tl, 'a') as ElementClip).rows;

/** What each value of a row is typed as, and what the row then shows of it. */
const TYPED: {
  [F in (typeof BOARD_ROW_FIELDS)[number]]: [RowEdit[F], (row: BoardRowEntry['row']) => unknown];
} = {
  name: ['Anon', (row) => row.username],
  avatar: [OWN, (row) => row.typed?.avatar],
  grade: ['D', (row) => row.grade],
  mods: ['HDDT', (row) => row.mods.join('')],
  accuracy: [0.5, (row) => row.accuracy],
  combo: [7, (row) => row.maxCombo],
  misses: [42, (row) => row.misses],
  pp: [75, (row) => row.pp],
  score: [123, (row) => row.total],
};

describe('the values of a row', () => {
  it('are the nine a leaderboard gives a style, for every kind of row', () => {
    expect([...ROW_VALUE_FIELDS]).toEqual([...BOARD_ROW_FIELDS]);
  });

  it('show a grade typed for a score of the website', () => {
    const typed = board({ edits: { [ALPHA]: { grade: 'XH' } }, added: [] });
    expect(entryOf(typed, ALPHA).row.grade).toBe('XH');
    expect(entryOf(typed, ALPHA).source.grade).toBe('S');
    // The row the board draws is that row.
    const drawn = liveLeaderboard(typed, sources({ leaderboard: typed }), LIVE, 80, 'A').rows;
    expect(drawn.find((row) => row.id === ALPHA)!.grade).toBe('XH');
  });

  it('show the misses typed for a score of the website', () => {
    const typed = board({ edits: { [ALPHA]: { misses: 42 } }, added: [] });
    expect(entryOf(typed, ALPHA).row.misses).toBe(42);
    expect(entryOf(typed, ALPHA).source.misses).toBe(0);
    const drawn = liveLeaderboard(typed, sources({ leaderboard: typed }), LIVE, 80, 'A').rows;
    expect(drawn.find((row) => row.id === ALPHA)!.misses).toBe(42);
  });

  it('give a replay of the library its file’s grade back when a typed grade is reset', () => {
    let tl = ok(scenario(), {
      op: 'setRows',
      changes: [{ clip: 'a', row: LOCAL.id, set: { grade: 'XH' } }],
    }).timeline;
    const withLocal = (): LeaderboardSource => board(rowsOf(tl), 'pp', { local: [LOCAL] });
    expect(entryOf(withLocal(), LOCAL.id).row.grade).toBe('XH');
    tl = ok(tl, {
      op: 'setRows',
      changes: [{ clip: 'a', row: LOCAL.id, reset: ['grade'] }],
    }).timeline;
    expect(rowsOf(tl)).toBeUndefined();
    expect(entryOf(withLocal(), LOCAL.id).row.grade).toBe('A');
  });

  it.each(BOARD_ROW_FIELDS)('go back to the website’s when the typed %s is reset', (field) => {
    const [value, shown] = TYPED[field];
    const before = shown(entryOf(board(undefined), ALPHA).row);
    let tl = ok(scenario(), {
      op: 'setRows',
      changes: [{ clip: 'a', row: ALPHA, set: { [field]: value } }],
    }).timeline;
    expect(shown(entryOf(board(rowsOf(tl)), ALPHA).row)).toEqual(value);
    expect(shown(entryOf(board(rowsOf(tl)), ALPHA).row)).not.toEqual(before);
    expect(entryOf(board(rowsOf(tl)), ALPHA).edited).toBe(true);
    tl = ok(tl, { op: 'setRows', changes: [{ clip: 'a', row: ALPHA, reset: [field] }] }).timeline;
    expect(rowsOf(tl)).toBeUndefined();
    expect(shown(entryOf(board(rowsOf(tl)), ALPHA).row)).toEqual(before);
  });

  it('follow the website’s scores when they are had again, except what was typed', () => {
    const rows: BoardRows = { edits: { [ALPHA]: { pp: 75, grade: 'D' } }, added: [] };
    const again = [
      { ...SCORES[0]!, pp: 111, accuracy: 0.42, maxCombo: 77, rank: 'A' as const },
      ...SCORES.slice(1),
    ];
    const entry = entryOf({ scores: again, order: 'pp', rows }, ALPHA);
    // Not typed: the new values.
    expect(entry.row).toMatchObject({ accuracy: 0.42, maxCombo: 77 });
    // Typed: as typed, whatever the website says now.
    expect(entry.row).toMatchObject({ pp: 75, grade: 'D' });
    expect(entry.source).toMatchObject({ pp: 111, grade: 'A' });
  });
});

describe('a row the user added', () => {
  const added: AddedRow = { ...OLD_ADDED, id: 'mine', grade: 'B', misses: 3 };

  it('starts with the values it was added with and goes back to them', () => {
    let tl = ok(scenario(), { op: 'addRows', clips: ['a'], row: added }).timeline;
    const start = entryOf(board(rowsOf(tl)), 'a:mine');
    expect(start.source).toEqual(start.row);
    expect(start.edited).toBe(false);
    expect(start.row).toMatchObject({ username: 'Made up', pp: 90, grade: 'B', misses: 3 });
    tl = ok(tl, {
      op: 'setRows',
      changes: [{ clip: 'a', row: 'a:mine', set: { pp: 500, name: 'Renamed', grade: 'XH' } }],
    }).timeline;
    const typed = entryOf(board(rowsOf(tl)), 'a:mine');
    expect(typed.row).toMatchObject({ username: 'Renamed', pp: 500, score: 500, grade: 'XH' });
    expect(typed.source).toMatchObject({ username: 'Made up', pp: 90, grade: 'B' });
    expect(typed.edited).toBe(true);
    tl = ok(tl, {
      op: 'setRows',
      changes: [{ clip: 'a', row: 'a:mine', reset: ['pp', 'name', 'grade'] }],
    }).timeline;
    expect(entryOf(board(rowsOf(tl)), 'a:mine').row).toEqual(start.row);
  });

  it('keeps what is typed for it with the typed values of the other rows', () => {
    let tl = ok(scenario(), { op: 'addRows', clips: ['a'], row: added }).timeline;
    tl = ok(tl, {
      op: 'setRows',
      changes: [{ clip: 'a', row: 'a:mine', set: { pp: 500, avatar: OWN } }],
    }).timeline;
    expect(rowsOf(tl)).toEqual({
      edits: { 'a:mine': { pp: 500, avatar: OWN } },
      added: [added],
    });
    // The picture typed for it is the one drawn.
    expect(entryOf(board(rowsOf(tl)), 'a:mine').row.typed).toEqual({ name: true, avatar: OWN });
  });

  it('has the grade it was added with; one stored without a grade has that of its accuracy', () => {
    const made = addedRowAtPlayEnd('new', sources(), RECORD, 'C');
    expect(made.grade).toBe('C');
    expect(entryOf(board({ edits: {}, added: [made] }), 'a:new').row.grade).toBe('C');
    // Stored before rows had grades: the usual band of the accuracy it shows (96 % is an S).
    const old = board({ edits: {}, added: [OLD_ADDED] });
    expect(entryOf(old, 'a:old').row).toMatchObject({ grade: 'S', misses: 0 });
    expect(entryOf(old, 'a:old').gradeFollowsAccuracy).toBe(true);
    const lower = board({ edits: { 'a:old': { accuracy: 0.85 } }, added: [OLD_ADDED] });
    expect(entryOf(lower, 'a:old').row.grade).toBe('B');
    // A grade typed for it is the grade.
    const typed = board({
      edits: { 'a:old': { accuracy: 0.85, grade: 'XH' } },
      added: [OLD_ADDED],
    });
    expect(entryOf(typed, 'a:old').row.grade).toBe('XH');
    // A row with a grade of its own keeps it whatever accuracy is typed.
    const kept = board({ edits: { 'a:new': { accuracy: 0.1 } }, added: [made] });
    expect(entryOf(kept, 'a:new').row.grade).toBe('C');
    expect(entryOf(kept, 'a:new').gradeFollowsAccuracy).toBe(false);
  });
});

describe('rows that show the same value', () => {
  /** Rows of every kind at 100 pp and 900k, the play's value too. */
  const tied: BoardRows = {
    edits: {},
    added: [
      { ...OLD_ADDED, id: 'first', name: 'Added 1', pp: 100, score: 900_000 },
      { ...OLD_ADDED, id: 'second', name: 'Added 2', pp: 100, score: 900_000 },
    ],
  };
  const local: LocalRow = { ...LOCAL, name: 'Local', pp: 100, score: 900_000 };

  it.each(['pp', 'score'] as const)(
    'are in the order: rows of a source, the play, rows added (by %s)',
    (order) => {
      const source = board(tied, order, { local: [local] });
      const live = { ...LIVE, score: 900_000 };
      const listed = names(source, 100, live);
      const at = (name: string): number => listed.findIndex((row) => row.startsWith(`${name}:`));
      expect(at('Alpha')).toBeLessThan(at('*'));
      expect(at('Local')).toBeLessThan(at('*'));
      expect(at('*')).toBeLessThan(at('Added 1'));
      expect(at('Added 1')).toBeLessThan(at('Added 2'));
      // The place the play's row moves by is the same one.
      const value = order === 'pp' ? 100 : 900_000;
      expect(livePlace(source, sources({ leaderboard: source }), value)).toBe(at('*'));
    },
  );

  it('keep a typed value of a source’s row above the play', () => {
    const source = board({ edits: { 's:700000': { pp: 80 } }, added: [] });
    expect(names(source, 80)).toEqual(['Bravo:1', 'Alpha:2', 'Charlie:3', '*:4']);
  });
});

describe('adding a row with the plus button', () => {
  /** The play's values where it ends, as the record and the pp calculation have them. */
  const END: LiveValues = { ...LIVE, score: 950_000, accuracy: 0.9, maxCombo: 30, misses: 2 };

  it('starts the row at the values of the end of the play, wherever the playhead is', () => {
    const made = addedRowAtPlayEnd('new', sources(), RECORD, 'A');
    expect(made).toEqual({
      id: 'new',
      name: 'New player',
      score: 950_000,
      accuracy: 0.9,
      combo: 30,
      mods: '',
      pp: 120,
      grade: 'A',
      misses: 2,
    });
    // Early in the play the play is still below the row it will tie with.
    const source = board({ edits: {}, added: [made] });
    expect(names(source, 5, { ...LIVE, score: 100_000 })).toEqual([
      'Bravo:1',
      'New player:2',
      'Alpha:3',
      'Charlie:4',
      '*:5',
    ]);
    // A play that failed has the pp it stopped at; one with no pp has none.
    const failed = sources({ markedFailTime: 2200 });
    expect(addedRowAtPlayEnd('new', failed, RECORD, 'F')).toMatchObject({ pp: 40, grade: 'F' });
    expect(addedRowAtPlayEnd('new', sources({ performance: null }), RECORD, 'A').pp).toBeNull();
  });

  it('writes the mods of the play, Classic left out', () => {
    const modded = sources({
      mods: [{ acronym: 'HD' }, { acronym: 'CL' }, { acronym: 'DT' }],
    } as never);
    expect(addedRowAtPlayEnd('new', modded, RECORD, 'A').mods).toBe('HDDT');
  });

  it.each(['pp', 'score'] as const)(
    'leaves the play where it ends on the board (by %s)',
    (order) => {
      const before = board(undefined, order);
      const made = addedRowAtPlayEnd('new', sources({ leaderboard: before }), RECORD, 'A');
      const tl = ok(scenario(), { op: 'addRows', clips: ['a'], row: made }).timeline;
      const after = board(rowsOf(tl), order);
      const rankOf = (source: LeaderboardSource): number | null =>
        liveLeaderboard(source, sources({ leaderboard: source }), END, 120, 'A').liveRank;
      expect(rankOf(before)).toBe(order === 'pp' ? 2 : 1);
      expect(rankOf(after)).toBe(rankOf(before));
      // The places over the whole play end on the same one.
      const last = (source: LeaderboardSource): unknown =>
        leaderboardPlaces(sources({ leaderboard: source }), RECORD, QUERY).at(-1);
      expect(last(after)).toMatchObject({ place: order === 'pp' ? 1 : 0, known: true });
      expect((last(after) as { place: number }).place).toBe(
        (last(before) as { place: number }).place,
      );
      // The place the play ends on, as the notice after the plus button says it.
      const endOf = (source: LeaderboardSource): number | null =>
        playEndPlace(sources({ leaderboard: source }), RECORD, QUERY);
      expect(endOf(before)).toBe(order === 'pp' ? 2 : 1);
      expect(endOf(after)).toBe(endOf(before));
    },
  );

  it('knows no place for the play where it ends without a board, or below a full one', () => {
    expect(playEndPlace(sources({ leaderboard: null }), RECORD, QUERY)).toBeNull();
    const full = board(undefined, 'pp', { limits: [SCORES[2]!] });
    const low = sources({
      leaderboard: full,
      performance: {
        ...sources().performance!,
        points: [{ time: 1000, starRating: 1, pp: 5, fcPp: 9 }],
      },
    });
    expect(playEndPlace(low, RECORD, QUERY)).toBeNull();
    // A play that failed ends where it stopped: at 40 pp, below all three scores.
    expect(playEndPlace(sources({ markedFailTime: 2200 }), RECORD, QUERY)).toBe(4);
  });

  it('leaves a play below every row of a full board without a place', () => {
    // A board that came back full: more scores may rank above a play below its rows.
    const full = (rows?: BoardRows): LeaderboardSource =>
      board(rows, 'pp', { limits: [SCORES[2]!] });
    const low = sources({
      performance: {
        ...sources().performance!,
        points: [{ time: 1000, starRating: 1, pp: 5, fcPp: 9 }],
      },
    });
    const made = addedRowAtPlayEnd('new', low, RECORD, 'A');
    expect(made.pp).toBe(5);
    expect(livePlaceKnown(full(), low, 5)).toBe(false);
    const after = full({ edits: {}, added: [made] });
    expect(livePlaceKnown(after, low, 5)).toBe(false);
    expect(names(after, 5)).toEqual(['Bravo:1', 'Alpha:2', 'Charlie:3', '*:null', 'New player:5']);
    // A row added below the play, as before, makes its place known.
    const lower = full({ edits: {}, added: [{ ...made, pp: 1 }] });
    expect(livePlaceKnown(lower, low, 5)).toBe(true);
  });

  it('ranks a score of the website that ties with the play above it, as it always did', () => {
    const tie = [...SCORES, score('Delta', 80, 850_000)];
    expect(names({ scores: tie, order: 'pp' }, 80)).toEqual([
      'Bravo:1',
      'Alpha:2',
      'Delta:3',
      '*:4',
      'Charlie:5',
    ]);
  });
});
