import { describe, expect, it } from 'vitest';
import { createRules } from '../src/rules/create.ts';
import { computeDrain, drainSegments } from '../src/rules/stable/health.ts';
import { spinnerDuration, spinnerRequirement } from '../src/rules/stable/spinner.ts';
import {
  SPINNER_MAX_SPEED,
  SPUN_OUT_SPEED,
  StableSpinnerModel,
} from '../src/rules/stable/spinner-model.ts';
import type { StableSpinnerOptions } from '../src/rules/stable/spinner-model.ts';
import type { Spinner } from '../src/objects/types.ts';
import type { SpinnerSpin } from '../src/rules/types.ts';
import { makeMap } from './game-helpers.ts';

const NORMAL: StableSpinnerOptions = { clockRate: 1, spunOut: false, oldFirstFrame: false };

function spinnerOf(line: string, od = 0): { spinner: Spinner; od: number } {
  const object = makeMap({ od, hitObjects: [line] }).hitObjects[0]!;
  if (object.kind !== 'spinner') throw new Error('not a spinner');
  return { spinner: object, od };
}

function model(
  line: string,
  options: Partial<StableSpinnerOptions> = {},
  od = 0,
): StableSpinnerModel {
  const { spinner } = spinnerOf(line, od);
  const all = { ...NORMAL, ...options };
  return new StableSpinnerModel(
    spinner,
    spinnerRequirement(spinnerDuration(spinner), od, all.oldFirstFrame),
    all,
  );
}

/**
 * Feeds frames every `step` ms from `from` (the spinner's start frame) with
 * the cursor 100 px from the centre at `angleAt(time)`, holding a key;
 * returns the counted rotation after every frame.
 */
function play(
  spinner: StableSpinnerModel,
  from: number,
  count: number,
  step: number,
  angleAt: (frame: number) => number,
  held = true,
): { rotations: number[]; spins: SpinnerSpin[] } {
  const rotations: number[] = [];
  const spins: SpinnerSpin[] = [];
  let previous: number | null = null;
  for (let frame = 0; frame < count; frame++) {
    const time = from + frame * step;
    const angle = angleAt(frame);
    const sample = {
      time,
      cursor: { x: 256 + 100 * Math.cos(angle), y: 192 + 100 * Math.sin(angle) },
      held,
      previousFrameTime: previous,
    };
    spins.push(...(frame === 0 ? spinner.start(sample) : spinner.update(sample)));
    rotations.push(spinner.totalRotation);
    previous = time;
  }
  return { rotations, spins };
}

describe('stable spinner model', () => {
  it('measures a spinner in whole milliseconds', () => {
    expect(spinnerDuration(spinnerOf('256,192,1000,12,0,3000').spinner)).toBe(2000);
    const { spinner } = spinnerOf('256,192,1000,12,0,3000');
    expect(spinnerDuration({ ...spinner, time: 1000.7, endTime: 2999.6 })).toBe(1999);
  });

  it('ramps its speed up by the allowed change per millisecond', () => {
    // 3000 ms: the speed may change by 0.00008 + 2000 / 2,000,000 = 0.00108
    // rad/ms per ms, 0.01728 in a 16 ms frame. The cursor turns 0.5 rad a
    // frame, measured over 1000/60 ms: a target of 0.03 rad/ms.
    const spinner = model('256,192,1000,12,0,4000');
    const { rotations } = play(spinner, 1000, 5, 16, (frame) => frame * 0.5);
    // Frame 1 notes the angle, frame 2 sets the speed to 0.01728 (turning by
    // the speed before), frame 3 turns 0.01728 x 16 and reaches 0.03, frame 4
    // turns 0.03 x 16.
    expect(rotations[0]).toBe(0);
    expect(rotations[1]).toBe(0);
    expect(rotations[2]).toBe(0);
    expect(rotations[3]).toBeCloseTo(0.01728 * 16, 5);
    expect(rotations[4]).toBeCloseTo(0.01728 * 16 + 0.03 * 16, 5);
  });

  it(`caps the speed at ${SPINNER_MAX_SPEED} rad per real millisecond`, () => {
    // The cursor turns 2 rad a 16 ms frame: a target of 0.12 rad/ms.
    const spinner = model('256,192,1000,12,0,3000');
    const { rotations } = play(spinner, 1000, 60, 16, (frame) => frame * 2);
    expect(rotations[59]! - rotations[58]!).toBeCloseTo(SPINNER_MAX_SPEED * 16, 5);
    // Under DT a 24 ms frame is 16 real ms: the same cap, but the turn counts
    // 24 beatmap ms.
    const fast = model('256,192,1000,12,0,3000', { clockRate: 1.5 });
    const dt = play(fast, 1000, 60, 24, (frame) => frame * 2);
    expect(dt.rotations[59]! - dt.rotations[58]!).toBeCloseTo(SPINNER_MAX_SPEED * 24, 5);
  });

  it('divides the target by 3 at a still frame, and stops at the second', () => {
    // 1000 ms: the speed may change by 0.00208 rad/ms per ms, 0.03328 a
    // frame, so it follows a target of 0.03 at once.
    const spinner = model('256,192,1000,12,0,2000');
    const angles = [0, 0.5, 1, 1.5, 1.5, 1.5, 1.5];
    const { rotations } = play(spinner, 1000, 8, 16, (frame) => angles[frame - 1] ?? 0);
    const turns = rotations.slice(1).map((rotation, i) => rotation - rotations[i]!);
    // Frames after the start: notes 0; target 0.03; turns 0.48 twice; still
    // (turns 0.48, target 0.01); still (turns 0.16, target 0); turns nothing.
    expect(turns.map((turn) => Number(turn.toFixed(4)))).toEqual([0, 0, 0.48, 0.48, 0.48, 0.16, 0]);
  });

  it('counts still frames in a row only: a turn in between starts over', () => {
    const spinner = model('256,192,1000,12,0,2000');
    const angles = [0, 0.5, 1, 1, 1.5, 1.5, 1.5];
    const { rotations } = play(spinner, 1000, 8, 16, (frame) => angles[frame - 1] ?? 0);
    const turns = rotations.slice(1).map((rotation, i) => rotation - rotations[i]!);
    // Still (target 0.01), turn (0.03), still (0.01 again, not 0), still (0).
    expect(turns.map((turn) => Number(turn.toFixed(4)))).toEqual([
      0, 0, 0.48, 0.48, 0.16, 0.48, 0.16,
    ]);
  });

  it('measures the first frame from angle 0 in replays before 2019-05-10', () => {
    // The cursor stands still at 1 rad: only the old rule sees a turn.
    const old = model('256,192,1000,12,0,2000', { oldFirstFrame: true });
    expect(play(old, 1000, 4, 16, () => 1).rotations[3]).toBeGreaterThan(0);
    const current = model('256,192,1000,12,0,2000');
    expect(play(current, 1000, 4, 16, () => 1).rotations[3]).toBe(0);
    // And its thresholds: R = 6 at OD 0 over 2000 ms.
    expect(spinnerRequirement(2000, 0, true).result(7)).toBe(100);
    expect(spinnerRequirement(2000, 0, false).result(7)).toBe(300);
  });

  it(`turns at ${SPUN_OUT_SPEED} rad per beatmap millisecond with Spun Out, without input`, () => {
    const spinner = model('256,192,1000,12,0,3000', { spunOut: true, clockRate: 1.5 });
    const { rotations } = play(spinner, 1000, 4, 30, () => 0, false);
    for (const [i, rotation] of [0, 0.9, 1.8, 2.7].entries()) {
      expect(rotations[i]).toBeCloseTo(rotation, 5);
    }
  });

  it('gives each counted half rotation its result', () => {
    // R = 6; Spun Out turns 0.6 rad a frame.
    const spinner = model('256,192,1000,12,0,3000', { spunOut: true });
    const { spins } = play(spinner, 1000, 100, 20, () => 0, false);
    expect(spins.map((spin) => spin.result).slice(0, 13)).toEqual([
      'ignoreHit',
      'smallBonus',
      'ignoreHit',
      'smallBonus',
      'ignoreHit',
      'smallBonus',
      'ignoreHit',
      'smallBonus',
      'ignoreHit',
      'smallBonus',
      'largeBonus',
      'smallBonus',
      'largeBonus',
    ]);
    expect(spins.map((spin) => spin.spins).slice(0, 3)).toEqual([0.5, 1, 1.5]);
    expect(spins.findIndex((spin) => spin.cleared)).toBe(5);
    expect(spinner.result()).toBe(300);
  });
});

describe('stable drain', () => {
  it('lowers the rate and raises the gains until the play recovers enough', () => {
    // One circle at HP 5, preempt 600: the play loses 600 x rate before it
    // and gains 6 (a 300; the simulation leaves out the combo end) times the
    // multiplier m. It must end at 0.9 of 200 = 180 or more: 200 - 30 + 6 =
    // 176 is not, so the first three rounds lower the rate by 0.94 (and
    // raise m). Then the recovery must reach 0.02 of 200 = 4 per object:
    // -600 r + 6 m >= 4 takes 39 more rounds of r x 0.96, m x 1.01.
    const map = makeMap({ hp: 5, hitObjects: ['100,100,1000,1,0'] });
    const { drainRate, multipliers } = computeDrain(map, () => 0);
    expect(drainRate).toBeCloseTo(0.05 * 0.94 ** 3 * 0.96 ** 39, 12);
    expect(multipliers.normal).toBeCloseTo(1.01 ** 42, 12);
    expect(multipliers.comboEnd).toBeCloseTo(1.01 ** 42, 12);
  });

  it('drains old formats from the start of a break', () => {
    const map = makeMap({
      events: ['2,3000,8000'],
      hitObjects: ['100,100,1000,1,0', '100,100,2000,1,0', '100,100,11000,1,0'],
    });
    const old = { ...map, formatVersion: 7 };
    expect(drainSegments(old, false, false)).toEqual([{ start: 400, end: 3000, scale: 1 }]);
  });

  it('combines the spinner and HT scales', () => {
    const map = makeMap({ hitObjects: ['100,100,1000,1,0', '256,192,2000,12,0,3000'] });
    expect(drainSegments(map, true, false)).toEqual([
      { start: 400, end: 2000, scale: 0.75 },
      { start: 2000, end: 3000, scale: 0.1875 },
    ]);
  });
});

describe('stable failing', () => {
  it('lets 1270 ms of beatmap time pass in the fail animation', () => {
    expect(createRules({ client: 'stable', mods: [] }).failAnimation).toBe(1270);
  });
});
