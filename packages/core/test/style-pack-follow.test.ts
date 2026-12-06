/**
 * A leaderboard pack that follows the play (`follow`): what the validator accepts and refuses,
 * what it makes the pack read and need, and what a frame draws from it: the window's height, the
 * rows at their places and fades, the break, and nothing without a leaderboard.
 */
import { describe, expect, it } from 'vitest';
import { PlaceTimeline } from '../src/style-packs/run/follow-places.ts';
import type { GroupFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { PackPlayData } from '../src/style-packs/run/play-data.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import type { LeaderboardPlace } from '../src/widgets/leaderboard-places.ts';
import { followPack } from './style-pack-fixtures.ts';
import { frameOf, only } from './style-pack-run-fixtures.ts';

type Json = Record<string, unknown>;

function problems(pack: Json): string[] {
  const result = validateStylePack(pack, ['style.json']);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

function changed(edit: (pack: Json) => void): Json {
  const pack = followPack();
  edit(pack);
  return pack;
}

describe('the validation of follow', () => {
  it('takes a pack that follows, and makes it need the website’s scores and the pp', () => {
    const result = validateStylePack(followPack(), ['style.json']);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pack.needs).toEqual(expect.arrayContaining(['online', 'performance']));
    expect(result.pack.values).toEqual(
      expect.arrayContaining(['leaderboard.rows', 'follow.rows', 'follow.height']),
    );
  });

  it('takes the options written out and an anchor written out', () => {
    expect(
      problems(changed((p) => (p.follow = { rows: 8, anchor: 'middle', duration: 300 }))),
    ).toEqual([]);
  });

  it('makes a pack that declares it need the scores and the pp even when it reads no follow value', () => {
    const result = validateStylePack(
      changed((p) => {
        p.root = [{ type: 'text', text: 'x', size: 12 }];
      }),
      ['style.json'],
    );
    expect(result.ok && result.pack.needs).toEqual(
      expect.arrayContaining(['online', 'performance']),
    );
    expect(result.ok && result.pack.values).toContain('leaderboard.rows');
  });

  it('refuses it in a pack of version 1, and says why', () => {
    expect(problems(changed((p) => (p.formatVersion = 1)))).toContain(
      'follow: needs formatVersion 2 or later (this pack says 1)',
    );
    // Its values need the version too.
    expect(problems(changed((p) => (p.formatVersion = 1))).join('\n')).toContain(
      'reads follow.rows, which needs formatVersion 2 or later (this pack says 1)',
    );
  });

  it('asks for the version of follow only when the pack says a version, not for a value that is none', () => {
    for (const version of [0, -1, 1.5, 'two', null, true]) {
      const lines = problems(changed((p) => (p.formatVersion = version)));
      expect(lines, `formatVersion ${String(version)}`).toEqual([
        'formatVersion: must be a whole number from 1',
      ]);
    }
  });

  it('refuses it in a pack that is not a leaderboard', () => {
    const pack = changed((p) => {
      p.type = 'score';
      p.id = 'test:score.follow';
      p.root = [{ type: 'text', text: '{thousands(score)}', size: 20 }];
    });
    expect(problems(pack)).toContain('follow: is only for the pack of a leaderboard');
  });

  it('refuses a follow value in a pack that does not declare it', () => {
    const pack = changed((p) => delete p.follow);
    expect(problems(pack).join('\n')).toContain(
      'reads "follow.rows", but the pack does not declare follow',
    );
    // A version-1 pack that reads a name it has never had is refused the same way.
    expect(problems({ ...pack, formatVersion: 1 }).join('\n')).toContain('does not declare follow');
  });

  it('refuses a follow value in a pack for another element', () => {
    const pack = changed((p) => {
      p.type = 'combo';
      p.id = 'test:combo.follow';
      delete p.follow;
      p.root = [{ type: 'text', text: '{follow.height}', size: 20 }];
    });
    expect(problems(pack).join('\n')).toContain('belongs to the leaderboard element');
  });

  it.each([
    [{ rows: 8, anchor: 'bottom' }, 'follow.duration: is required'],
    [{ anchor: 'bottom', duration: 300 }, 'follow.rows: is required'],
    [{ rows: 8, duration: 300 }, 'follow.anchor: is required'],
    [
      { rows: 8, anchor: 'bottom', duration: 300, speed: 2 },
      'follow.speed: is not a property of follow',
    ],
    [
      { rows: 0, anchor: 'bottom', duration: 300 },
      'follow.rows: must be a whole number from 1 to 50',
    ],
    [
      { rows: 51, anchor: 'bottom', duration: 300 },
      'follow.rows: must be a whole number from 1 to 50',
    ],
    [
      { rows: 8.5, anchor: 'bottom', duration: 300 },
      'follow.rows: must be a whole number from 1 to 50',
    ],
    [{ rows: 8, anchor: 'bottom', duration: -1 }, 'follow.duration: must be from 0 to 5000 ms'],
    [{ rows: 8, anchor: 'bottom', duration: 5001 }, 'follow.duration: must be from 0 to 5000 ms'],
    [{ rows: 8, anchor: 'bottom', duration: 300, places: 0.5 }, 'follow.places: must be from 1'],
    [
      { rows: 8, anchor: 'bottom', duration: 300, stretch: 11 },
      'follow.stretch: must be from 1 to 10',
    ],
    [
      { rows: 8, anchor: 'top', duration: 300 },
      'follow.anchor: must be one of bottom, second, middle, or var(--key) of an enum parameter',
    ],
    [
      { rows: 8, anchor: 'var(--rows)', duration: 300 },
      'follow.anchor: "rows" is not an enum parameter of the pack',
    ],
    [
      { rows: 'hp * 10', anchor: 'bottom', duration: 300 },
      'follow.rows: reads "hp", but only parameters can be read here',
    ],
    [
      { rows: 8, anchor: 'bottom', duration: 'follow.height' },
      'follow.duration: reads "follow.height", but only parameters can be read here',
    ],
    ['rows', 'follow: must be { rows, anchor, duration }'],
  ])('refuses the options %j: %s', (follow, message) => {
    expect(problems(changed((p) => (p.follow = follow)))).toContain(message);
  });

  it('refuses an anchor parameter with a choice that is not an anchor', () => {
    const pack = changed((p) => {
      const params = p.params as { key: string; choices?: unknown }[];
      params[1]!.choices = [
        { value: 'bottom', label: 'Bottom' },
        { value: 'top', label: 'Top' },
      ];
    });
    expect(problems(pack).join('\n')).toContain('choices that are not keywords of anchor: top');
  });

  it('refuses a follow value in the options themselves and in the places a list moves', () => {
    const pack = changed((p) => {
      p.vars = { shown: 'follow.rows' };
      p.root = [
        {
          type: 'repeat',
          each: 'var(--shown)',
          max: 5,
          key: 'item.name',
          move: { duration: '300ms' },
          item: { type: 'text', text: '{item.name}' },
        },
      ];
    });
    expect(problems(pack).join('\n')).toContain('has no record of how it changes');
  });

  it('refuses a version-1 pack that reads the new fields of a row', () => {
    const pack = changed((p) => {
      delete p.follow;
      p.formatVersion = 1;
      p.root = [
        {
          type: 'repeat',
          each: 'leaderboard.rows',
          max: 5,
          item: { type: 'text', text: '{item.slot}' },
        },
      ];
    });
    expect(problems(pack).join('\n')).toContain('the repeated list does not have');
  });

  it('keeps `item.slot` and `item.fade` for the window: the website’s rows have neither', () => {
    const pack = changed((p) => {
      p.root = [
        {
          type: 'repeat',
          each: 'follow.rows',
          max: 5,
          item: { type: 'text', text: '{item.slot} {item.fade} {item.score.total} {item.name}' },
        },
      ];
    });
    expect(problems(pack)).toEqual([]);
  });
});

// ---- the frame of a pack that follows -------------------------------------------------------

const START = Number.NEGATIVE_INFINITY;

/** The rows of `count` website scores with the play's row after `place` of them. */
function board(count: number, place: number, known = true): Item[] {
  const rows: Item[] = [];
  for (let i = 0; i < count; i++) {
    rows.push({ name: `W${i + 1}`, live: false, rank: i >= place && known ? i + 2 : i + 1 });
  }
  rows.splice(place, 0, { name: 'You', live: true, rank: known ? place + 1 : null });
  return rows;
}

function playOf(entries: [number, number, boolean?][], rate = 1): PackPlayData {
  const line = new PlaceTimeline(
    entries.map(([time, place, known = true]): LeaderboardPlace => ({ time, place, known })),
  );
  return new PackPlayData(rate, new Map(), new Map(), null, new Map(), new Map(), () => line);
}

const MANIFEST = (() => {
  const result = validateStylePack(followPack(), ['style.json']);
  if (!result.ok) throw new Error('the follow pack is not sound');
  return result.pack.manifest;
})();

interface Drawn {
  height: number;
  rows: { text: string; y: number; opacity: number }[];
  /** The break; null while it is not drawn (the place is known). */
  gap: { y: number; opacity: number } | null;
}

/** What the pack draws: the window's height, its rows from the top down, and the break. */
function drawn(
  rows: Item[] | null,
  play: PackPlayData | null,
  time: number,
  params: Record<string, Value> = { rows: 8, anchor: 'bottom', scrollTime: 300 },
): Drawn | null {
  const frame = frameOf(MANIFEST, {
    values: rows === null ? {} : { 'leaderboard.rows': rows },
    params,
    time,
    play,
  });
  if (frame.length === 0) return null;
  const group = only(frame, 'group') as GroupFrame;
  const gap = group.children.find((child) => child.id === 'gap') as TextFrame | undefined;
  const items = (group.children.find((child) => child.id === 'rows') as GroupFrame).children;
  return {
    height: group.height,
    gap: gap === undefined ? null : { y: gap.y, opacity: gap.opacity },
    rows: (items as TextFrame[])
      .map((text) => ({ text: text.text, y: text.y, opacity: text.opacity }))
      .sort((a, b) => a.y - b.y),
  };
}

describe('the frame of a pack that follows', () => {
  it('draws the window as high as its rows, the rows at their places and the play last', () => {
    // 20 scores; the play is 11th: the rows above it have gone off the top of the window.
    const found = drawn(board(20, 10), playOf([[START, 10]]), 0)!;
    expect(found.height).toBe(8 * 44);
    expect(found.rows.map((row) => row.text)).toEqual([
      '4 W4',
      '5 W5',
      '6 W6',
      '7 W7',
      '8 W8',
      '9 W9',
      '10 W10',
      '11 You',
    ]);
    expect(found.rows.map((row) => row.y)).toEqual([0, 44, 88, 132, 176, 220, 264, 308]);
    expect(found.rows.every((row) => row.opacity === 1)).toBe(true);
  });

  it('draws the break only while the place is unknown, between the last score and the play', () => {
    const known = drawn(board(100, 50), playOf([[START, 50]]), 0)!;
    expect(known.gap).toBeNull();
    const unknown = drawn(board(100, 100, false), playOf([[START, 100, false]]), 0)!;
    expect(unknown.gap).toEqual({ y: 6 * 44 + 22, opacity: 1 });
    expect(unknown.rows.at(-1)).toMatchObject({ text: '— You', y: 7 * 44 });
    expect(unknown.rows.at(-2)).toMatchObject({ text: '100 W100', y: 5 * 44 });
  });

  it('is as high as the list when it has fewer scores than rows', () => {
    const found = drawn(board(3, 3), playOf([[START, 3]]), 0)!;
    expect(found.height).toBe(4 * 44);
    expect(found.rows.map((row) => row.text)).toEqual(['1 W1', '2 W2', '3 W3', '4 You']);
  });

  it('follows the options of the element: the rows, the anchor and the scroll time', () => {
    const play = playOf([
      [START, 12],
      [1000, 11],
    ]);
    const at = (params: Record<string, Value>, time: number): Drawn =>
      drawn(board(20, 11), play, time, params)!;
    const middle = at({ rows: 6, anchor: 'middle', scrollTime: 300 }, 5000);
    expect(middle.height).toBe(6 * 44);
    expect(middle.rows.find((row) => row.text === '12 You')!.y).toBe(2 * 44);
    const second = at({ rows: 6, anchor: 'second', scrollTime: 300 }, 5000);
    expect(second.rows.find((row) => row.text === '12 You')!.y).toBe(4 * 44);
    // A longer scroll time is not over where a shorter one is: 400 ms in.
    const short = at({ rows: 8, anchor: 'bottom', scrollTime: 300 }, 1400);
    const long = at({ rows: 8, anchor: 'bottom', scrollTime: 800 }, 1400);
    expect(short.rows.at(-1)!.text).toBe('12 You');
    expect(long.rows.some((row) => row.y % 44 !== 0)).toBe(true);
    // No scroll time: the row is where the list puts it the moment the place changes.
    expect(
      at({ rows: 8, anchor: 'bottom', scrollTime: 0 }, 1000).rows.every((row) => row.y % 44 === 0),
    ).toBe(true);
  });

  it('draws the rows in the middle of a swap at the places and fades the time gives', () => {
    const play = playOf([
      [START, 5],
      [1000, 3],
    ]);
    const mid = drawn(board(20, 3), play, 1075)!;
    // The row the play is passing is between its two places and nearly gone under the play's.
    const passing = mid.rows.find((row) => row.text.endsWith('W5'))!;
    expect(passing.y).toBeGreaterThan(4 * 44);
    expect(passing.y).toBeLessThan(5 * 44);
    expect(passing.opacity).toBeLessThan(0.1);
    // The play's own row is at its place and not faded.
    expect(mid.rows.find((row) => row.text.endsWith('You'))!.opacity).toBe(1);
  });

  it('gives the same frame at a time however the playback came to it', () => {
    const entries: [number, number, boolean?][] = [
      [START, 20, false],
      [800, 12],
      [1100, 9],
      [1400, 14],
      [2500, 2],
    ];
    const rows = board(20, 0);
    const frames = (times: number[]): string[] =>
      times.map((time) => JSON.stringify(drawn(rows, playOf(entries), time)));
    const times = Array.from({ length: 120 }, (_, k) => k * 31);
    const forward = frames(times);
    expect(frames([...times].reverse()).reverse()).toEqual(forward);
    expect(new Set(forward).size).toBeGreaterThan(10);
  });

  it('draws nothing without a leaderboard', () => {
    expect(drawn(null, playOf([[START, 0]]), 0)).toBeNull();
    expect(drawn([], playOf([[START, 0]]), 0)).toBeNull();
  });

  it('draws the list as it is now when there is no play to look at', () => {
    const found = drawn(board(20, 10), null, 0)!;
    expect(found.rows.at(-1)!.text).toBe('11 You');
    expect(found.rows.at(-1)!.y).toBe(7 * 44);
  });
});
