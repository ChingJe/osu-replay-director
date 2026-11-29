/**
 * The window a leaderboard that follows the play draws (`followFrame`): where the rows stand for
 * each anchor and each place of the play's row (the edges of the list included), what the rows
 * show as their places, the break below the last known score, and that a frame depends on the
 * time alone.
 */
import { describe, expect, it } from 'vitest';
import { PlaceTimeline } from '../src/style-packs/run/follow-places.ts';
import { followFrame, followOptions } from '../src/style-packs/run/follow.ts';
import type { FollowFrame, FollowOptions } from '../src/style-packs/run/follow.ts';
import { PackPlayData } from '../src/style-packs/run/play-data.ts';
import type { CompiledFollow } from '../src/style-packs/run/program.ts';
import type { Item } from '../src/style-packs/run/values.ts';
import type { LeaderboardPlace } from '../src/widgets/leaderboard-places.ts';

const START = Number.NEGATIVE_INFINITY;

/**
 * The rows of a leaderboard of `count` website scores with the play's row after `place` of them,
 * as `leaderboard.rows` has them: ranks as the actual place gives them (the play's null where
 * unknown).
 */
function board(count: number, place: number, known = true): Item[] {
  const rows: Item[] = [];
  for (let i = 0; i < count; i++) {
    // The ranks the website gave, a place down below the play where its place is known.
    rows.push({ name: `W${i + 1}`, live: false, rank: i >= place && known ? i + 2 : i + 1 });
  }
  rows.splice(place, 0, { name: 'You', live: true, rank: known ? place + 1 : null });
  return rows;
}

const OPTIONS: FollowOptions = { rows: 8, anchor: 'bottom', duration: 300, places: 4, stretch: 3 };

/** A play whose row stands at `place` the whole time (`known` or not); no smoothing is seen. */
function still(place: number, known = true, clockRate = 1): PackPlayData {
  return playOf([[START, place, known]], clockRate);
}

function playOf(entries: [number, number, boolean?][], clockRate = 1): PackPlayData {
  const timeline = new PlaceTimeline(
    entries.map(([time, place, known = true]): LeaderboardPlace => ({ time, place, known })),
  );
  return new PackPlayData(
    clockRate,
    new Map(),
    new Map(),
    null,
    new Map(),
    new Map(),
    () => timeline,
  );
}

/** The frame with the play's row after `place` of `count` scores, from the play at rest there. */
function frameAt(
  count: number,
  place: number,
  options: Partial<FollowOptions> = {},
  known = true,
): FollowFrame {
  const frame = followFrame(
    { ...OPTIONS, ...options },
    board(count, place, known),
    still(place, known),
    0,
  );
  if (frame === null) throw new Error('no frame');
  return frame;
}

/** The rows from the top of the window down: their names with their slots, rounded for reading. */
function layout(frame: FollowFrame): [string, number][] {
  return frame.rows
    .map((row): [string, number] => [
      row.name as string,
      Math.round((row.slot as number) * 1000) / 1000,
    ])
    .sort((a, b) => a[1] - b[1]);
}

/** The names of the rows from the top of the window down. */
const namesOf = (frame: FollowFrame): string[] => layout(frame).map(([name]) => name);

const slotOf = (frame: FollowFrame, name: string): number =>
  frame.rows.find((row) => row.name === name)?.slot as number;

describe('the window while the play climbs', () => {
  it('keeps the play at the bottom row and slides the list up under it', () => {
    // 20 scores, the play is 10th from the top: the rows above it have gone off the top.
    const frame = frameAt(20, 10);
    expect(frame.height).toBe(8);
    expect(frame.liveSlot).toBe(7);
    expect(namesOf(frame)).toEqual(['W4', 'W5', 'W6', 'W7', 'W8', 'W9', 'W10', 'You']);
    expect(slotOf(frame, 'W4')).toBe(0);
    expect(slotOf(frame, 'W10')).toBe(6);
    // The list has rows above the window.
    expect(frame.scrolled).toBe(1);
  });

  it('draws the rows below the play only once the play is nearer the top than the window is high', () => {
    // At place 5 the play is on row 5 of 8 and three rows of the list fit below it.
    const frame = frameAt(20, 5, { rows: 8, anchor: 'middle' });
    expect(frame.liveSlot).toBe(3);
    expect(namesOf(frame)).toEqual(['W3', 'W4', 'W5', 'You', 'W6', 'W7', 'W8', 'W9']);
  });

  it('walks the play up the window once it is in the first rows', () => {
    const at = (place: number): number => frameAt(20, place).liveSlot;
    expect(at(10)).toBe(7);
    expect(at(7)).toBe(7);
    expect(at(6)).toBe(6);
    expect(at(2)).toBe(2);
    expect(at(0)).toBe(0);
    // The list stays at its first score while it does.
    expect(frameAt(20, 3).scrolled).toBe(0);
    expect(slotOf(frameAt(20, 3), 'W1')).toBe(0);
  });

  it('tells how much of a row is above the window while the list scrolls', () => {
    // The play passes from after 7 scores to after 8; the list scrolls from 0 to a whole row as
    // it does (the play stands on the bottom row from the 8th score on).
    const play = playOf([
      [START, 7],
      [1000, 8],
    ]);
    const at = (time: number): FollowFrame => followFrame(OPTIONS, board(20, 8), play, time)!;
    expect(at(999).scrolled).toBe(0);
    // Half way through the change the play is at 7.5 and the list is half a row up.
    expect(at(1150).scrolled).toBeCloseTo(0.5, 5);
    expect(at(1100).scrolled).toBeCloseTo(0.25, 5);
    expect(at(1300).scrolled).toBe(1);
  });

  it('puts the rows below the play on the rows after it, a place down in rank', () => {
    const frame = frameAt(20, 2);
    expect(layout(frame).slice(0, 4)).toEqual([
      ['W1', 0],
      ['W2', 1],
      ['You', 2],
      ['W3', 3],
    ]);
    const ranks = Object.fromEntries(frame.rows.map((row) => [row.name, row.rank]));
    expect(ranks).toMatchObject({ W1: 1, W2: 2, You: 3, W3: 4 });
    const texts = Object.fromEntries(frame.rows.map((row) => [row.name, row['rank.text']]));
    expect(texts).toMatchObject({ W1: '1', You: '3', W3: '4' });
  });

  it('shows no more rows than the window and two', () => {
    for (let place = 0; place <= 20; place++) {
      expect(frameAt(20, place).rows.length).toBeLessThanOrEqual(8 + 2);
    }
  });
});

describe('the anchors', () => {
  it.each([
    ['bottom', 7],
    ['second', 6],
    ['middle', 3],
  ] as const)('holds the play at the %s row', (anchor, slot) => {
    expect(frameAt(30, 15, { anchor }).liveSlot).toBe(slot);
  });

  it('puts the middle of a window of an odd and an even number of rows at the upper middle', () => {
    expect(frameAt(30, 15, { rows: 7, anchor: 'middle' }).liveSlot).toBe(3);
    expect(frameAt(30, 15, { rows: 6, anchor: 'middle' }).liveSlot).toBe(2);
  });

  it('holds the second row of a one-row window at its row', () => {
    expect(frameAt(30, 15, { rows: 1, anchor: 'second' }).liveSlot).toBe(0);
  });

  it('lets the play fall below its row when the list has no more rows to put under it', () => {
    // The last place: nothing below it to put in the rows under it.
    for (const [anchor, slot] of [
      ['bottom', 7],
      ['second', 7],
      ['middle', 7],
    ] as const) {
      expect(frameAt(30, 30, { anchor }).liveSlot, anchor).toBe(slot);
    }
    // Two places from the last one: the middle row cannot be had without empty space below.
    expect(frameAt(30, 28, { anchor: 'middle' }).liveSlot).toBe(5);
  });
});

describe('the edges of the list', () => {
  it('has the play first: at the top, every score below it', () => {
    const frame = frameAt(20, 0);
    expect(layout(frame).slice(0, 3)).toEqual([
      ['You', 0],
      ['W1', 1],
      ['W2', 2],
    ]);
    expect(frame.rows.find((row) => row.live === true)!.rank).toBe(1);
    expect(frame.rows.find((row) => row.name === 'W1')!.rank).toBe(2);
  });

  it('has the play last: every score above it, at the bottom row', () => {
    const frame = frameAt(20, 20);
    expect(frame.liveSlot).toBe(7);
    expect(frame.rows.at(-1)!.rank).toBe(21);
    expect(frame.rows.at(-2)!.name).toBe('W20');
    expect(frame.height).toBe(8);
  });

  it('has fewer scores than rows: the window is as high as the list', () => {
    const frame = frameAt(3, 3);
    expect(frame.height).toBe(4);
    expect(frame.liveSlot).toBe(3);
    expect(layout(frame).map(([, slot]) => slot)).toEqual([0, 1, 2, 3]);
    // The play walks up from the bottom as it passes them, with no empty rows below it.
    expect(frameAt(3, 1).liveSlot).toBe(1);
    expect(frameAt(3, 1).height).toBe(4);
    expect(frameAt(3, 1).scrolled).toBe(0);
  });

  it('has no scores at all: the play alone, in first place', () => {
    const frame = frameAt(0, 0);
    expect(frame.height).toBe(1);
    expect(layout(frame)).toEqual([['You', 0]]);
    expect(frame.rows[0]!.rank).toBe(1);
    expect(frame.gapSlot).toBeNull();
  });

  it('has a list exactly as long as the window', () => {
    const frame = frameAt(7, 7);
    expect(frame.height).toBe(8);
    expect(frame.liveSlot).toBe(7);
    expect(frameAt(7, 0).liveSlot).toBe(0);
    expect(frameAt(7, 0).scrolled).toBe(0);
  });

  it('has the largest list the website gives: 100 scores and the play', () => {
    const frame = frameAt(100, 100);
    expect(frame.rows.at(-1)!.rank).toBe(101);
    expect(frame.rows).toHaveLength(8);
    expect(namesOf(frameAt(100, 0)).at(-1)).toBe('W7');
  });
});

describe('a place that is not known', () => {
  it('has the play below every score the website gave, a break above it and no rank', () => {
    // 100 scores of a leaderboard that came back full; the play is below all of them.
    const frame = frameAt(100, 100, {}, false);
    const live = frame.rows.find((row) => row.live === true)!;
    expect(live.rank).toBeNull();
    expect(live['rank.text']).toBe('—');
    expect(frame.liveSlot).toBe(7);
    // The break is the row above the play's row; the last score is above the break.
    expect(frame.gapSlot).toBe(6);
    expect(frame.gapOpacity).toBe(1);
    expect(slotOf(frame, 'W100')).toBe(5);
    // The scores keep the ranks the website gave.
    expect(frame.rows.find((row) => row.name === 'W100')!.rank).toBe(100);
  });

  it('is where the break is when scores below the play are known (a list sorted by pp)', () => {
    // The play's pp is below its place in the list: 5 scores above it, 15 below and listed.
    const frame = frameAt(20, 5, {}, false);
    expect(frame.liveSlot).toBe(6);
    expect(frame.gapSlot).toBe(5);
    expect(slotOf(frame, 'W5')).toBe(4);
    // The rows below it are still listed, and are not given a rank a place down.
    expect(slotOf(frame, 'W6')).toBe(7);
    expect(frame.rows.find((row) => row.name === 'W6')!.rank).toBe(6);
  });

  it('fades the break in with how unknown the place is, nothing until the place is 0.3 unknown', () => {
    const play = playOf([
      [START, 5, true],
      [1000, 5, false],
    ]);
    const at = (time: number): FollowFrame => followFrame(OPTIONS, board(20, 5), play, time)!;
    // The unknown part is 0.25 at 100 ms and 0.5 at 150 ms (in-out sine over 300 ms): the break is
    // in the list but not yet seen at the first, and a fraction of its weight at the second.
    const early = at(1100);
    expect(early.gapSlot).not.toBeNull();
    expect(early.gapOpacity).toBe(0);
    // 0.5 * smoothstep(0.3, 1, 0.5)
    expect(at(1150).gapOpacity).toBeCloseTo(0.5 * 0.198251, 5);
    // 0.75 * smoothstep(0.3, 1, 0.75)
    expect(at(1200).gapOpacity).toBeCloseTo(0.75 * 0.708454, 5);
  });

  it('has no break while the place is known', () => {
    const frame = frameAt(100, 50);
    expect(frame.gapSlot).toBeNull();
    expect(frame.gapOpacity).toBe(0);
  });

  it('takes a row for the break: the window is a row higher than the list while it shows', () => {
    // 5 scores and the play's unknown place: the break and the play's row after them.
    const frame = frameAt(5, 5, {}, false);
    expect(frame.height).toBe(7);
    expect(frame.liveSlot).toBe(6);
    expect(frame.gapSlot).toBe(5);
  });

  it('shows the break as it comes in: faint at first, full once the place is unknown', () => {
    // The place becomes unknown at 1000 ms; the break grows over the scroll time.
    const play = playOf([
      [START, 5, true],
      [1000, 5, false],
    ]);
    const at = (time: number): FollowFrame => followFrame(OPTIONS, board(20, 5), play, time)!;
    expect(at(999).gapSlot).toBeNull();
    expect(at(1000).gapOpacity).toBe(0);
    expect(at(1075).gapSlot).not.toBeNull();
    const middle = at(1150);
    expect(middle.gapOpacity).toBeGreaterThan(0);
    expect(middle.gapOpacity).toBeLessThan(1);
    // The rank is shown until half way, then gone.
    expect(at(1100).rows.at(-1)!['rank.text']).toBe('6');
    expect(at(1200).rows.at(-1)!['rank.text']).toBe('—');
    expect(at(1300).gapOpacity).toBe(1);
  });
});

describe('the rows as the play passes them', () => {
  // The play climbs from after 5 scores to after 3 at 1000 ms, passing two of them.
  const play = playOf([
    [START, 5],
    [1000, 3],
  ]);
  const at = (time: number): FollowFrame => followFrame(OPTIONS, board(20, 3), play, time)!;

  it('passes the rows one after another, each moving when the play reaches it', () => {
    // The play is at place 5 - 2 * e(x): 4.71 at 75 ms, 4 at 150 ms and 3.29 at 225 ms.
    const before = at(999);
    expect(slotOf(before, 'W5')).toBe(4);
    expect(slotOf(before, 'W4')).toBe(3);
    // At 75 ms the play is past the fifth score and not yet at the fourth.
    expect(slotOf(at(1075), 'W5')).toBeGreaterThan(4);
    expect(slotOf(at(1075), 'W5')).toBeLessThan(5);
    expect(slotOf(at(1075), 'W4')).toBe(3);
    // At 150 ms the fifth is under the play, and the fourth is next.
    expect(slotOf(at(1150), 'W5')).toBe(5);
    expect(slotOf(at(1150), 'W4')).toBe(3);
    expect(slotOf(at(1225), 'W4')).toBeGreaterThan(3);
    expect(slotOf(at(1225), 'W4')).toBeLessThan(4);
    // A score the play does not reach does not move.
    for (const time of [999, 1075, 1150, 1225, 1400]) expect(slotOf(at(time), 'W3')).toBe(2);
    expect(slotOf(at(1400), 'W5')).toBe(5);
    expect(slotOf(at(1400), 'W4')).toBe(4);
  });

  it('draws the row that crosses the play under it, fading as it passes', () => {
    const during = at(1075);
    const live = during.rows.find((row) => row.live === true)!;
    expect(live.fade).toBe(1);
    const crossing = during.rows.find((row) => row.name === 'W5')!;
    // Less than half a row from the play's row it is hardly seen.
    expect(Math.abs((crossing.slot as number) - during.liveSlot)).toBeLessThan(0.5);
    expect(crossing.fade as number).toBeLessThan(0.1);
    for (const row of during.rows) {
      if (row.live === true) continue;
      const near = Math.abs((row.slot as number) - during.liveSlot);
      if (near < 0.4) expect(row.fade).toBe(0);
      if (near >= 1 && (row.slot as number) < 7) expect(row.fade).toBeGreaterThan(0.99);
    }
  });

  it('gives the play the place it has been smoothed to, rounded', () => {
    expect(at(999).rows.at(-1)!.rank).toBe(6);
    // 4.71 places down the list at 75 ms: the 5th rank is the nearest, and a rank is not given
    // before the play is half way past the score.
    expect(at(1075).rows.at(-1)!.rank).toBe(6);
    expect(at(1150).rows.at(-1)!.rank).toBe(5);
    expect(at(1400).rows.at(-1)!.rank).toBe(4);
  });

  it('fades the rows out under the bottom of the window and leaves those above it as they are', () => {
    // The play is part way past the 11th score: the list is scrolled by a part of a row.
    const half = followFrame(
      OPTIONS,
      board(20, 10),
      playOf([
        [START, 11],
        [1000, 10],
      ]),
      1180,
    )!;
    const bottom = half.rows.filter((row) => row.live !== true && (row.slot as number) > 7);
    expect(bottom.length).toBeGreaterThan(0);
    for (const row of bottom) expect(row.fade as number).toBeLessThan(1);
    // A row half out at the top is not faded here: the style does that from `slot`.
    const top = half.rows.filter((row) => (row.slot as number) < 0);
    expect(top.length).toBeGreaterThan(0);
    for (const row of top) expect(row.fade).toBe(1);
  });
});

describe('a frame depends on the time and the list alone', () => {
  const entries: [number, number, boolean][] = [
    [START, 20, false],
    [1000, 12, true],
    [1200, 8, true],
    [1250, 8, true],
    [1900, 15, true],
    [2300, 3, true],
    [2400, 1, true],
    [3000, 20, false],
  ];
  const frameFor = (time: number, rate = 1, options: Partial<FollowOptions> = {}): string => {
    const items = board(20, 0);
    return JSON.stringify(
      followFrame({ ...OPTIONS, ...options }, items, playOf(entries, rate), time),
    );
  };

  it('gives the same frame at a time however the playback came to it', () => {
    const times = Array.from({ length: 300 }, (_, k) => k * 13.37);
    const forward = times.map((time) => frameFor(time));
    // Backwards, and jumping about: a seek.
    for (const index of [...times.keys()].reverse())
      expect(frameFor(times[index]!)).toBe(forward[index]);
    for (let k = 0; k < 300; k++) {
      const index = (k * 97) % 300;
      expect(frameFor(times[index]!)).toBe(forward[index]);
    }
  });

  it('gives the same frame at a time whatever the frame rate that reaches it', () => {
    const at = (rate: number): string[] => {
      const found: string[] = [];
      for (let k = 0; ; k++) {
        const time = (k * 1000) / rate;
        if (time > 3500) break;
        // Only the frames that land on whole milliseconds of the 30 fps grid, to compare.
        if (Number.isInteger(time * 1000)) found.push(`${time}:${frameFor(time)}`);
      }
      return found;
    };
    const slow = at(30);
    const fast = new Map(at(120).map((entry) => [entry.slice(0, entry.indexOf(':')), entry]));
    for (const entry of slow) {
      expect(fast.get(entry.slice(0, entry.indexOf(':')))).toBe(entry);
    }
  });

  it('starts in the middle of a swap exactly as the play up to it does', () => {
    // A fresh timeline asked first at 1150 ms, in the middle of the climb.
    const direct = frameFor(1150);
    for (let time = 0; time < 1150; time += 10) frameFor(time);
    expect(frameFor(1150)).toBe(direct);
    expect(JSON.parse(direct).liveSlot).toBeGreaterThan(0);
  });

  it('takes the length of a swap in real time: longer in beatmap time at a faster clock', () => {
    // Eight places take 600 ms; at 1.5 times the speed that is 900 ms of the beatmap. The play
    // climbs from after 9 scores to after 1, and stands at the row of its place when it is there.
    const standing = (rate: number, time: number): number =>
      followFrame(
        OPTIONS,
        board(20, 1),
        playOf(
          [
            [START, 9],
            [1000, 1],
          ],
          rate,
        ),
        time,
      )!.liveSlot;
    expect(standing(1, 1599)).toBeGreaterThan(1);
    expect(standing(1, 1600)).toBe(1);
    expect(standing(1.5, 1899)).toBeGreaterThan(1);
    expect(standing(1.5, 1900)).toBe(1);
  });

  it('is a step with a scroll time of 0', () => {
    const play = playOf([
      [START, 20],
      [1000, 12],
    ]);
    const frame = (time: number): FollowFrame =>
      followFrame({ ...OPTIONS, duration: 0 }, board(20, 12), play, time)!;
    expect(frame(999).liveSlot).toBe(7);
    expect(frame(1000).liveSlot).toBe(7);
    expect(frame(1000).rows.at(-1)!.rank).toBe(13);
    expect(frame(999.9).rows.at(-1)!.rank).toBe(21);
  });
});

describe('a list that is replaced', () => {
  it('follows the places of the play it is given, whichever list that is', () => {
    let current = playOf([[START, 3]]);
    const frame = (): FollowFrame => followFrame(OPTIONS, board(10, 3), current, 5000)!;
    expect(frame().rows.at(-1)!.rank).toBe(4);
    // Another leaderboard is loaded: the same play has another place on it.
    current = playOf([[START, 8]]);
    expect(followFrame(OPTIONS, board(10, 8), current, 5000)!.rows.at(-1)!.rank).toBe(9);
  });

  it('has no window while there is no list, or no row of the play in it', () => {
    expect(followFrame(OPTIONS, [], still(0), 0)).toBeNull();
    expect(
      followFrame(
        OPTIONS,
        board(5, 0).filter((row) => row.live !== true),
        still(0),
        0,
      ),
    ).toBeNull();
  });
});

describe('a still picture with no play to look at', () => {
  it('takes the place the list has now, with no smoothing', () => {
    const frame = followFrame(OPTIONS, board(20, 10), null, 0)!;
    expect(frame.liveSlot).toBe(7);
    expect(frame.rows.at(-1)!.rank).toBe(11);
    expect(frame.gapSlot).toBeNull();
  });

  it('takes the break from the rank of the play being unknown', () => {
    const frame = followFrame(OPTIONS, board(20, 20, false), null, 0)!;
    expect(frame.rows.at(-1)!.rank).toBeNull();
    expect(frame.gapSlot).toBe(6);
    expect(frame.gapOpacity).toBe(1);
  });

  it('does the same when the play has no record of the places yet', () => {
    const noPlaces = new PackPlayData(1, new Map(), new Map(), null);
    const frame = followFrame(OPTIONS, board(20, 4), noPlaces, 500)!;
    expect(frame.liveSlot).toBe(4);
  });
});

describe('the options of a window', () => {
  const compiled = (values: Record<string, unknown>): CompiledFollow => {
    const of = (key: string) => (key in values ? () => values[key] as never : null);
    return {
      rows: () => values.rows as never,
      anchor: () => values.anchor as never,
      duration: () => values.duration as never,
      places: of('places'),
      stretch: of('stretch'),
    };
  };
  const SCOPE = {} as never;

  it('holds each to what a window can be', () => {
    expect(
      followOptions(
        compiled({ rows: 8.9, anchor: 'second', duration: 300, places: 6, stretch: 2 }),
        SCOPE,
      ),
    ).toEqual({ rows: 8, anchor: 'second', duration: 300, places: 6, stretch: 2 });
    expect(
      followOptions(compiled({ rows: 500, anchor: 'middle', duration: 99_999 }), SCOPE),
    ).toEqual({ rows: 50, anchor: 'middle', duration: 5000, places: 4, stretch: 3 });
    expect(
      followOptions(
        compiled({ rows: 0, anchor: 'top', duration: -5, places: 0.2, stretch: 99 }),
        SCOPE,
      ),
    ).toEqual({ rows: 1, anchor: 'bottom', duration: 0, places: 1, stretch: 10 });
  });

  it('has none when one is not a usable value', () => {
    for (const broken of [
      { rows: null, anchor: 'bottom', duration: 300 },
      { rows: 8, anchor: null, duration: 300 },
      { rows: 8, anchor: 'bottom', duration: null },
      { rows: 8, anchor: 'bottom', duration: Number.NaN },
      { rows: 8, anchor: 'bottom', duration: 300, places: null },
      { rows: 8, anchor: 'bottom', duration: 300, stretch: 'x' },
    ]) {
      expect(followOptions(compiled(broken), SCOPE), JSON.stringify(broken)).toBeNull();
    }
  });
});
