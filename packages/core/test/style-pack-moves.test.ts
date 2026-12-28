import { describe, expect, it } from 'vitest';
import { validateStylePack } from '../src/style-packs/validate.ts';
import { PackPlayData } from '../src/style-packs/run/play-data.ts';
import type { ListHistory } from '../src/style-packs/run/play-data.ts';
import type { GroupFrame } from '../src/style-packs/run/frame-types.ts';
import type { Item } from '../src/style-packs/run/values.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { frameOf, only, packWith } from './style-pack-run-fixtures.ts';

/** A row: who it is, and whether it is the live one. */
const row = (name: string, live = false): Item => ({ rank: 0, name, live });

/** The history of a list: from `times[i]` the list is `states[i]`. */
const history = (...entries: [number, Item[]][]): ListHistory => ({
  times: entries.map(([time]) => time),
  states: entries.map(([, state]) => state),
});

const MOVING = {
  vars: { shown: "take(leaderboard.rows, var(--rows), 'live')" },
  params: [{ key: 'rows', kind: 'number', label: 'Rows', default: 5, min: 1, max: 10, step: 1 }],
};

/** A pack whose rows are texts at `slot` along x, gliding over `duration` with `easing`. */
function board(duration = '300ms', easing = 'linear', each = 'var(--shown)') {
  return packWith(
    {
      ...MOVING,
      root: [
        {
          type: 'repeat',
          each,
          max: 10,
          key: "item.live ? 'live' : item.name",
          move: { duration, easing },
          item: { type: 'text', text: '{item.name}', x: 'slot * 10' },
        },
      ],
    },
    'leaderboard',
  );
}

/** Where each row is (the `slot` in tens) at beatmap time `time` of a play at `rate`. */
function slots(
  manifest: ReturnType<typeof board>,
  list: Item[],
  past: ListHistory | null,
  time: number,
  rate = 1,
  glideTime?: number,
): Record<string, number> {
  const lists = new Map(past === null ? [] : [['leaderboard.rows', () => past] as const]);
  const play = new PackPlayData(rate, new Map(), new Map(), null, lists);
  const group = only(
    frameOf(manifest, {
      values: { 'leaderboard.rows': list },
      params: { rows: 5 },
      time,
      ...(glideTime === undefined ? {} : { glideTime }),
      play,
    }),
    'group',
  ) as GroupFrame;
  return Object.fromEntries(
    group.children.map((child) => [(child as { text: string }).text, child.x / 10]),
  );
}

const A = row('A');
const B = row('B');
const C = row('C');
const LIVE = row('Live', true);

describe('rows that move to a new place', () => {
  // The live row climbs from the bottom to the top at 1000 ms.
  const climb = history([Number.NEGATIVE_INFINITY, [A, B, LIVE]], [1000, [LIVE, A, B]]);
  const before = [A, B, LIVE];
  const after = [LIVE, A, B];

  it('stand at their places before the list changes', () => {
    expect(slots(board(), before, climb, 999)).toEqual({ A: 0, B: 1, Live: 2 });
    expect(slots(board(), before, climb, -5000)).toEqual({ A: 0, B: 1, Live: 2 });
  });

  it('go by the time the glides are at, past the end of the play', () => {
    // The play stays where the list changed; the glide goes on.
    expect(slots(board(), after, climb, 1000, 1, 2000)).toEqual({ Live: 0, A: 1, B: 2 });
  });

  it('start gliding when the list changed, from the place they had', () => {
    expect(slots(board(), after, climb, 1000)).toEqual({ Live: 2, A: 0, B: 1 });
    expect(slots(board(), after, climb, 1150)).toEqual({ Live: 1, A: 0.5, B: 1.5 });
    expect(slots(board(), after, climb, 1299)).toEqual({
      Live: expect.closeTo(0.00667, 4),
      A: expect.closeTo(0.99667, 4),
      B: expect.closeTo(1.99667, 4),
    });
  });

  it('stand at their new places when the glide is over', () => {
    expect(slots(board(), after, climb, 1300)).toEqual({ Live: 0, A: 1, B: 2 });
    expect(slots(board(), after, climb, 90_000)).toEqual({ Live: 0, A: 1, B: 2 });
  });

  it('glide for the length in real time: longer in beatmap time at a faster clock', () => {
    // At 1.5 times the speed 300 ms are 450 ms of the beatmap.
    expect(slots(board(), after, climb, 1225, 1.5).Live).toBe(1);
    expect(slots(board(), after, climb, 1449, 1.5).Live).toBeGreaterThan(0);
    expect(slots(board(), after, climb, 1450, 1.5).Live).toBe(0);
    // And half the length in beatmap time at half the speed.
    expect(slots(board(), after, climb, 1075, 0.5).Live).toBe(1);
  });

  it('follow the easing', () => {
    const eased = board('300ms', 'out-cubic');
    // Out-cubic is 1 - (1 - t)^3: at half the time seven eighths of the way.
    expect(slots(eased, after, climb, 1150).Live).toBeCloseTo(2 - 2 * (7 / 8), 9);
    expect(slots(eased, after, climb, 1150).A).toBeCloseTo(7 / 8, 9);
  });

  it('give the same places however the time was reached', () => {
    const frames = [1200, 1050, 1200, 5000, 1000, 1200].map((time) =>
      slots(board(), after, climb, time),
    );
    expect(frames[0]).toEqual(frames[2]);
    expect(frames[0]).toEqual(frames[5]);
  });

  it('read the duration from a parameter written as an expression', () => {
    const manifest = packWith(
      {
        ...MOVING,
        params: [
          ...MOVING.params,
          { key: 'ms', kind: 'number', label: 'Glide', default: 300, min: 100, max: 1000, step: 1 },
        ],
        root: [
          {
            type: 'repeat',
            each: 'var(--shown)',
            max: 10,
            key: "item.live ? 'live' : item.name",
            move: { duration: 'var(--ms)', easing: 'linear' },
            item: { type: 'text', text: '{item.name}', x: 'slot * 10' },
          },
        ],
      },
      'leaderboard',
    );
    const play = new PackPlayData(
      1,
      new Map(),
      new Map(),
      null,
      new Map([['leaderboard.rows', () => climb]]),
    );
    const group = only(
      frameOf(manifest, {
        values: { 'leaderboard.rows': after },
        params: { rows: 5, ms: 600 },
        time: 1300,
        play,
      }),
      'group',
    ) as GroupFrame;
    expect(group.children[0]!.x / 10).toBe(1);
  });
});

describe('rows that change place while gliding', () => {
  it('go on from where they are', () => {
    // A: 0 to 1 at 1000, then on to 2 at 1150 (half way, at place 0.5 + ...).
    const past = history(
      [Number.NEGATIVE_INFINITY, [A, B, C]],
      [1000, [B, A, C]],
      [1150, [B, C, A]],
    );
    const manifest = board();
    expect(slots(manifest, [B, A, C], past, 1100).A).toBeCloseTo(1 / 3, 9);
    // At 1150 A was a half of the way from 0 to 1 and now heads for 2.
    expect(slots(manifest, [B, C, A], past, 1150).A).toBeCloseTo(0.5, 9);
    expect(slots(manifest, [B, C, A], past, 1300).A).toBeCloseTo(0.5 + 1.5 * 0.5, 9);
    expect(slots(manifest, [B, C, A], past, 1450).A).toBe(2);
  });

  it('stay when the list changes without them changing place', () => {
    const past = history(
      [Number.NEGATIVE_INFINITY, [A, B, C]],
      [1000, [B, A, C]],
      [1100, [B, A, C]],
    );
    expect(slots(board(), [B, A, C], past, 1150).A).toBeCloseTo(0.5, 9);
  });
});

describe('rows that come into the list', () => {
  it('stand at their place at once, and push the rows after them', () => {
    const past = history([Number.NEGATIVE_INFINITY, [A, B]], [1000, [A, C, B]]);
    const slotsNow = slots(board(), [A, C, B], past, 1100);
    expect(slotsNow.C).toBe(1);
    expect(slotsNow.A).toBe(0);
    expect(slotsNow.B).toBeCloseTo(1 + 1 / 3, 9);
  });

  it('start again from their place when they were out of the list for a moment', () => {
    const past = history(
      [Number.NEGATIVE_INFINITY, [A, B]],
      [1000, [B, A]],
      [1050, [B]],
      [1100, [B, A]],
    );
    // A glided 0 to 1 at 1000, went out, and is back at 1: no glide from the old one.
    expect(slots(board(), [B, A], past, 1120).A).toBe(1);
  });

  it('are the rows drawn, not the rows of the list: a row out of the first n does not glide', () => {
    const past = history(
      [Number.NEGATIVE_INFINITY, [A, B, C, row('D')]],
      [1000, [A, B, row('D'), C]],
    );
    const manifest = packWith(
      {
        ...MOVING,
        root: [
          {
            type: 'repeat',
            each: 'take(leaderboard.rows, 2)',
            max: 10,
            key: "item.live ? 'live' : item.name",
            move: { duration: '300ms', easing: 'linear' },
            item: { type: 'text', text: '{item.name}', x: 'slot * 10' },
          },
        ],
      },
      'leaderboard',
    );
    expect(slots(manifest, [A, B, row('D'), C], past, 1100)).toEqual({ A: 0, B: 1 });
  });
});

describe('rows when the record does not fit the frame', () => {
  const climb = history([Number.NEGATIVE_INFINITY, [A, B, LIVE]], [1000, [LIVE, A, B]]);

  it('stand at their places without a record of the list', () => {
    expect(slots(board(), [LIVE, A, B], null, 1100)).toEqual({ Live: 0, A: 1, B: 2 });
  });

  it('stand at their places when the record puts a row elsewhere than the frame does', () => {
    // The frame still has the old list a moment after the record says it changed.
    expect(slots(board(), [A, B, LIVE], climb, 1001)).toEqual({ A: 0, B: 1, Live: 2 });
  });

  it('give a key that comes twice a glide for the first row only', () => {
    const twin = row('B');
    const past = history([Number.NEGATIVE_INFINITY, [A, B, twin]], [1000, [B, twin, A]]);
    const found = slots(board(), [B, twin, A], past, 1150);
    // Both are called B: the first glides from 1 to 0, the second stands at its place.
    expect(found.A).toBeCloseTo(1, 9);
  });
});

/** The problems of a pack with a repeat made from `parts`; none when it is sound. */
function problems(parts: Record<string, unknown>, vars: Record<string, string> = {}): string[] {
  // A part given as undefined is left out.
  const repeat = Object.fromEntries(
    Object.entries({
      type: 'repeat',
      each: 'var(--shown)',
      max: 5,
      key: 'item.name',
      move: { duration: '300ms', easing: 'out-cubic' },
      item: { type: 'text', text: '{item.name}', x: 'slot' },
      ...parts,
    }).filter(([, value]) => value !== undefined),
  );
  const json = {
    ...minimalPack(),
    id: 'test:leaderboard.moves',
    type: 'leaderboard',
    ...MOVING,
    vars: { ...MOVING.vars, ...vars },
    root: [repeat],
  };
  const result = validateStylePack(json, ['style.json']);
  return result.ok ? [] : result.errors.map((error) => `${error.path}: ${error.message}`);
}

describe('checking a repeat that moves its items', () => {
  it('accepts the rows of the leaderboard moving', () => {
    expect(problems({})).toEqual([]);
    expect(problems({ each: 'leaderboard.rows' })).toEqual([]);
    expect(problems({ key: "item.live ? 'live' : item.name" })).toEqual([]);
    expect(problems({ key: 'item.rank' })).toEqual([]);
    expect(problems({ move: { duration: 'var(--rows) * 100', easing: 'linear' } })).toEqual([]);
    expect(problems({ move: { duration: 400 } })).toEqual([]);
  });

  it('needs the key and the move together, and a list', () => {
    expect(problems({ key: undefined }).join('\n')).toContain('needs key and move together');
    expect(problems({ move: undefined }).join('\n')).toContain('needs key and move together');
    expect(problems({ each: undefined, count: 3 }).join('\n')).toContain('only of a list');
  });

  it('moves only lists that have a record of their changes', () => {
    const found = problems({ each: 'play.modList' }).join('\n');
    expect(found).toContain('has no record of how it changes');
  });

  it('lets the places depend on the list and the parameters alone', () => {
    expect(problems({ each: "take(leaderboard.rows, 3, 'live')" })).toEqual([]);
    const other = problems({ each: 'take(leaderboard.rows, score)' }).join('\n');
    expect(other).toContain('can only depend on leaderboard.rows and the parameters');
    expect(problems({ each: 'take(leaderboard.rows, box.width)' }).join('\n')).toContain(
      'box.width',
    );
    expect(problems({ each: 'take(leaderboard.rows, theme.shadow)' }).join('\n')).toContain(
      'theme.shadow',
    );
    expect(problems({}, { shown: "take(leaderboard.rows, combo, 'live')" }).join('\n')).toContain(
      '"--shown", whose expression reads "combo"',
    );
    // A variable that reads other values is no problem for a repeat that does not use it.
    expect(problems({ each: 'leaderboard.rows' }, { other: 'combo + score' })).toEqual([]);
    expect(
      problems({ each: 'take(leaderboard.rows, transition(score, 200, linear))' }).join('\n'),
    ).toContain('not available');
  });

  it('lets the key read who an item is, not how it does', () => {
    expect(problems({ key: 'item.pp' }).join('\n')).toContain('item.pp');
    expect(problems({ key: 'combo' }).join('\n')).toContain('combo');
    expect(problems({ key: 'item.live' }).join('\n')).toContain('text or a number');
    expect(problems({ key: 3 }).join('\n')).toContain('must be an expression');
  });

  it('checks the move', () => {
    expect(problems({ move: { easing: 'linear' } }).join('\n')).toContain('duration: is required');
    expect(problems({ move: { duration: 300, delay: 1 } }).join('\n')).toContain(
      'not a move property',
    );
    expect(problems({ move: { duration: 'score' } }).join('\n')).toContain('only parameters');
    expect(problems({ move: { duration: 300, easing: 'wobble' } }).join('\n')).toContain('easing');
    expect(problems({ move: 3 }).join('\n')).toContain('must be { duration, easing }');
  });

  it('reads slot only in the item of a repeat that moves its items', () => {
    const still = { key: undefined, move: undefined };
    const item = (slot: string) => ({ item: { type: 'text', text: `{${slot}}`, x: 0 } });
    expect(problems({ ...still, ...item('index') })).toEqual([]);
    expect(problems({ ...still, ...item('slot') }).join('\n')).toContain('"slot" outside');
    expect(problems({ ...item('slot') })).toEqual([]);
    const outside = { ...minimalPack(), root: [{ type: 'text', text: '{slot}' }] };
    const result = validateStylePack(outside, ['style.json']);
    expect(!result.ok && result.errors[0]!.message).toContain('"slot" outside');
  });
});
