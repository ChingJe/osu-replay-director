import { describe, expect, it } from 'vitest';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { playInputs } from '../src/game/playback.ts';
import { createGame } from '../src/game/game.ts';
import { SPINNER_MAX_LEAD, SPINNER_MAX_SPEED } from '../src/rules/stable/spinner-model.ts';
import type { SpinnerState } from '../src/game/types.ts';
import { spinnerProgress } from '../src/rules/spinner.ts';
import {
  spinnerRequiredSpins,
  spinnerResult,
  spinnerRotationsPerSecond,
} from '../src/rules/stable/spinner.ts';
import { judgements, makeGame, makeMap, ofType, spin } from './game-helpers.ts';
import { applied } from './mods.ts';

const TWO_PI = Math.PI * 2;
// Two seconds at OD 0: 1.5 rotations per second, so 3 are required.
const SPINNER = { od: 0, hitObjects: ['256,192,1000,12,0,3000'] };

function spinnerState(game: ReturnType<typeof makeGame>, index = 0): SpinnerState {
  const state = game.objects[index]!;
  if (state.kind !== 'spinner') throw new Error('not a spinner');
  return state;
}

/** Holds a key from 1000 and turns by `angle` radians at `speed`. */
function playSpinner(angle: number, speed = 0.03, mods: ('NF' | 'HD' | 'DT')[] = ['NF']) {
  const game = makeGame(SPINNER, { mods: applied(...mods) });
  const events = [...game.moveCursor(1000, 306, 192), ...game.press(1000, 'k1')];
  if (angle > 0) events.push(...spin(game, 1000, angle, speed).events);
  events.push(...game.advance(3000));
  return { game, events };
}

describe('spinner rules', () => {
  it('interpolates the required rotations per second from OD', () => {
    expect(spinnerRotationsPerSecond(0)).toBe(1.5);
    expect(spinnerRotationsPerSecond(2.5)).toBe(2);
    expect(spinnerRotationsPerSecond(5)).toBe(2.5);
    expect(spinnerRotationsPerSecond(8)).toBeCloseTo(3.25, 12);
    expect(spinnerRotationsPerSecond(10)).toBe(3.75);
  });

  it('requires floor(seconds x rate) rotations', () => {
    expect(spinnerRequiredSpins(2000, 0)).toBe(3);
    expect(spinnerRequiredSpins(2000, 5)).toBe(5);
    expect(spinnerRequiredSpins(2000, 10)).toBe(7);
    expect(spinnerRequiredSpins(1999, 5)).toBe(4);
    expect(spinnerRequiredSpins(5164, 9.2)).toBe(18);
    expect(spinnerRequiredSpins(300, 0)).toBe(0);
    expect(spinnerRequiredSpins(0, 10)).toBe(0);
  });

  it('judges by the completed fraction', () => {
    expect(spinnerResult(1.5)).toBe(300);
    expect(spinnerResult(1)).toBe(300);
    expect(spinnerResult(0.9999)).toBe(100);
    expect(spinnerResult(0.9001)).toBe(100);
    expect(spinnerResult(0.9)).toBe(50);
    expect(spinnerResult(0.7501)).toBe(50);
    expect(spinnerResult(0.75)).toBe(0);
    expect(spinnerResult(0)).toBe(0);
    // Nothing required: complete from the start.
    expect(spinnerProgress(0, 0)).toBe(1);
    expect(spinnerProgress(3, 6)).toBe(0.5);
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

  it.each([
    [1.001, 300],
    [0.999, 100],
    [0.901, 100],
    [0.899, 50],
    [0.751, 50],
    [0.749, 0],
    [0, 0],
  ])('%d of the required rotation gives %d', (fraction, result) => {
    const { game, events } = playSpinner(fraction * 3 * TWO_PI);
    expect(judgements(events)).toMatchObject([
      {
        time: 3000,
        objectIndex: 0,
        objectKind: 'spinner',
        result,
        position: { x: 256, y: 192 },
      },
    ]);
    const state = spinnerState(game);
    expect(state.totalRotation).toBeCloseTo(fraction * 3 * TWO_PI, 9);
    expect(state.progress).toBeCloseTo(Math.min(1, fraction), 9);
    expect(state.cleared).toBe(fraction >= 1);
    expect(state.rpm).toBe(0);
    expect(events.at(-1)).toEqual({ type: 'completed', time: 3000 });
  });

  it('a hit spinner adds one combo, a missed one breaks it', () => {
    const map = { od: 0, hitObjects: ['100,100,500,1,0', '256,192,1000,12,0,3000'] };
    const hit = makeGame(map);
    hit.moveCursor(500, 100, 100);
    hit.press(500, 'k1');
    hit.release(510, 'k1');
    hit.moveCursor(1000, 306, 192);
    hit.press(1000, 'k1');
    spin(hit, 1000, 6.5 * TWO_PI, 0.03);
    const events = hit.advance(3000);
    // Combo 1 before the spinner: no combo bonus yet.
    expect(judgements(events)).toMatchObject([{ result: 300, scoreGained: 300, combo: 2 }]);

    const missed = makeGame(map, { mods: applied('NF') });
    missed.moveCursor(500, 100, 100);
    missed.press(500, 'k1');
    missed.release(510, 'k1');
    expect(missed.advance(3000)).toMatchObject([
      { type: 'judgement', result: 0, combo: 0 },
      { type: 'comboBreak', combo: 1 },
      { type: 'completed' },
    ]);
  });

  it('a spinner too short to require a rotation is a 300 without input', () => {
    const game = makeGame({ od: 0, hitObjects: ['256,192,1000,12,0,1300'] });
    expect(spinnerState(game)).toMatchObject({ requiredSpins: 0, progress: 1, cleared: true });
    expect(judgements(game.advance(1300))).toMatchObject([{ result: 300 }]);
  });
});

/**
 * Moves the cursor's angle around the centre from `fromAngle` to `toAngle` at
 * `speed` radians per millisecond, a sample every 4 ms. Returns the end time.
 */
function sweep(
  game: ReturnType<typeof makeGame>,
  from: number,
  fromAngle: number,
  toAngle: number,
  speed: number,
): number {
  const duration = Math.abs(toAngle - fromAngle) / speed;
  for (let elapsed = 4; ; elapsed += 4) {
    const t = Math.min(elapsed, duration);
    const angle = fromAngle + (toAngle - fromAngle) * (t / duration);
    game.moveCursor(from + t, 256 + 50 * Math.cos(angle), 192 + 50 * Math.sin(angle));
    if (t >= duration) return from + duration;
  }
}

describe('spinner rotation', () => {
  it('counts rotation only while a key is held', () => {
    const game = makeGame(SPINNER, { mods: applied('NF') });
    game.moveCursor(1000, 306, 192);
    // Three rotations without a key: nothing.
    const first = spin(game, 1000, 3 * TWO_PI, 0.03);
    game.advance(first.end + 100);
    expect(spinnerState(game)).toMatchObject({ totalRotation: 0, angle: 0 });
    // Press: counting starts from the cursor's position at the press.
    game.press(first.end + 100, 'k1');
    game.moveCursor(first.end + 200, 256, 242); // a quarter turn
    game.advance(first.end + 300);
    expect(spinnerState(game).totalRotation).toBeCloseTo(Math.PI / 2, 9);
    game.release(first.end + 310, 'k1');
    game.moveCursor(first.end + 400, 206, 192);
    game.advance(first.end + 500);
    expect(spinnerState(game).totalRotation).toBeCloseTo(Math.PI / 2, 9);
  });

  it('does not count movement before the spinner starts', () => {
    const game = makeGame(SPINNER, { mods: applied('NF') });
    game.moveCursor(500, 306, 192);
    game.press(500, 'k1');
    game.moveCursor(990, 256, 242);
    game.advance(1100);
    expect(spinnerState(game).totalRotation).toBe(0);
    // From the start, measured from where the cursor was at that moment.
    game.moveCursor(1100, 206, 192);
    game.advance(1200);
    expect(spinnerState(game).totalRotation).toBeCloseTo(Math.PI / 2, 9);
  });

  it('turns clockwise with a positive angle and counter-clockwise with a negative one', () => {
    const game = makeGame(SPINNER, { mods: applied('NF') });
    game.moveCursor(1000, 306, 192);
    game.press(1000, 'k1');
    game.moveCursor(1100, 256, 242); // down on screen: clockwise
    game.advance(1200);
    expect(spinnerState(game).angle).toBeCloseTo(Math.PI / 2, 9);
    game.moveCursor(1200, 306, 192);
    game.moveCursor(1300, 256, 142);
    game.advance(1400);
    expect(spinnerState(game).angle).toBeCloseTo(-Math.PI / 2, 9);
    // Only the furthest point of the current rotation counts.
    expect(spinnerState(game).totalRotation).toBeCloseTo(Math.PI / 2, 9);
  });

  it('caps the speed at 0.05 radians per millisecond', () => {
    const game = makeGame(SPINNER, { mods: applied('NF') });
    game.moveCursor(1000, 306, 192);
    game.press(1000, 'k1');
    // 0.1 rad/ms for 1000 ms: the spinner follows at half that.
    spin(game, 1000, 100, 0.1);
    expect(game.time).toBeCloseTo(2000, 6);
    const afterSpin = spinnerState(game).totalRotation;
    expect(afterSpin).toBeGreaterThan(SPINNER_MAX_SPEED * 990);
    expect(afterSpin).toBeLessThanOrEqual(SPINNER_MAX_SPEED * 1000);
    expect(spinnerState(game).rpm).toBeCloseTo((0.05 * 60000) / TWO_PI, 0); // 477.46
    // The excess is dropped: once the cursor stops, the spinner coasts for
    // at most the maximum lead, not for the other 50 radians.
    game.advance(2900);
    expect(spinnerState(game).totalRotation).toBeLessThanOrEqual(afterSpin + SPINNER_MAX_LEAD);
  });

  it('lets the cursor lead by at most half a turn', () => {
    const game = makeGame(SPINNER, { mods: applied('NF') });
    game.moveCursor(1000, 306, 192);
    game.press(1000, 'k1');
    // Five quarter turns in no time: the spinner cannot follow yet.
    for (let quarter = 1; quarter <= 5; quarter++) {
      const angle = (quarter * Math.PI) / 2;
      game.moveCursor(1000, 256 + 50 * Math.cos(angle), 192 + 50 * Math.sin(angle));
    }
    expect(spinnerState(game).totalRotation).toBe(0);
    // Holding still, it coasts through the lead it was allowed (π) and stops.
    game.advance(2000);
    expect(spinnerState(game).angle).toBeCloseTo(Math.PI, 9);
    expect(spinnerState(game).totalRotation).toBeCloseTo(Math.PI, 9);
  });

  it('lets the cursor lead by at most half a turn backwards too', () => {
    const game = makeGame(SPINNER, { mods: applied('NF') });
    game.moveCursor(1000, 306, 192);
    game.press(1000, 'k1');
    // Five quarter turns counter-clockwise in no time.
    for (let quarter = 1; quarter <= 5; quarter++) {
      const angle = (-quarter * Math.PI) / 2;
      game.moveCursor(1000, 256 + 50 * Math.cos(angle), 192 + 50 * Math.sin(angle));
    }
    expect(spinnerState(game).totalRotation).toBe(0);
    // The lead is clamped to -π as well: it coasts back half a turn and stops.
    game.advance(2000);
    expect(spinnerState(game).angle).toBeCloseTo(-Math.PI, 9);
    expect(spinnerState(game).totalRotation).toBeCloseTo(Math.PI, 9);
  });

  it('cannot bank time: a jump after resting is still turned at the capped speed', () => {
    const game = makeGame(SPINNER, { mods: applied('NF') });
    game.moveCursor(1000, 306, 192);
    game.press(1000, 'k1');
    game.advance(2000); // a second of holding still
    game.moveCursor(2000, 256, 242); // a quarter turn at once
    expect(spinnerState(game).totalRotation).toBe(0);
    game.advance(2008);
    expect(spinnerState(game).totalRotation).toBeCloseTo(SPINNER_MAX_SPEED * 8, 9);
    game.advance(2016);
    expect(spinnerState(game).totalRotation).toBeCloseTo(SPINNER_MAX_SPEED * 16, 9);
    game.advance(2100);
    expect(spinnerState(game).totalRotation).toBeCloseTo(Math.PI / 2, 9);
  });

  it('wiggling back and forth makes no progress', () => {
    // Two seconds at OD 8: 6 rotations required.
    const game = makeGame(
      { od: 8, hitObjects: ['256,192,1000,12,0,3000'] },
      { mods: applied('NF') },
    );
    expect(spinnerState(game).requiredSpins).toBe(6);
    game.moveCursor(1000, 306, 192);
    game.press(1000, 'k1');
    for (let time = 1004, i = 0; time < 3000; time += 4, i++) {
      const angle = i % 2 === 0 ? 0.1 : -0.1;
      game.moveCursor(time, 256 + 50 * Math.cos(angle), 192 + 50 * Math.sin(angle));
    }
    const events = game.advance(3000);
    expect(spinnerState(game).spins).toBe(0);
    expect(spinnerState(game).totalRotation).toBeLessThanOrEqual(0.2);
    expect(game.score).toBe(0);
    expect(judgements(events)).toMatchObject([{ result: 0 }]);
  });

  it('jiggling across the centre makes no progress, even with uneven timing', () => {
    const game = makeGame(SPINNER, { mods: applied('NF') });
    game.moveCursor(1000, 306, 192);
    game.press(1000, 'k1');
    // Almost half a turn there (after 20 ms) and back (after 1 ms), repeated.
    for (let time = 1020; time < 2990; time += 21) {
      game.moveCursor(time, 206, 193);
      game.moveCursor(time + 1, 306, 192);
    }
    // And straight through the centre itself.
    game.moveCursor(2992, 256, 192);
    game.moveCursor(2994, 206, 192);
    game.moveCursor(2996, 306, 192);
    const events = game.advance(3000);
    expect(spinnerState(game).spins).toBe(0);
    expect(spinnerState(game).totalRotation).toBeLessThanOrEqual(Math.PI);
    expect(ofType(events, 'spinnerSpin')).toEqual([]);
    expect(judgements(events)).toMatchObject([{ result: 0 }]);
  });

  it('a reversal has to undo the partial rotation, then counts in the new direction', () => {
    // 3 rotations required.
    const game = makeGame(SPINNER, { mods: applied('NF') });
    game.moveCursor(1000, 306, 192);
    game.press(1000, 'k1');
    // Two and a half turns clockwise.
    let time = sweep(game, 1000, 0, 2.5 * TWO_PI, 0.04);
    game.advance(time + 20);
    expect(spinnerState(game)).toMatchObject({ spins: 2, cleared: false });
    expect(spinnerState(game).totalRotation).toBeCloseTo(2.5 * TWO_PI, 9);

    // Back by a full turn: the half turn is undone and half a turn the other
    // way only catches up with what was already counted.
    time = sweep(game, time + 20, 2.5 * TWO_PI, 1.5 * TWO_PI, 0.04);
    game.advance(time + 20);
    expect(spinnerState(game).spins).toBe(2);
    expect(spinnerState(game).totalRotation).toBeCloseTo(2.5 * TWO_PI, 9);
    expect(spinnerState(game).angle).toBeCloseTo(1.5 * TWO_PI, 9);

    // Another turn in the new direction completes the third rotation half way.
    time = sweep(game, time + 20, 1.5 * TWO_PI, 0.5 * TWO_PI, 0.04);
    const events = game.advance(3000);
    expect(spinnerState(game)).toMatchObject({ spins: 3, cleared: true });
    expect(spinnerState(game).totalRotation).toBeCloseTo(3.5 * TWO_PI, 9);
    expect(judgements(events)).toMatchObject([{ result: 300 }]);
  });

  it('ignores cursor positions that are not finite', () => {
    const game = makeGame(SPINNER, { mods: applied('NF') });
    game.moveCursor(1000, 306, 192);
    game.press(1000, 'k1');
    expect(game.moveCursor(1010, Number.NaN, 192)).toEqual([]);
    expect(game.moveCursor(1020, 300, Number.POSITIVE_INFINITY)).toEqual([]);
    expect(game.cursor).toEqual({ x: 306, y: 192 });
    expect(game.time).toBe(1020);
    game.moveCursor(1100, 256, 242);
    game.advance(1200);
    const state = spinnerState(game);
    expect(state.totalRotation).toBeCloseTo(Math.PI / 2, 9);
    expect(Number.isFinite(state.angle) && Number.isFinite(state.rpm)).toBe(true);
    expect(Number.isFinite(state.progress)).toBe(true);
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
    game.advance(4000);
    expect(game.finished).toBe(true);
    for (const call of calls) expect(call).toThrow(RangeError);
  });

  it('gives the same result however often it is advanced', () => {
    const run = (step: number | null) => {
      const game = makeGame(SPINNER, { mods: applied('NF') });
      const events = [...game.moveCursor(1000, 306, 192), ...game.press(1000, 'k1')];
      let frame = 1000;
      const frames = (until: number): void => {
        if (step === null) return;
        for (; frame < until; frame += step) events.push(...game.advance(frame));
      };
      // Fast, uneven spinning with pauses.
      let angle = 0;
      for (let time = 1003; time < 2900; time += 3 + (time % 7)) {
        frames(time);
        if (time % 400 < 300) angle += 0.3;
        events.push(
          ...game.moveCursor(time, 256 + 50 * Math.cos(angle), 192 + 50 * Math.sin(angle)),
        );
      }
      frames(3000);
      events.push(...game.advance(3000));
      return { events, snapshot: game.snapshot() };
    };
    const reference = run(null);
    expect(reference.snapshot.objects[0]).toMatchObject({ result: 300 });
    expect(run(1)).toEqual(reference);
    expect(run(16.67)).toEqual(reference);
    expect(run(250)).toEqual(reference);
  });

  it('reports the spinning speed and lets it decay', () => {
    const game = makeGame(SPINNER, { mods: applied('NF') });
    game.moveCursor(1000, 306, 192);
    game.press(1000, 'k1');
    const { end } = spin(game, 1000, 0.03 * 1000, 0.03);
    expect(end).toBeCloseTo(2000, 6);
    const rpm = (0.03 * 60000) / TWO_PI; // 286.48
    expect(Math.abs(spinnerState(game).rpm - rpm)).toBeLessThan(5);
    game.advance(2300);
    expect(Math.abs(spinnerState(game).rpm - rpm / 2)).toBeLessThan(5);
    game.advance(2700);
    expect(spinnerState(game).rpm).toBe(0);
  });
});

describe('spinner bonus', () => {
  it('gives 100 per rotation and 1000 more for each one beyond the requirement', () => {
    // 0.0495 rad/ms over the samples 1004..2996: 98.8 rad = 15.7 rotations.
    const game = makeGame(SPINNER);
    const events = [...game.moveCursor(1000, 306, 192), ...game.press(1000, 'k1')];
    events.push(...spin(game, 1000, 0.0495 * 1996, 0.0495).events, ...game.advance(3000));

    const spins = ofType(events, 'spinnerSpin');
    expect(spins.map((event) => event.spins)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
    ]);
    expect(spins.map((event) => event.scoreGained)).toEqual([
      ...Array(3).fill(100),
      ...Array(12).fill(1100),
    ]);
    expect(spins.map((event) => event.bonus)).toEqual([
      ...Array(3).fill(false),
      ...Array(12).fill(true),
    ]);
    expect(spins.map((event) => event.cleared)).toEqual([
      ...Array(2).fill(false),
      true,
      ...Array(12).fill(false),
    ]);
    expect(spins.every((event) => event.requiredSpins === 3 && event.objectIndex === 0)).toBe(true);
    // Each rotation completes at its own moment.
    expect(spins[0]!.time).toBeGreaterThanOrEqual(1000 + TWO_PI / 0.0495);
    expect(spins[0]!.time).toBeLessThan(1000 + TWO_PI / 0.0495 + 20);

    expect(judgements(events)).toMatchObject([{ result: 300, scoreGained: 300, combo: 1 }]);
    expect(game.score).toBe(3 * 100 + 12 * 1100 + 300);
    expect(spinnerState(game)).toMatchObject({ spins: 15, cleared: true, progress: 1 });
  });

  it('is not multiplied by mods', () => {
    const { game } = playSpinner(8.5 * TWO_PI, 0.03, ['HD', 'DT']);
    // 8 rotations: 3 x 100 + 5 x 1100, then a 300 at combo 0.
    expect(game.score).toBe(300 + 5500 + 300);
  });
});

describe('Auto on spinners', () => {
  it('spins clockwise at 99 % of the speed cap', () => {
    // 0.99 x 0.05 rad/ms = 0.0495 rad/ms, about 472.7 rpm.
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
    for (const input of inputs) if (input.time <= 4000) game.applyInput(input);
    game.advance(4000);
    expect(spinnerState(game).rpm).toBeCloseTo((0.0495 * 60000) / TWO_PI, 1);
    expect(spinnerState(game).angle).toBeGreaterThan(0);
    playInputs(
      game,
      inputs.filter((input) => input.time > 4000),
    );
    // 5 s at 0.0495 rad/ms is 247.5 rad, 39.4 rotations.
    expect(spinnerState(game).spins).toBe(39);
  });

  it.each([0, 5, 8, 10])('clears spinners of many lengths at OD %d', (od) => {
    const hitObjects: string[] = [];
    let time = 1000;
    for (const length of [50, 100, 134, 150, 200, 267, 300, 400, 500, 750, 1000, 2000, 5000]) {
      hitObjects.push(`256,192,${time},12,0,${time + length}`);
      time += length + 300;
    }
    const beatmap = makeMap({ od, hp: 0, hitObjects });
    const game = createGame(beatmap);
    playInputs(game, generateAutoInputs(beatmap));
    expect(game.finished).toBe(true);
    expect(game.counts.count300).toBe(hitObjects.length);
    expect(game.grade).toBe('SS');
  });
});
