import { describe, expect, it } from 'vitest';
import { generateAutoInputs } from '../src/auto/auto.ts';
import type { Game } from '../src/game/game.ts';
import { playInputs } from '../src/game/playback.ts';
import { createGame } from '../src/game/game.ts';
import type { GameEvent, SpinnerState } from '../src/game/types.ts';
import { createRules } from '../src/rules/create.ts';
import { SPINNER_MAX_SPEED, SPUN_OUT_SPEED } from '../src/rules/stable/spinner-model.ts';
import {
  halfSpinScore,
  spinnerHalfSpins,
  spinnerRequirement,
} from '../src/rules/stable/spinner.ts';
import type { InputSource } from '../src/types.ts';
import { judgements, makeGame, makeMap, ofType } from './game-helpers.ts';
import { applied } from './mods.ts';

// Two seconds at OD 0: three half rotations a second, so 6 are needed.
const SPINNER = { od: 0, hitObjects: ['256,192,1000,12,0,3000'] };

function spinnerState(game: Game, index = 0): SpinnerState {
  const state = game.objects[index]!;
  if (state.kind !== 'spinner') throw new Error('not a spinner');
  return state;
}

/** A frame with the cursor 50 px from the centre at `angle`. */
function at(game: Game, time: number, angle: number, keys: readonly InputSource[] = ['k1']) {
  return game.applyFrame({
    time,
    position: { x: 256 + 50 * Math.cos(angle), y: 192 + 50 * Math.sin(angle) },
    keys,
  });
}

/**
 * Frames every `step` ms from `from` (inclusive) to `to` (exclusive), the
 * cursor turning by `speed` radians per millisecond from angle 0.
 */
function turn(
  game: Game,
  from: number,
  to: number,
  speed: number,
  step = 20,
  keys: readonly InputSource[] = ['k1'],
): GameEvent[] {
  const events: GameEvent[] = [];
  for (let time = from; time < to; time += step) {
    events.push(...at(game, time, speed * (time - from), keys));
  }
  return events;
}

describe('spinner rules', () => {
  it('asks for trunc(seconds x DifficultyRange(OD, 3, 5, 7.5)) half rotations', () => {
    expect(spinnerHalfSpins(2000, 0)).toBe(6);
    expect(spinnerHalfSpins(2000, 5)).toBe(10);
    expect(spinnerHalfSpins(2000, 10)).toBe(15);
    expect(spinnerHalfSpins(2000, 2.5)).toBe(8);
    expect(spinnerHalfSpins(1999, 5)).toBe(9);
    expect(spinnerHalfSpins(300, 0)).toBe(0);
  });

  it('judges by the half rotations counted', () => {
    // R = 6: 300 from R + 1, 100 from R - 1, 50 from trunc(R / 4) = 1.
    const current = spinnerRequirement(2000, 0, false);
    expect([8, 7, 6, 5, 4, 1, 0].map((count) => current.result(count))).toEqual([
      300, 300, 100, 100, 50, 50, 0,
    ]);
    expect(current.clearAt).toBe(6);
    // Before 2019-05-10: 300 from R + 2, 100 from R + 1, 50 from R.
    const old = spinnerRequirement(2000, 0, true);
    expect([8, 7, 6, 5].map((count) => old.result(count))).toEqual([300, 100, 50, 0]);
    expect(old.clearAt).toBe(7);
    // Nothing needed: a 300 now; a 50 under the old rules.
    expect(spinnerRequirement(300, 0, false).result(0)).toBe(300);
    expect(spinnerRequirement(300, 0, true).result(0)).toBe(50);
  });

  it('scores every second half rotation, and bonuses beyond R + 3', () => {
    // R = 6: from count 10 on (beyond 9), every second one counted from
    // there is a bonus; the rotations that are not still score 100 when even.
    const scores = Array.from({ length: 18 }, (_, i) => halfSpinScore(i + 1, 6));
    expect(scores).toEqual([
      null,
      'spin',
      null,
      'spin',
      null,
      'spin',
      null,
      'spin',
      null,
      'spin',
      'bonus',
      'spin',
      'bonus',
      'spin',
      'bonus',
      'spin',
      'bonus',
      'spin',
    ]);
    // R = 7: beyond 10, the bonuses fall on the even counts.
    expect([11, 12, 13, 14].map((count) => halfSpinScore(count, 7))).toEqual([
      null,
      'bonus',
      null,
      'bonus',
    ]);
  });
});

describe('spinner model', () => {
  it('turns at Spun Out speed whatever the cursor does, counting half rotations', () => {
    const game = makeGame(SPINNER, { mods: applied('SO') });
    // Frames every 20 ms from 1000 to 3000 without moving: the frames strictly
    // between start and end (1020 to 2980) turn 0.03 x 20 = 0.6 rad each.
    const events: GameEvent[] = [];
    for (let time = 1000; time <= 3000; time += 20) events.push(...at(game, time, 0, []));
    const turned = 99 * SPUN_OUT_SPEED * 20;
    expect(spinnerState(game).totalRotation).toBeCloseTo(turned, 3);
    const counted = Math.floor(turned / Math.PI); // 18
    const spins = ofType(events, 'spinnerSpin');
    expect(spins).toHaveLength(counted);
    expect(spins.map((spin) => spin.scoreGained)).toEqual([
      0, 100, 0, 100, 0, 100, 0, 100, 0, 100, 1100, 100, 1100, 100, 1100, 100, 1100, 100,
    ]);
    expect(spins.map((spin) => spin.cleared)).toEqual(spins.map((spin) => spin.spins === 3));
    // The bonus counter shows 1000 for each bonus rotation so far, and never a maximum.
    expect(spins.filter((spin) => spin.bonus).map((spin) => spin.bonusScore)).toEqual([
      1000, 2000, 3000, 4000,
    ]);
    expect(spins.filter((spin) => !spin.bonus).every((spin) => spin.bonusScore === 0)).toBe(true);
    expect(spins.some((spin) => spin.bonusMax)).toBe(false);
    expect(judgements(events)).toMatchObject([{ result: 300, time: 3000, scoreGained: 300 }]);
    expect(game.score).toBe(9 * 100 + 4 * 1100 + 300);
  });

  it('follows the cursor two frames late and speeds up gradually', () => {
    const game = makeGame(SPINNER, { mods: applied('NF') });
    at(game, 1000, 0);
    // The first frame inside the spinner only notes the cursor's angle; the
    // second measures its speed: 0.4 rad over 1000/60 ms (17 ms frames are
    // close enough to count as 60 a second), 0.024 rad/ms.
    at(game, 1017, 0.4);
    at(game, 1034, 0.8);
    expect(spinnerState(game).totalRotation).toBe(0);
    // The third turns at that speed: the spinner may speed up by
    // (0.00008 + 3000 / 2,000,000) x 17 = 0.027 rad/ms in 17 ms.
    at(game, 1051, 1.2);
    expect(spinnerState(game).totalRotation).toBeCloseTo((0.4 / (1000 / 60)) * 17, 4);
  });

  it('measures over the frame itself when frames come slower than 60 a second', () => {
    // 20 ms frames: from the second measurement on, the running average of
    // the frame intervals is past 1.04 x 1000/60, so 0.4 rad over 20 ms.
    const game = makeGame(SPINNER, { mods: applied('NF') });
    for (let i = 0; i <= 5; i++) at(game, 1000 + 20 * i, 0.4 * i);
    const before = spinnerState(game).totalRotation;
    at(game, 1120, 2.4);
    expect(spinnerState(game).totalRotation - before).toBeCloseTo(0.02 * 20, 4);
  });

  it(`never turns faster than ${SPINNER_MAX_SPEED} rad per real millisecond`, () => {
    const game = makeGame(SPINNER, { mods: applied('NF') });
    turn(game, 1000, 2000, 0.1);
    // 0.1 rad/ms is 2 rad per frame of 20 ms: within half a turn, so measured.
    expect(spinnerState(game).totalRotation).toBeLessThanOrEqual(SPINNER_MAX_SPEED * 1000);
    expect(spinnerState(game).totalRotation).toBeGreaterThan(SPINNER_MAX_SPEED * 900);
  });

  it('caps the speed in real time but counts the turn in beatmap time', () => {
    // Under DT a beatmap millisecond is 2/3 of a real one; the spinner turns
    // at most 0.05 rad per real millisecond for 30 beatmap milliseconds a
    // frame: 1.5 rad, as many as without DT.
    const game = makeGame(SPINNER, { mods: applied('NF', 'DT') });
    turn(game, 1000, 2000, 0.1, 30);
    expect(spinnerState(game).totalRotation).toBeLessThanOrEqual(SPINNER_MAX_SPEED * 1000);
    expect(spinnerState(game).totalRotation).toBeGreaterThan(SPINNER_MAX_SPEED * 850);
  });

  it('slows down to a stop without a key, and when the cursor stands still', () => {
    const run = (keys: readonly InputSource[], still: boolean) => {
      const game = makeGame(SPINNER, { mods: applied('NF') });
      turn(game, 1000, 1500, 0.04);
      const before = spinnerState(game).totalRotation;
      for (let time = 1500; time < 2500; time += 20) {
        at(game, time, still ? 0.04 * 480 : 0.04 * (time - 1000), keys);
      }
      return spinnerState(game).totalRotation - before;
    };
    const going = run(['k1'], false);
    // It keeps turning for a while at the speed it had, slowing down by at
    // most 0.00158 rad/ms per ms: less than 0.04² / 0.00158 / 2 ≈ 0.51 rad
    // more, plus a frame or two of lag.
    const released = run([], false);
    const stopped = run(['k1'], true);
    expect(going).toBeGreaterThan(30);
    expect(released).toBeLessThan(2);
    expect(stopped).toBeLessThan(2);
  });

  it('measures over 1000/60 ms when frames come regularly at that rate', () => {
    // 10 ms frames: the cursor's turn per frame is taken as per 16.7 ms.
    const fast = makeGame(SPINNER, { mods: applied('NF') });
    turn(fast, 1000, 2000, 0.03, 10);
    const slow = makeGame(SPINNER, { mods: applied('NF') });
    turn(slow, 1000, 2000, 0.03, 20);
    const ratio = spinnerState(fast).totalRotation / spinnerState(slow).totalRotation;
    expect(ratio).toBeCloseTo(10 / (1000 / 60), 1);
  });

  it('only turns at frames strictly inside the spinner', () => {
    const game = makeGame(SPINNER, { mods: applied('SO') });
    at(game, 990, 0, []);
    at(game, 1000, 0, []);
    expect(spinnerState(game).totalRotation).toBe(0);
    at(game, 1010, 0, []);
    expect(spinnerState(game).totalRotation).toBeCloseTo(SPUN_OUT_SPEED * 10, 6);
    const game2 = makeGame(SPINNER, { mods: applied('SO') });
    at(game2, 2990, 0, []);
    const before = spinnerState(game2).totalRotation;
    at(game2, 3000, 0, []);
    expect(spinnerState(game2).totalRotation).toBe(before);
  });

  it('takes the shorter way round between two frames', () => {
    // 3.2 rad forwards a frame is 2pi - 3.2 = 3.08 rad backwards.
    const game = makeGame(SPINNER, { mods: applied('NF') });
    for (let time = 1000; time < 2000; time += 20) at(game, time, ((time - 1000) / 20) * 3.2);
    expect(spinnerState(game).angle).toBeLessThan(-10);
    expect(spinnerState(game).totalRotation).toBeCloseTo(-spinnerState(game).angle, 3);
  });

  it('measures the first frame from angle 0 in replays before 2019-05-10', () => {
    const rules = createRules({ client: 'stable', mods: applied('NF'), replayVersion: 20190509 });
    const old = makeGame(SPINNER, { rules });
    const current = makeGame(SPINNER, { mods: applied('NF') });
    for (const game of [old, current]) {
      at(game, 1000, 2);
      at(game, 1020, 2);
      at(game, 1040, 2);
    }
    // The old first frame sees the cursor jump by 2 rad: it speeds up.
    expect(spinnerState(old).totalRotation).toBeGreaterThan(0);
    expect(spinnerState(current).totalRotation).toBe(0);
  });
});

describe('spinner judgement', () => {
  it('sets up the required rotations', () => {
    const game = makeGame(SPINNER);
    expect(spinnerState(game)).toEqual({
      kind: 'spinner',
      result: null,
      judgedTime: null,
      requiredSpins: 3,
      angle: 0,
      totalRotation: 0,
      spins: 0,
      progress: 0,
      cleared: false,
      rpm: 0,
    });
  });

  it('a hit spinner adds one combo, a missed one breaks it', () => {
    const map = { od: 0, hitObjects: ['100,100,500,1,0', '256,192,1000,12,0,3000'] };
    const hit = makeGame(map, { mods: applied('SO') });
    at(hit, 499, 0, []);
    hit.applyFrame({ time: 500, position: { x: 100, y: 100 }, keys: ['k1'] });
    const events: GameEvent[] = [];
    for (let time = 1000; time <= 3000; time += 20) events.push(...at(hit, time, 0, []));
    // Combo 1 before the spinner: no combo bonus yet.
    expect(judgements(events)).toMatchObject([{ result: 300, scoreGained: 300, combo: 2 }]);

    const missed = makeGame(map, { mods: applied('NF') });
    missed.applyFrame({ time: 500, position: { x: 100, y: 100 }, keys: ['k1'] });
    expect(missed.endInput(3000)).toMatchObject([
      { type: 'judgement', result: 0, combo: 0 },
      { type: 'comboBreak', combo: 1 },
      { type: 'completed' },
    ]);
  });

  it('a spinner too short to require a half rotation is a 300 without input', () => {
    const game = makeGame({ od: 0, hitObjects: ['256,192,1000,12,0,1300'] });
    expect(spinnerState(game)).toMatchObject({ requiredSpins: 0, progress: 1, cleared: true });
    expect(judgements(game.endInput(1300))).toMatchObject([{ result: 300 }]);
  });

  it('rejects a NaN time in every call, before and after the game ends', () => {
    const game = makeGame(SPINNER, { mods: applied('NF') });
    const calls = [
      () => game.advance(Number.NaN),
      () => game.moveCursor(Number.NaN, 1, 1),
      () => game.press(Number.NaN, 'k1'),
      () => game.release(Number.NaN, 'k1'),
      () => game.releaseAll(Number.NaN),
    ];
    for (const call of calls) expect(call).toThrow(RangeError);
    game.endInput(4000);
    expect(game.finished).toBe(true);
    for (const call of calls) expect(call).toThrow(RangeError);
  });

  it('ignores cursor positions that are not finite', () => {
    const game = makeGame(SPINNER, { mods: applied('NF') });
    at(game, 1000, 0);
    expect(game.moveCursor(1010, Number.NaN, 192)).toEqual([]);
    expect(game.cursor).toEqual({ x: 306, y: 192 });
    const state = spinnerState(game);
    expect(Number.isFinite(state.angle) && Number.isFinite(state.rpm)).toBe(true);
  });
});

describe('the spinner RPM', () => {
  // 200 rpm in radians per millisecond, below the spinner's own speed limit.
  const SPEED = ((200 / 60000) * 2 * Math.PI) / 1;
  const perMinute = (rotation: number, ms: number) => (rotation / (2 * Math.PI) / ms) * 60000;

  it('is 0 before the spinner starts', () => {
    const game = makeGame(SPINNER, { mods: applied('NF') });
    game.advance(900);
    expect(spinnerState(game).rpm).toBe(0);
  });

  // Stable averages over 300 ms and lazer over 595 ms.
  for (const [client, window] of [
    ['stable', 300],
    ['lazer', 595],
  ] as const) {
    it(`averages over the last ${window} ms for ${client}, the stillness before the start included`, () => {
      const game = makeGame(SPINNER, {
        rules: createRules({ client, mods: applied('NF') }),
      });
      const rotations = new Map<number, number>();
      for (let time = 1000; time <= 1800; time += 5) {
        at(game, time, SPEED * (time - 1000));
        rotations.set(time, spinnerState(game).totalRotation);
        if (time === 1100) {
          // Only 100 ms of turning, in a window that reaches back before the start.
          expect(spinnerState(game).rpm).toBeCloseTo(perMinute(rotations.get(1100)!, window), 6);
        }
      }
      // Once the window lies inside the spinning it is the rotation of the last `window` ms.
      const now = rotations.get(1800)!;
      const before = rotations.get(1800 - window)!;
      expect(spinnerState(game).rpm).toBeCloseTo(perMinute(now - before, window), 6);
    });
  }

  it('keeps its last value after the spinner ends', () => {
    const game = makeGame(SPINNER, { mods: applied('NF') });
    turn(game, 1000, 3000, SPEED, 10);
    const during = spinnerState(game).rpm;
    expect(during).toBeGreaterThan(0);
    game.endInput(3000);
    game.advance(3500);
    expect(spinnerState(game).rpm).toBeGreaterThan(0);
  });
});

describe('Auto on spinners', () => {
  it('spins clockwise', () => {
    const beatmap = makeMap({ od: 0, hp: 0, hitObjects: ['256,192,1000,12,0,6000'] });
    const inputs = generateAutoInputs(beatmap);
    // Clockwise on screen (y points down): every step turns the cursor from
    // +x towards +y around the centre, so the cross product of consecutive
    // offsets is positive, and the spinner's own angle grows.
    const moves = inputs.filter(
      (input) => input.type === 'move' && input.time > 1000 && input.time < 6000,
    );
    expect(moves.length).toBeGreaterThan(100);
    for (let i = 1; i < moves.length; i++) {
      const a = moves[i - 1]!;
      const b = moves[i]!;
      if (a.type !== 'move' || b.type !== 'move') continue;
      const cross = (a.x - 256) * (b.y - 192) - (a.y - 192) * (b.x - 256);
      expect(cross).toBeGreaterThan(0);
    }
    const game = createGame(beatmap);
    playInputs(game, inputs);
    expect(spinnerState(game).angle).toBeGreaterThan(0);
    expect(game.counts.count300).toBe(1);
  });

  it.each([
    [0, 50],
    [5, 50],
    [8, 50],
    [10, 200],
  ])('clears spinners of many lengths at OD %d, from %d ms on', (od, shortest) => {
    // At OD 10 a spinner of 134 ms needs two half rotations (6.3 rad) where
    // the speed cap allows 6.7, less the frames the spinner takes to follow.
    const hitObjects: string[] = [];
    let time = 1000;
    for (const length of [50, 100, 134, 150, 200, 267, 300, 400, 500, 750, 1000, 2000, 5000]) {
      if (length < shortest) continue;
      hitObjects.push(`256,192,${time},12,0,${time + length}`);
      time += length + 300;
    }
    const beatmap = makeMap({ od, hp: 0, hitObjects });
    for (const mods of [[], applied('DT'), applied('HT')]) {
      const game = createGame(beatmap, { mods });
      playInputs(game, generateAutoInputs(beatmap, { mods }));
      expect(game.finished).toBe(true);
      expect(game.counts.count300).toBe(hitObjects.length);
    }
  });
});
