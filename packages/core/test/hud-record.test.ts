/**
 * The records the HUD reads (`recordPlay`, `recordKeys`) and the values
 * looked up in them: the hits of the hit error bar, the unstable rate in
 * stable's and lazer's units, the judgement counts, and the key overlay's
 * presses, labels and counting. A value looked up at any time must equal
 * what an engine brought up to that time shows.
 */
import { describe, expect, it } from 'vitest';
import { assistedFrames } from '../src/assist/assist.ts';
import { createGame } from '../src/game/game.ts';
import type { Game } from '../src/game/game.ts';
import type { GameEvent, GameFrame } from '../src/game/types.ts';
import {
  countsAt,
  hitErrorAverageAt,
  keyStateAt,
  recentHits,
  unstableRate,
} from '../src/hud/hud-values.ts';
import { autoKeyFrames, keyOverlayFrames, recordKeys } from '../src/hud/key-record.ts';
import type { KeyFrame, KeyRecord } from '../src/hud/key-record.ts';
import { recordPlay } from '../src/hud/play-record.ts';
import { recordValues } from '../src/hud/value-record.ts';
import type { PlayRecord } from '../src/hud/play-record.ts';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { framesFromInputs } from '../src/game/frames.ts';
import { ReplayButton } from '../src/replay/types.ts';
import { createRules } from '../src/rules/create.ts';
import type { InputSource, RulesClient } from '../src/types.ts';
import { makeMap } from './game-helpers.ts';
import type { MapOptions } from './game-helpers.ts';
import { applied, dt } from './mods.ts';

/** Circles at (100, 100) at 1000, 2000 and 3000. OD 8: 300 within 31 ms, 100 within 75, 50 within 119. */
const THREE = {
  hitObjects: ['100,100,1000,1,0', '100,100,2000,1,0', '100,100,3000,1,0'],
};

function frame(time: number, keys: readonly InputSource[] = [], x = 100, y = 100): GameFrame {
  return { time, position: { x, y }, keys };
}

/** Taps `left` at each time: down there, up 10 ms later. */
function taps(...times: number[]): GameFrame[] {
  return times.flatMap((time) => [frame(time, ['left']), frame(time + 10)]);
}

function game(
  map: MapOptions,
  client: RulesClient = 'stable',
  mods = applied(),
  frames: readonly GameFrame[] = [],
): Game {
  const rules = createRules({ client, mods });
  const first = frames[0]?.position;
  return createGame(makeMap(map, rules.mods), { rules, ...(first ? { cursor: first } : {}) });
}

function record(
  map: MapOptions,
  frames: GameFrame[],
  client: RulesClient = 'stable',
  mods = applied(),
) {
  return recordPlay(game(map, client, mods, frames), frames);
}

/** Ten times the population standard deviation, worked out plainly. */
function plainUnstableRate(offsets: readonly number[]): number {
  const mean = offsets.reduce((sum, value) => sum + value, 0) / offsets.length;
  const variance = offsets.reduce((sum, value) => sum + (value - mean) ** 2, 0) / offsets.length;
  return 10 * Math.sqrt(variance);
}

describe('recordPlay: the health track', () => {
  it('samples the health when it changes, equal to what the engine had at each frame', () => {
    const frames = [...taps(1000), frame(2500), ...taps(3000)];
    const { record: play } = record(THREE, frames);
    expect(play.initialHealth).toBe(1);
    expect(play.health.length).toBeGreaterThan(0);
    // Time order, and a sample only where the value differs from the one before.
    let before = play.initialHealth;
    let time = Number.NEGATIVE_INFINITY;
    for (const entry of play.health) {
      expect(entry.time).toBeGreaterThanOrEqual(time);
      expect(entry.value).not.toBe(before);
      before = entry.value;
      time = entry.time;
    }
    // The track ends where the engine ended.
    const engine = game(THREE, 'stable', applied(), frames);
    recordPlay(engine, frames);
    expect(play.health.at(-1)!.value).toBe(engine.health);
  });
});

describe('recordPlay: hits and unstable rate', () => {
  it('records each hit circle with its timing error and result', () => {
    const { record: play } = record(THREE, taps(990, 2050, 3100));
    expect(play.hits).toEqual([
      { time: 990, offset: -10, result: 300 },
      { time: 2050, offset: 50, result: 100 },
      { time: 3100, offset: 100, result: 50 },
    ]);
    expect(play.client).toBe('stable');
    expect(play.endTime).toBe(3100);
  });

  it('works out a small example by hand: errors -10, 10 and 0 give 10 * sqrt(200 / 3)', () => {
    const { record: play } = record(THREE, taps(990, 2010, 3000));
    expect(unstableRate(play, 989)).toBeNull();
    expect(unstableRate(play, 990)).toBe(0);
    // Errors -10 and 10: mean 0, variance 100.
    expect(unstableRate(play, 2010)).toBeCloseTo(100, 10);
    expect(unstableRate(play, 2999)).toBeCloseTo(100, 10);
    expect(unstableRate(play, 3000)).toBeCloseTo(10 * Math.sqrt(200 / 3), 10);
    expect(unstableRate(play, 1e9)).toBeCloseTo(81.6497, 4);
  });

  it('leaves out misses: a circle never clicked counts as a miss but not as a hit', () => {
    const { record: play } = record(THREE, [...taps(1000), frame(2500), ...taps(3020)]);
    expect(play.hits.map((hit) => hit.offset)).toEqual([0, 20]);
    expect(countsAt(play, 1e9)).toEqual({ count300: 2, count100: 0, count50: 0, countMiss: 1 });
  });

  it('measures beatmap time for stable and real time for lazer, both at DT', () => {
    const frames = taps(985, 2015);
    const stable = record(THREE, frames, 'stable', [dt(1.5)]).record;
    const lazer = record(THREE, frames, 'lazer', [dt(1.5)]).record;
    expect(stable.hits.map((hit) => hit.offset)).toEqual([-15, 15]);
    expect(lazer.hits.map((hit) => hit.offset)).toEqual([-15, 15]);
    expect(stable.clockRate).toBe(1.5);
    expect(lazer.clockRate).toBe(1.5);
    expect(unstableRate(stable, 2015)).toBeCloseTo(150, 10);
    expect(unstableRate(lazer, 2015)).toBeCloseTo(100, 10);
  });

  it('takes slider heads (by their timing) but no ticks, tails or spinners', () => {
    const map = {
      hitObjects: [
        // Head at 1000, a tick at 1500, the tail near 1714.
        '100,100,1000,2,0,L|300:100,1,200',
        '256,192,2500,8,0,3500',
        '100,100,4000,1,0',
      ],
    };
    const frames = [
      frame(1040, ['left']),
      frame(1700, ['left'], 300, 100),
      frame(1800),
      frame(3000, [], 256, 192),
      // The spinner ends at 3500; the circle after it is locked until a frame has judged that.
      frame(3600, [], 256, 192),
      ...taps(3990),
    ];
    const { record: play, events } = record(map, frames);
    // Stable's head is a tick hit: the error of 40 ms makes it a 100.
    expect(play.hits).toEqual([
      { time: 1040, offset: 40, result: 100 },
      { time: 3990, offset: -10, result: 300 },
    ]);
    const lazer = record(map, frames, 'lazer').record;
    expect(lazer.hits[0]).toEqual({ time: 1040, offset: 40, result: 100 });
    // Every judgement of a scoring point that is not a head has no error.
    const points = events.filter((event) => event.type === 'sliderPoint' && event.kind !== 'head');
    expect(points.length).toBeGreaterThan(0);
    expect(points.every((event) => !('hitOffset' in event))).toBe(true);
  });

  it("takes a head's timing result from the click, by the rules' own windows", () => {
    // OD 5: lazer before 2025-07-10 has an untruncated 300 window of exactly
    // 50 ms, which a 50 ms error is within. With Classic its heads are only
    // hit or missed, so the result must come from the click.
    const map = { od: 5, hitObjects: ['100,100,1000,2,0,L|300:100,1,200', '100,100,3000,1,0'] };
    const rules = createRules({
      client: 'lazer',
      mods: applied('CL'),
      playedAt: Date.UTC(2025, 0, 1),
    });
    const frames = [frame(1050, ['left']), frame(1100), frame(2000), ...taps(3050)];
    const beatmap = makeMap(map, rules.mods);
    const { record: play, events } = recordPlay(createGame(beatmap, { rules }), frames);
    const head = events.find((event) => event.type === 'sliderPoint' && event.kind === 'head');
    expect(head).toMatchObject({ result: 'largeTickHit', hitOffset: 50, hitResult: 300 });
    expect(play.hits).toEqual([
      { time: 1050, offset: 50, result: 300 },
      { time: 3050, offset: 50, result: 300 },
    ]);
  });

  it('lists the recent hits, the latest first, within the window and the limit', () => {
    const map = {
      hitObjects: Array.from({ length: 6 }, (_, index) => `100,100,${1000 + index * 1000},1,0`),
    };
    const { record: play } = record(map, taps(1000, 2001, 3002, 4003, 5004, 6005));
    expect(recentHits(play, 999, 8000, 20)).toEqual([]);
    expect(recentHits(play, 4003, 8000, 20).map((hit) => hit.offset)).toEqual([3, 2, 1, 0]);
    expect(recentHits(play, 6005, 8000, 2).map((hit) => hit.offset)).toEqual([5, 4]);
    // 2.5 s back from 6500: the hits after 4000.
    expect(recentHits(play, 6500, 2500, 20).map((hit) => hit.offset)).toEqual([5, 4, 3]);
    // A hit exactly `windowMs` old is out: the window is open at its far end.
    expect(recentHits(play, 6502, 2500, 20).map((hit) => hit.offset)).toEqual([5, 4, 3]);
    expect(recentHits(play, 6503, 2500, 20).map((hit) => hit.offset)).toEqual([5, 4]);
  });
});

describe('the hit error meter arrow', () => {
  const map = {
    hitObjects: Array.from({ length: 6 }, (_, index) => `100,100,${1000 + index * 1000},1,0`),
  };
  const { record: play } = record(map, taps(1000, 2001, 3002, 4003, 5004, 6005));

  it('keeps a moving average of the errors: each hit weighs a fifth', () => {
    // The errors are 0, 1, 2, 3, 4 and 5.
    expect(play.averages).toHaveLength(6);
    [0, 0.2, 0.56, 1.048, 1.6384, 2.31072].forEach((average, index) => {
      expect(play.averages[index]).toBeCloseTo(average, 9);
    });
  });

  it('moves from where it is to the new average over the move time, easing out', () => {
    expect(hitErrorAverageAt(play, 999, 800)).toBe(0);
    // The sixth hit just came: the arrow is still at the fifth's average.
    expect(hitErrorAverageAt(play, 6005, 800)).toBeCloseTo(1.6384, 9);
    // Half way: the ease-out curve is at three quarters.
    expect(hitErrorAverageAt(play, 6405, 800)).toBeCloseTo(1.6384 + 0.75 * (2.31072 - 1.6384), 9);
    expect(hitErrorAverageAt(play, 6805, 800)).toBeCloseTo(2.31072, 9);
    expect(hitErrorAverageAt(play, 9000, 800)).toBeCloseTo(2.31072, 9);
  });

  it('starts a move from the middle of the one before when hits come close together', () => {
    const close = record(
      { hitObjects: ['100,100,1000,1,0', '100,100,1300,1,0'] },
      taps(1010, 1303),
    ).record;
    expect(close.averages[0]).toBeCloseTo(2, 9);
    expect(close.averages[1]).toBeCloseTo(2.2, 9);
    const out = (progress: number): number => progress * (2 - progress);
    // The first move has run for 293 ms when the second starts, 400 ms before the time asked.
    const from = 2 * out(293 / 800);
    expect(hitErrorAverageAt(close, 1703, 800)).toBeCloseTo(from + (2.2 - from) * out(0.5), 9);
  });
});

describe('recordPlay: seeking', () => {
  // Circles, a slider whose ticks are missed, an unspun spinner, and a
  // skipped circle: hits, misses and changes of every kind.
  const map = {
    hitObjects: [
      '100,100,1000,1,0',
      '200,100,1400,1,0',
      '100,100,2000,2,0,L|300:100,1,200',
      '256,192,3000,8,0,4000',
      '300,300,4500,1,0',
      '100,300,5000,1,0',
      '200,300,5400,1,0',
    ],
  };
  const frames: GameFrame[] = [
    frame(980, ['left']),
    frame(990),
    frame(1430, ['right'], 200, 100),
    frame(1440, [], 200, 100),
    frame(2060, ['left']),
    frame(2100),
    frame(3500, [], 256, 192),
    frame(4700, [], 300, 300),
    frame(4920, ['left'], 100, 300),
    frame(4930, [], 100, 300),
    frame(5390, ['right'], 200, 300),
    frame(5400, [], 200, 300),
  ];

  /** An engine brought up to `time`, as a playback moved there does it. */
  function engineAt(time: number): { game: Game; events: GameEvent[] } {
    const fresh = game(map, 'stable', applied('NF'), frames);
    const events: GameEvent[] = [];
    const due = frames.filter((entry) => entry.time <= time);
    for (const entry of due) events.push(...fresh.applyFrame(entry));
    if (due.length === frames.length) events.push(...fresh.endInput());
    events.push(...fresh.advance(time));
    return { game: fresh, events };
  }

  it('gives at every time what an engine brought up to that time shows', () => {
    const { record: play } = recordPlay(game(map, 'stable', applied('NF'), frames), frames);
    // The two circles, the slider head (a 100 by its timing), and the last two circles.
    expect(play.hits.map((hit) => [hit.offset, hit.result])).toEqual([
      [-20, 300],
      [30, 300],
      [60, 100],
      [-80, 50],
      [-10, 300],
    ]);
    let checked = 0;
    for (let time = 0; time <= 6000; time += 7) {
      const { game: engine, events } = engineAt(time);
      expect(countsAt(play, time)).toEqual(engine.counts);
      const offsets = events.flatMap((event) =>
        (event.type === 'judgement' || event.type === 'sliderPoint') &&
        event.hitOffset !== undefined
          ? [event.hitOffset]
          : [],
      );
      const rate = unstableRate(play, time);
      if (offsets.length === 0) expect(rate).toBeNull();
      else expect(rate).toBeCloseTo(plainUnstableRate(offsets), 9);
      checked++;
    }
    expect(checked).toBeGreaterThan(800);
    // The slider, its ticks missed, is a 50; the spinner and the skipped circle are misses.
    expect(countsAt(play, 6000)).toEqual({ count300: 3, count100: 0, count50: 2, countMiss: 2 });
  });
});

describe('recordPlay: the score and the combo', () => {
  const map = {
    hitObjects: [
      '100,100,1000,1,0',
      '200,100,1400,1,0',
      '100,100,2000,2,0,L|300:100,1,200',
      '256,192,3000,8,0,4000',
      '300,300,4500,1,0',
      '100,300,5000,1,0',
    ],
  };
  const frames: GameFrame[] = [
    frame(980, ['left']),
    frame(990),
    frame(1430, ['right'], 200, 100),
    frame(1440, [], 200, 100),
    frame(2060, ['left']),
    frame(2100),
    frame(3500, [], 256, 192),
    frame(4700, [], 300, 300),
    frame(4920, ['left'], 100, 300),
    frame(4930, [], 100, 300),
  ];

  /** The value an entry list gives at `time`: its last entry at or before it, 0 before the first. */
  function valueAt(entries: PlayRecord['scores'], time: number): number {
    let value = 0;
    for (const entry of entries) if (entry.time <= time) value = entry.value;
    return value;
  }

  for (const client of ['stable', 'lazer'] as const) {
    it(`gives at every time the score and combo an engine brought up to it shows (${client})`, () => {
      const { record: play } = recordPlay(game(map, client, applied('NF'), frames), frames);
      expect(play.scores.length).toBeGreaterThan(3);
      expect(play.combos.length).toBeGreaterThan(3);
      for (let time = 0; time <= 6000; time += 13) {
        const fresh = game(map, client, applied('NF'), frames);
        const due = frames.filter((entry) => entry.time <= time);
        for (const entry of due) fresh.applyFrame(entry);
        if (due.length === frames.length) fresh.endInput();
        fresh.advance(time);
        expect(valueAt(play.scores, time)).toBeCloseTo(fresh.score, 6);
        expect(valueAt(play.combos, time)).toBe(fresh.combo);
      }
    });
  }
});

/** Every press as [key, down time, counted], in the order the keys went down. */
function pressList(record: KeyRecord): [number, number, boolean][] {
  return ([0, 1] as const)
    .flatMap((key) =>
      record.presses[key].map((press, index): [number, number, boolean] => [
        key,
        press.down,
        press.count > (record.presses[key][index - 1]?.count ?? 0),
      ]),
    )
    .sort((a, b) => a[1] - b[1]);
}

describe('recordKeys', () => {
  /** A key frame with the left (L), right (R) or no key of the keyboard (or the mouse) at `time`. */
  function keys(time: number, held: '' | 'L' | 'R' | 'LR', keyboard = true): KeyFrame {
    const left = held.includes('L');
    const right = held.includes('R');
    return {
      time,
      k1: keyboard && left,
      k2: keyboard && right,
      m1: !keyboard && left,
      m2: !keyboard && right,
    };
  }
  /** A frame that also has the mouse's left button held (a click in a play on the keyboard). */
  const withClick = (frame: KeyFrame): KeyFrame => ({ ...frame, m1: true });

  // The first object at 4000 with preempt 600: counting starts at 2000. A
  // break from 5000 to 8000 stops it from 5000 to 7675; one of 600 ms
  // (8500 to 9100) is too short to stop it: a press at 8600 counts.
  const BREAKS = {
    events: ['2,5000,8000', '2,8500,9100'],
    hitObjects: ['100,100,4000,1,0', '100,100,8200,1,0', '100,100,9500,1,0'],
  };
  const play: Pick<PlayRecord, 'client' | 'endTime'> = { client: 'lazer', endTime: 9500 };

  it('counts for lazer only from the start of the gameplay, outside breaks and up to the end', () => {
    const beatmap = makeMap(BREAKS);
    const times = [1999, 2000, 4990, 5000, 6000, 7675, 7676, 8600, 8800, 9500, 9501];
    const frames = times.flatMap((time) => [keys(time, 'L'), keys(time + 0.5, '')]);
    const presses = pressList(recordKeys(frames, beatmap, play));
    expect(presses.map(([, down, counted]) => [down, counted])).toEqual([
      [1999, false],
      [2000, true],
      [4990, true],
      [5000, false],
      [6000, false],
      [7675, false],
      [7676, true],
      [8600, true],
      [8800, true],
      [9500, true],
      [9501, false],
    ]);
  });

  it('names the keys with a counted press anywhere in the play, the mouse buttons after the keys', () => {
    const beatmap = makeMap(BREAKS);
    const used = (frames: KeyFrame[], client: 'stable' | 'lazer' = 'stable') =>
      recordKeys(frames, beatmap, { client, endTime: 9500 }).used.map(({ key, label }) => [
        key,
        label,
      ]);
    const [left, right] = [keys(4000, 'L'), keys(4100, 'R')];
    expect(used([left, right])).toEqual([
      [1, 'K1'],
      [2, 'K2'],
    ]);
    expect(used([left, withClick(right)])).toEqual([
      [1, 'K1'],
      [2, 'K2'],
      [3, 'M1'],
    ]);
    expect(used([left, keys(4100, 'L')])).toEqual([[1, 'K1']]);
    expect(used([keys(4000, 'L', false), keys(4100, 'R', false)])).toEqual([
      [1, 'M1'],
      [2, 'M2'],
    ]);
    // A click in a break is not counted.
    expect(used([left, withClick(keys(6000, ''))])).toEqual([[1, 'K1']]);
    // Without a counted press (stable's Relax records none) both keys are there.
    expect(used([])).toEqual([
      [1, 'M1'],
      [2, 'M2'],
    ]);
  });

  it('gives each of the four keys its own presses and releases', () => {
    const none = keys(0, '');
    const down = (time: number, button: 'k1' | 'k2' | 'm1' | 'm2'): KeyFrame => ({
      ...none,
      time,
      [button]: true,
    });
    const up = (time: number): KeyFrame => ({ ...none, time });
    const frames = [
      down(4000, 'k1'),
      up(4050),
      down(4100, 'k2'),
      up(4170),
      down(4200, 'm1'),
      up(4290),
      down(4300, 'm2'),
      up(4410),
    ];
    const { used } = recordKeys(frames, makeMap(BREAKS), { client: 'stable', endTime: 9500 });
    expect(used.map(({ label, presses }) => [label, presses.map((p) => [p.down, p.up])])).toEqual([
      ['K1', [[4000, 4050]]],
      ['K2', [[4100, 4170]]],
      ['M1', [[4200, 4290]]],
      ['M2', [[4300, 4410]]],
    ]);
  });

  it('takes the preempt as the lead when it is longer than 2 seconds', () => {
    const map = makeMap({ hitObjects: ['100,100,3000,1,0'] });
    // No AR of osu!standard gives such a preempt; lazer's Difficulty Adjust can.
    const beatmap = { ...map, difficulty: { ...map.difficulty, preempt: 2500 } };
    const frames = [keys(499, 'L'), keys(500, ''), keys(500, 'R')];
    const record = recordKeys(frames, beatmap, { client: 'lazer', endTime: null });
    expect(pressList(record).map(([, , counted]) => counted)).toEqual([false, true]);
  });

  it('lights a key whenever it is held, counted or not, and looks up any time', () => {
    const beatmap = makeMap(BREAKS);
    const frames = [
      keys(1500, 'L'),
      keys(1600, 'LR'),
      keys(1700, ''),
      keys(3000, 'L'),
      keys(3100, ''),
      keys(6000, 'R'),
      keys(6100, ''),
      keys(9000, 'R'),
    ];
    const record = recordKeys(frames, beatmap, play);
    expect(keyStateAt(record, 0)).toMatchObject({ down: [false, false], counts: [0, 0] });
    // A key pressed while nothing counts shows its count (0), not its name.
    expect(keyStateAt(record, 0).pressed).toEqual([false, false]);
    expect(keyStateAt(record, 1600).pressed).toEqual([true, true]);
    expect(keyStateAt(record, 1600)).toMatchObject({ down: [true, true], counts: [0, 0] });
    expect(keyStateAt(record, 1700)).toMatchObject({ down: [false, false], counts: [0, 0] });
    expect(keyStateAt(record, 3050)).toMatchObject({ down: [true, false], counts: [1, 0] });
    expect(keyStateAt(record, 6050)).toMatchObject({ down: [false, true], counts: [1, 0] });
    expect(keyStateAt(record, 6100)).toMatchObject({ down: [false, false], counts: [1, 0] });
    expect(keyStateAt(record, 1e9)).toMatchObject({ down: [false, true], counts: [1, 1] });

    // Played through in order, a key counter that counts a press while
    // counting is on shows the same at every time.
    const counted = (time: number) =>
      time >= 2000 && time <= 9500 && !(time >= 5000 && time <= 7675);
    for (let time = 0; time <= 10_000; time += 13) {
      const shown: [number, number] = [0, 0];
      const held: [boolean, boolean] = [false, false];
      for (const entry of frames) {
        if (entry.time > time) break;
        const now = [entry.k1, entry.k2] as const;
        for (const key of [0, 1] as const) {
          if (now[key] && !held[key] && counted(entry.time)) shown[key]++;
          held[key] = now[key];
        }
      }
      expect(keyStateAt(record, time)).toMatchObject({ down: held, counts: shown });
    }
  });

  it('counts for stable from the first object appearing, outside breaks, to the end', () => {
    const beatmap = makeMap(BREAKS);
    const stable = { client: 'stable', endTime: 9500 } as const;
    // The preempt is 600: the first object appears at 3400.
    const times = [2000, 3399, 3400, 5000, 7676, 8000, 8001, 9501, 20_000];
    const frames = times.flatMap((time) => [keys(time, 'L'), keys(time + 0.5, '')]);
    expect(
      pressList(recordKeys(frames, beatmap, stable)).map(([, down, counted]) => [down, counted]),
    ).toEqual([
      [2000, false],
      [3399, false],
      [3400, true],
      [5000, false],
      [7676, false],
      [8000, false],
      [8001, true],
      [9501, true],
      [20_000, true],
    ]);
  });

  it('keeps the mouse clicks of a play on the keyboard apart, uncounted ones too', () => {
    const beatmap = makeMap(BREAKS);
    const stable = { client: 'stable', endTime: 9500 } as const;
    const frames = [
      { ...keys(1000, ''), m1: true },
      keys(1100, ''),
      withClick(keys(3500, 'L')),
      keys(3600, ''),
      { ...keys(6000, ''), m1: true },
      keys(6100, ''),
    ];
    const record = recordKeys(frames, beatmap, stable);
    expect(record.labels).toEqual(['K1', 'K2']);
    // The K1 press (with the click at once) is the main key's; the clicks are M1's.
    expect(record.presses[0].map((press) => press.down)).toEqual([3500]);
    expect(record.other[0].map((press) => [press.down, press.count])).toEqual([
      [1000, 0],
      [3500, 1],
      [6000, 1],
    ]);
    expect(keyStateAt(record, 1050).other).toEqual({
      down: [true, false],
      counts: [0, 0],
      pressed: [true, false],
    });
    expect(keyStateAt(record, 500).other.pressed).toEqual([false, false]);
  });

  it('labels K1 and K2 when a stable replay uses the keyboard, M1 and M2 when not', () => {
    const beatmap = makeMap(THREE);
    const stable = { client: 'stable', endTime: null } as const;
    const lazer = { client: 'lazer', endTime: null } as const;
    const mouse = [keys(1000, 'L', false)];
    const keyboard = [keys(1000, 'L', false), keys(1100, 'R', true)];
    expect(recordKeys(mouse, beatmap, stable).labels).toEqual(['M1', 'M2']);
    expect(recordKeys(keyboard, beatmap, stable).labels).toEqual(['K1', 'K2']);
    // Lazer writes only the mouse bits: its replays cannot tell.
    expect(recordKeys(mouse, beatmap, lazer).labels).toEqual(['K1', 'K2']);
  });

  it('reads the keys of replay frames, K1 with M1 as the keyboard key, M1 alone as a click', () => {
    const frames = keyOverlayFrames(
      {
        client: 'stable',
        mods: [],
        frames: [
          { time: 10, x: 0, y: 0, buttons: ReplayButton.M1 | ReplayButton.K1 },
          { time: 20, x: 0, y: 0, buttons: ReplayButton.M2 },
          { time: 30, x: 0, y: 0, buttons: ReplayButton.Smoke },
        ],
      },
      [],
      { timeOffset: 24, showAssistClicks: true },
    );
    expect(frames).toEqual([
      { time: 34, k1: true, k2: false, m1: false, m2: false },
      { time: 44, k1: false, k2: false, m1: false, m2: true },
      { time: 54, k1: false, k2: false, m1: false, m2: false },
    ]);
  });

  it("presses Auto's keys with the keyboard", () => {
    const beatmap = makeMap(THREE);
    const frames = framesFromInputs(generateAutoInputs(beatmap));
    const record = recordKeys(autoKeyFrames(frames), beatmap, { client: 'stable', endTime: 3000 });
    expect(record.labels).toEqual(['K1', 'K2']);
    expect(pressList(record).map(([key, down]) => [key, down])).toEqual([
      [0, 1000],
      [1, 2000],
      [0, 3000],
    ]);
  });

  describe('which keys a replay shows', () => {
    /** A replay whose recorded keys hold the left key from 1000 to 1050. */
    const recorded = [
      { time: 1000, x: 100, y: 100, buttons: ReplayButton.M1 },
      { time: 1050, x: 100, y: 100, buttons: 0 },
    ];
    /** Frames it is played with that add a click of the right key. */
    const played = [frame(1000, ['left']), frame(1050), frame(2000, ['right']), frame(2050)];
    const shows = (client: 'stable' | 'lazer', mods: string[], showAssistClicks: boolean) =>
      keyOverlayFrames({ client, mods: applied(...mods), frames: recorded }, played, {
        timeOffset: 0,
        showAssistClicks,
      }).map((entry) => [entry.time, entry.k1 || entry.m1, entry.k2 || entry.m2]);
    const asRecorded = [
      [1000, true, false],
      [1050, false, false],
    ];
    const asPlayed = [
      [1000, true, false],
      [1050, false, false],
      [2000, false, true],
      [2050, false, false],
    ];

    it('shows the recorded keys by default, also for stable Relax', () => {
      expect(shows('stable', [], false)).toEqual(asRecorded);
      expect(shows('stable', ['RX'], false)).toEqual(asRecorded);
    });

    it('shows the played frames only for stable Relax with the option on', () => {
      expect(shows('stable', ['RX'], true)).toEqual(asPlayed);
      expect(shows('stable', ['HD'], true)).toEqual(asRecorded);
      // Lazer records the keys its Relax pressed.
      expect(shows('lazer', ['RX'], true)).toEqual(asRecorded);
    });

    it("leaves out a stable Relax replay's added clicks unless asked to show them", () => {
      const rules = createRules({ client: 'stable', mods: applied('RX') });
      const beatmap = makeMap(THREE, rules.mods);
      // A Relax replay holds no keys; the cursor rests on the circles.
      const raw = Array.from({ length: 400 }, (_, index) => ({
        time: 800 + index * 10,
        x: 100,
        y: 100,
        buttons: 0,
      }));
      const engineFrames = raw.map((entry) => frame(entry.time, [], entry.x, entry.y));
      const assisted = assistedFrames(engineFrames, beatmap, rules, 'stable');
      const { record: playedRecord } = recordPlay(
        createGame(beatmap, { rules, cursor: { x: 100, y: 100 } }),
        assisted,
      );
      expect(playedRecord.hits).toHaveLength(3);
      const replay = { client: 'stable', mods: rules.mods, frames: raw } as const;
      const options = { timeOffset: 0, showAssistClicks: false };

      const keysOf = (showAssistClicks: boolean) =>
        recordKeys(
          keyOverlayFrames(replay, assisted, { ...options, showAssistClicks }),
          beatmap,
          playedRecord,
        );
      const hidden = keysOf(false);
      expect(pressList(hidden)).toEqual([]);
      expect(hidden.labels).toEqual(['M1', 'M2']);
      const shown = keysOf(true);
      expect(pressList(shown)).toHaveLength(3);
      const counts = keyStateAt(shown, 1e9).counts;
      expect(counts[0] + counts[1]).toBe(3);
    });
  });
});

describe('recordValues: events out of time order', () => {
  const sliderPoint = (time: number, scoreGained: number, combo: number): GameEvent =>
    ({
      type: 'sliderPoint',
      time,
      objectIndex: 0,
      eventIndex: 0,
      kind: 'tick',
      hit: true,
      result: 'largeTickHit',
      position: { x: 0, y: 0 },
      scoreGained,
      combo,
    }) as GameEvent;

  it('keeps the running totals in report order and never dates a value earlier than the last', () => {
    const { scores, combos } = recordValues([
      sliderPoint(100, 30, 1),
      sliderPoint(300, 30, 2),
      // Reported after the one at 300 but dated before it.
      sliderPoint(250, 30, 3),
      sliderPoint(400, 30, 4),
    ]);
    expect(scores).toEqual([
      { time: 100, value: 30 },
      { time: 300, value: 60 },
      { time: 300, value: 90 },
      { time: 400, value: 120 },
    ]);
    expect(combos.map((entry) => entry.value)).toEqual([1, 2, 3, 4]);
    for (const entries of [scores, combos]) {
      for (let i = 1; i < entries.length; i++) {
        expect(entries[i]!.time).toBeGreaterThanOrEqual(entries[i - 1]!.time);
      }
    }
  });

  it('leaves out events that do not change the score, and spinner rotations do not touch the combo', () => {
    const spin = {
      type: 'spinnerSpin',
      time: 50,
      objectIndex: 0,
      spins: 1,
      requiredSpins: 2,
      cleared: false,
      bonus: false,
      scoreGained: 100,
    } as GameEvent;
    const { scores, combos } = recordValues([spin, sliderPoint(60, 0, 0)]);
    expect(scores).toEqual([{ time: 50, value: 100 }]);
    expect(combos).toEqual([]);
  });
});
