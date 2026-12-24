/** What the leaderboard styles draw of a play the website has no board for: its own row alone. */
import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS, CLASSIC_THEME, DEFAULT_BOARD_QUERY, widgetFrameAt } from '@ord/core';
import type {
  BoardQuery,
  HitWindows,
  Item,
  LocalRow,
  OsuBeatmap,
  OsuScore,
  PlayRecord,
  Value,
  WidgetSources,
} from '@ord/core';
import { leaderboardPlaces } from '../../core/src/widgets/leaderboard-places.ts';
import { find, following, windowRows } from '../../core/test/set-pack-draw.ts';
import { frameIn } from '../../core/test/set-pack-states.ts';
import type {
  FrameNode,
  GroupFrame,
  TextFrame,
} from '../../core/src/style-packs/run/frame-types.ts';
import { sampleScore } from '../../../test-support/scene-data.ts';
import { BoardPool } from '../src/playback/board-pool.ts';
import { readPackValues } from '../src/render/pack/pack-values.ts';
import type { HudState } from '../src/render/types.ts';

const WINDOWS: HitWindows = { hit300: 40, hit100: 80, hit50: 120, missAfter: 130 };
const RECORD = { scores: [] } as unknown as PlayRecord;
const WEBSITE: BoardQuery = { ...DEFAULT_BOARD_QUERY, leaderboard: true };
const STYLES = BUILTIN_PACKS.flatMap(({ manifest: { id, type } }) =>
  type === 'leaderboard' ? [id.replace('builtin:leaderboard.', '')] : [],
);
const WITH_BREAK = STYLES.filter((style) => !style.endsWith('-vertical'));

const mine = (shown: boolean): BoardQuery => ({
  ...WEBSITE,
  rows: {
    edits: { 'a:one': { shown } },
    added: [{ id: 'one', name: 'Typed', score: 1, accuracy: 0.9, combo: 1, mods: '', pp: 85 }],
  },
});

/** What a leaderboard that asks for `query` reads of a play whose pool has `scores` of the website. */
function playOf(query: BoardQuery, scores: OsuScore[] | null, local: LocalRow[] = []) {
  const pool = new BoardPool({ beatmapId: 1, status: 'ranked' } as OsuBeatmap, [], 'lazer');
  pool.setPlay({ client: 'lazer', hasPp: true });
  const filter = JSON.stringify(DEFAULT_BOARD_QUERY.mods);
  const limits = scores ?? [];
  pool.seed(scores === null ? [] : [{ filter, order: null, scores, incomplete: false, limits }], {
    rows: local,
  });
  const sources = {
    client: 'lazer',
    mods: [],
    clockRate: 1,
    bpm: [],
    difficulty: null,
    performance: { points: [{ time: 0, starRating: 1, pp: 5, fcPp: 120 }], finalPp: 5 },
    boards: pool.lookup,
    player: null,
    playerName: 'Player',
    avatars: [],
    markedFailTime: null,
    sliderBreakTimes: [],
  } as unknown as WidgetSources;
  const live = {
    score: 850_000,
    accuracy: 0.98,
    combo: 10,
    maxCombo: 10,
    misses: 0,
    health: 1,
    grade: 'A' as const,
  };
  const state = {
    ...live,
    client: 'lazer',
    judgements: { count300: 1, count100: 0, count50: 0, countMiss: 0 },
    widgetSources: sources,
    widgets: widgetFrameAt(sources, live, 500),
  } as unknown as HudState;
  const values = new Map<string, Value>();
  const names = ['leaderboard.rows', 'leaderboard.liveRank'];
  readPackValues(values, names, state, WINDOWS, 500, null, null, false, query);
  return {
    items: values.get('leaderboard.rows') as Item[],
    liveRank: values.get('leaderboard.liveRank'),
    values: Object.fromEntries(values),
    places: leaderboardPlaces(sources, RECORD, query),
  };
}

type Play = ReturnType<typeof playOf>;

function drawn(style: string, { values, places }: Play, listMode: string): FrameNode[] {
  const { manifest } = BUILTIN_PACKS.find(
    (entry) => entry.manifest.id === `builtin:leaderboard.${style}`,
  )!;
  const at = following(0, 0, {
    values,
    places: places.map(({ time, place, known }) => [time, place, known] as const),
    params: { listMode },
  });
  return frameIn(manifest, at, CLASSIC_THEME);
}

/** Whether `node` writes a rank: by itself, or at the start of a card's second line. */
const writesRank = (node: { id?: string | null; text?: string }): boolean =>
  node.id?.startsWith('rank') === true || /^(#\d+|—) · /.test(node.text ?? '');

/** What `nodes` show, without the texts of the ranks and the items the rows were made from. */
const withoutRanks = (nodes: readonly FrameNode[]): string =>
  JSON.stringify(
    nodes,
    function (this: { id?: string | null; text?: string }, key, value: unknown) {
      return key === 'item' || (key !== 'id' && writesRank(this)) ? undefined : value;
    },
  );

const ranks = (nodes: readonly FrameNode[]): string[] =>
  nodes.flatMap((node) =>
    node.type === 'group'
      ? ranks(node.children)
      : node.type === 'text' && writesRank(node)
        ? [node.text.split(' · ')[0]!]
        : [],
  );

describe.each(STYLES)('the %s leaderboard of a play the website has no board for', (style) => {
  const alone = playOf(WEBSITE, null);
  // The one row of a board that exists and is empty: its place is known, and it is one row high.
  const first = playOf(WEBSITE, []);

  it.each(['follow', 'top'])('is one row without a rank and without a break (list: %s)', (mode) => {
    expect(alone.items.map((item) => [item.name, item.rank])).toEqual([['Player', null]]);
    expect(alone.liveRank).toBeNull();
    expect(first.items.map((item) => [item.name, item.rank])).toEqual([['Player', 1]]);
    const nodes = drawn(style, alone, mode);
    expect(ranks(nodes)).toEqual([expect.stringMatching(/^#?—$/)]);
    expect(find<TextFrame>(nodes, 'break')?.opacity ?? 0).toBe(0);
    expect(withoutRanks(nodes)).toBe(withoutRanks(drawn(style, first, mode)));
  });

  it('ranks the play as soon as the clip has a row to compare it with', () => {
    expect(playOf(mine(true), null).items.map((item) => item.rank)).toEqual([1, 2]);
    const unticked = playOf(mine(false), null);
    expect(unticked.items.map((item) => item.rank)).toEqual([null]);
    expect(find<TextFrame>(drawn(style, unticked, 'follow'), 'break')?.opacity ?? 0).toBe(0);
  });
});

describe.each(WITH_BREAK)('the %s leaderboard of a play below its board', (style) => {
  it('keeps the break for a play below the rows of a board that came back full', () => {
    const below = playOf(WEBSITE, [sampleScore(900_000, { userId: 1, username: 'Above' })]);
    expect(below.items.map((item) => item.rank)).toEqual([1, null]);
    const nodes = drawn(style, below, 'follow');
    expect(find<TextFrame>(nodes, 'break')!.opacity).toBeGreaterThan(0);
    const heightOf = (play: Play) =>
      find<GroupFrame>(drawn(style, play, 'follow'), 'window')!.height!;
    expect(windowRows(nodes)).toHaveLength(2);
    expect(heightOf(below)).toBeGreaterThan(2 * heightOf(playOf(WEBSITE, null)));
  });
});
