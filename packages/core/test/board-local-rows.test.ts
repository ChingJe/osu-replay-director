/**
 * What a leaderboard lists when it takes its scores from the library's replays
 * (`LeaderboardSource.local`):
 * them alone or beside the website's, ranked by the board's order and cut to its size, a replay of
 * the other client left out of a board by score, a replay of a score the website lists shown
 * once, and the rows' edits applying to them as to any row.
 */
import { describe, expect, it } from 'vitest';
import { boardRowEntries } from '../src/widgets/board-row-entries.ts';
import { boardRows, liveLeaderboard, livePlaceKnown } from '../src/widgets/leaderboard.ts';
import { playerNameKey, playersByName } from '../src/widgets/local-rows.ts';
import type { LocalRow } from '../src/widgets/local-rows.ts';
import type { BoardRows } from '../src/widgets/board-rows.ts';
import type { LeaderboardSource } from '../src/widgets/widget-data.ts';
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

/** A local row of `name` with `pp` and `score`; the id is made from the name. */
function local(
  name: string,
  pp: number | null,
  total: number,
  change: Partial<LocalRow> = {},
): LocalRow {
  return {
    id: `r:${Buffer.from(name).toString('hex').padStart(8, '0')}`,
    name,
    source: 'imported',
    client: 'lazer',
    score: total,
    accuracy: 0.97,
    combo: 99,
    misses: 2,
    mods: ['HD'],
    grade: 'A',
    pp,
    ...change,
  };
}

const idOf = (name: string): string => local(name, 0, 0).id;

const ZED = local('Zed', 110, 950_000);
const YAN = local('Yan', 20, 100_000);

/** The rows the live leaderboard lists, as `name:rank`, with the live row as `*`. */
function names(
  source: LeaderboardSource,
  pp = 80,
  client: 'lazer' | 'stable' = 'lazer',
  live = LIVE.score,
): string[] {
  const here = sources({ client, leaderboard: source });
  return liveLeaderboard(source, here, { ...LIVE, score: live }, pp, 'A').rows.map(
    (row) => `${row.live ? '*' : row.username}:${row.rank}`,
  );
}

describe('a board of local replays alone', () => {
  it('lists the replays ranked by pp with the live row placed among them', () => {
    const source: LeaderboardSource = { scores: [], order: 'pp', local: [YAN, ZED] };
    expect(names(source)).toEqual(['Zed:1', '*:2', 'Yan:3']);
  });

  it('gives each row the id of its replay and the values of its file', () => {
    const source: LeaderboardSource = { scores: [], order: 'pp', local: [ZED] };
    const here = sources({ leaderboard: source });
    const row = liveLeaderboard(source, here, LIVE, 80, 'A').rows.find((r) => !r.live)!;
    expect(row).toMatchObject({
      id: ZED.id,
      username: 'Zed',
      userId: null,
      pp: 110,
      total: 950_000,
      accuracy: 0.97,
      maxCombo: 99,
      misses: 2,
      mods: ['HD'],
      grade: 'A',
    });
  });

  it('ranks by score: a replay of the play’s own client by its total, the other client’s left out', () => {
    const stable = local('Stable', 10, 700_000, { client: 'stable' });
    const source: LeaderboardSource = { scores: [], order: 'score', local: [ZED, stable, YAN] };
    // A lazer play is ranked among lazer replays only.
    expect(names(source, 80, 'lazer')).toEqual(['Zed:1', '*:2', 'Yan:3']);
    // A stable play is ranked among stable replays only.
    expect(names(source, 80, 'stable')).toEqual(['*:1', 'Stable:2']);
  });

  it('lists a replay of the other client by pp, which every client shares', () => {
    const stable = local('Stable', 90, 700_000, { client: 'stable' });
    const source: LeaderboardSource = { scores: [], order: 'pp', local: [stable] };
    expect(names(source, 80, 'lazer')).toEqual(['Stable:1', '*:2']);
  });

  it('puts a replay without pp last in a board by pp, as a score without pp is', () => {
    const source: LeaderboardSource = {
      scores: [],
      order: 'pp',
      local: [local('None', null, 500_000), YAN],
    };
    expect(names(source, 0)).toEqual(['Yan:1', 'None:2', '*:3']);
  });

  it('lists nothing but the live row without replays', () => {
    expect(names({ scores: [], order: 'pp', local: [] })).toEqual(['*:1']);
  });

  it('cuts the rows to the size of the board and has no place below them', () => {
    const many = Array.from({ length: 60 }, (_, i) => local(`P${i}`, 200 - i, 1_000_000 - i));
    const source: LeaderboardSource = { scores: [], order: 'pp', local: many, size: 50 };
    const rows = liveLeaderboard(source, sources({ leaderboard: source }), LIVE, 1, 'A').rows;
    expect(rows).toHaveLength(51);
    // Below the 50 rows listed more rows rank above the play: its place is not known.
    expect(rows.at(-1)).toMatchObject({ live: true, rank: null });
    expect(livePlaceKnown(source, sources(), 1)).toBe(false);
    expect(livePlaceKnown(source, sources(), 199.5)).toBe(true);
  });
});

describe('a board of both', () => {
  it('merges the website’s scores and the replays, ranked by the board’s order', () => {
    const source: LeaderboardSource = { scores: SCORES, order: 'pp', local: [ZED, YAN] };
    // Bravo 130, Zed 110, Alpha 100, live 80, Charlie 60, Yan 20.
    expect(names(source)).toEqual(['Bravo:1', 'Zed:2', 'Alpha:3', '*:4', 'Charlie:5', 'Yan:6']);
    // By score, lazer play: Zed 950k, Alpha 900k, Bravo 800k, live 850k, Charlie 700k, Yan 100k.
    expect(names({ ...source, order: 'score' }, 80)).toEqual([
      'Zed:1',
      'Alpha:2',
      '*:3',
      'Bravo:4',
      'Charlie:5',
      'Yan:6',
    ]);
  });

  it('cuts the website’s scores to the size first, then the rows listed to the size', () => {
    const website = Array.from({ length: 50 }, (_, i) => score(`W${i}`, 150 - i, 100_000 + i));
    const source: LeaderboardSource = {
      scores: website,
      order: 'pp',
      size: 50,
      local: [local('Top', 500, 1)],
    };
    const rows = liveLeaderboard(source, sources({ leaderboard: source }), LIVE, 1000, 'A').rows;
    // 50 website scores and one replay: 51 rows are made, the board lists the best 50, and the
    // live row (1000 pp) takes the first place.
    expect(rows).toHaveLength(51);
    expect(rows[0]).toMatchObject({ live: true, rank: 1 });
    expect(rows[1]).toMatchObject({ username: 'Top', rank: 2 });
    expect(rows.map((r) => r.username)).not.toContain('W49');
  });

  it('has a place below the rows where every row is listed, the replays left out not counted', () => {
    const website = Array.from({ length: 49 }, (_, i) => score(`W${i}`, 150 - i, 100_000 + i));
    const twin = local('Twin', 150, 100_000, { scoreId: website[0]!.scoreId });
    const unticked = local('Unticked', 10, 1);
    const source: LeaderboardSource = {
      scores: website,
      order: 'pp',
      size: 50,
      local: [twin, unticked],
      rows: { edits: { [unticked.id]: { shown: false } }, added: [] },
    };
    expect(livePlaceKnown(source, sources(), 1)).toBe(true);
  });

  it('lists a replay downloaded for a score the website lists once, as the website’s row', () => {
    const twin = local('Alpha again', 100, 900_000, { scoreId: SCORES[0]!.scoreId });
    const source: LeaderboardSource = { scores: SCORES, order: 'pp', local: [twin] };
    expect(names(source)).toEqual(['Bravo:1', 'Alpha:2', '*:3', 'Charlie:4']);
    // The score is not on the board (cut by the size): the replay lists it instead.
    const cut: LeaderboardSource = { scores: [], order: 'pp', local: [twin] };
    expect(names(cut)).toEqual(['Alpha again:1', '*:2']);
  });
});

describe('the rows of a board with local replays', () => {
  it('apply to a local row as to any row: ticked off, typed and reordered by the value', () => {
    const source = (rows: BoardRows): LeaderboardSource => ({
      scores: SCORES,
      order: 'pp',
      local: [ZED, YAN],
      rows,
    });
    const off = source({ edits: { [ZED.id]: { shown: false } }, added: [] });
    expect(names(off)).toEqual(['Bravo:1', 'Alpha:2', '*:3', 'Charlie:4', 'Yan:5']);
    const typed = source({
      edits: { [YAN.id]: { pp: 500, name: 'Typed', mods: 'HDDT', score: 123 } },
      added: [],
    });
    expect(names(typed)[0]).toBe('Typed:1');
    const entry = boardRowEntries(typed, false).find((e) => e.id === YAN.id)!;
    expect(entry).toMatchObject({ origin: 'local', replaySource: 'imported', edited: true });
    expect(entry.row).toMatchObject({ username: 'Typed', pp: 500, total: 123, mods: ['HD', 'DT'] });
    // The row as its replay gives it, for the inspector's reset.
    expect(entry.source).toMatchObject({ username: 'Yan', pp: 20, total: 100_000 });
  });

  it('are listed by the inspector, with the ones left off, and every row has a stable id', () => {
    const source: LeaderboardSource = {
      scores: SCORES,
      order: 'pp',
      local: [ZED],
      rows: { edits: { [ZED.id]: { shown: false } }, added: [] },
    };
    const entries = boardRows(source, { client: 'lazer' });
    // Best first by pp: Bravo 130, Zed 110, Alpha 100, Charlie 60.
    expect(entries.map((e) => e.id)).toEqual(['s:800000', ZED.id, 's:900000', 's:700000']);
    const row = entries.find((e) => e.id === ZED.id)!;
    expect(row).toMatchObject({ shown: false, automatic: true, origin: 'local' });
    // The id is the replay's, not a place in the list: it is the same after the board changes.
    const again = boardRows({ ...source, local: [YAN, ZED] }, { client: 'lazer' });
    expect(again.find((e) => e.row.username === 'Zed')!.id).toBe(ZED.id);
  });

  it('keep a typed value for a replay that is gone, and use it when the replay returns', () => {
    const rows: BoardRows = { edits: { [idOf('Gone')]: { name: 'Back', pp: 999 } }, added: [] };
    const gone: LeaderboardSource = { scores: [], order: 'pp', local: [YAN], rows };
    expect(names(gone)).toEqual(['*:1', 'Yan:2']);
    expect(names({ ...gone, local: [YAN, local('Gone', 1, 1)] })[0]).toBe('Back:1');
  });
});

describe('the player a replay’s row shows the picture of', () => {
  const known = playersByName([
    { name: 'Mine', userId: 99 },
    { name: 'Bravo', userId: 2 },
    { name: 'BRAVO', userId: 77 },
  ]);
  const pictureOf = (name: string, players: ReadonlyMap<string, number> | null = known) => {
    const source: LeaderboardSource = {
      scores: [],
      order: 'pp',
      local: [local(name, 10, 100)],
      ...(players === null ? {} : { players }),
    };
    return boardRowEntries(source, false)[0]!.row.pictureOf;
  };

  it('compares names without regard to case or surrounding spaces', () => {
    expect(playerNameKey('  BrAvO ')).toBe('bravo');
    expect(pictureOf('mine')).toBe(99);
    expect(pictureOf('MINE')).toBe(99);
    expect(pictureOf('bRaVo')).toBe(2);
  });

  it('is the first of the players that share a name once the case is dropped', () => {
    expect(known.size).toBe(2);
    expect(pictureOf('Bravo')).toBe(2);
  });

  it('is none for a name no known player has, and where no player is known', () => {
    expect(pictureOf('Nobody')).toBeUndefined();
    expect(pictureOf('Mine', null)).toBeUndefined();
    expect(pictureOf('Mine', new Map())).toBeUndefined();
  });

  it('is only for a library replay: a website score has its own player, a row the clip added none', () => {
    const source: LeaderboardSource = {
      scores: [score('Mine', 100, 900_000)],
      order: 'pp',
      players: known,
      rows: {
        edits: {},
        added: [
          {
            id: 'x',
            name: 'Mine',
            score: 1,
            accuracy: 0.9,
            combo: 1,
            mods: '',
            pp: 5,
            grade: 'A',
            misses: 0,
          },
        ],
      },
    };
    const rows = boardRowEntries(source, false).map((entry) => entry.row);
    expect(rows.map((row) => row.pictureOf)).toEqual([undefined, undefined]);
  });

  it('stays on the row when the clip types another name for it', () => {
    const row = local('Mine', 10, 100);
    const source: LeaderboardSource = {
      scores: [],
      order: 'pp',
      local: [row],
      players: known,
      rows: { edits: { [row.id]: { name: 'Typed' } }, added: [] },
    };
    expect(boardRowEntries(source, false)[0]!.row).toMatchObject({
      username: 'Typed',
      pictureOf: 99,
    });
  });
});
