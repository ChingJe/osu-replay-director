import { describe, expect, it } from 'vitest';
import { AUTO_CURSOR_DEFAULTS, normalizeAutoCursor } from '../src/auto/auto-cursor.ts';
import type { AutoCursorOptions } from '../src/auto/auto-cursor.ts';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { AUTO_SPINNER_FRAME_INTERVAL } from '../src/auto/frame-fixups.ts';
import { playInputs } from '../src/game/playback.ts';
import { createGame } from '../src/game/game.ts';
import { makeMap } from './game-helpers.ts';
import {
  moves,
  cursorAt,
  expectPerfect,
  expectWithinBounds,
  SYNTHETIC,
  STYLES,
  TUNED_STYLES,
} from './auto-cursor-checks.ts';
import { NATURAL_TUNING_DEFAULTS } from '../src/auto/natural-tuning.ts';
import { applied } from './mods.ts';

// How Auto's cursor moves: the options and what every style must do.

describe('normalizeAutoCursor', () => {
  it('fills in the defaults, with the lazer style and hybrid keys', () => {
    expect(AUTO_CURSOR_DEFAULTS).toEqual({
      style: 'lazer',
      keys: 'hybrid',
      seed: 1,
      tuning: NATURAL_TUNING_DEFAULTS,
    });
    for (const value of [undefined, null, 3, 'natural', {}]) {
      expect(normalizeAutoCursor(value)).toEqual(AUTO_CURSOR_DEFAULTS);
    }
  });

  it('keeps known styles and key styles, clamps and rounds the seed', () => {
    expect(normalizeAutoCursor({ style: 'natural', keys: 'single', seed: 0, flow: 1 })).toEqual({
      style: 'natural',
      keys: 'single',
      seed: 1,
      tuning: NATURAL_TUNING_DEFAULTS,
    });
    expect(normalizeAutoCursor({ style: 'dancer', keys: 'alternate', seed: 2.6 })).toEqual({
      style: 'dancer',
      keys: 'alternate',
      seed: 3,
      tuning: NATURAL_TUNING_DEFAULTS,
    });
    expect(normalizeAutoCursor({ keys: 'both' }).keys).toBe('hybrid');
    expect(normalizeAutoCursor({ seed: 1e12 }).seed).toBe(2 ** 31 - 1);
    expect(normalizeAutoCursor({ seed: Number.POSITIVE_INFINITY }).seed).toBe(1);
    expect(normalizeAutoCursor({ style: 'now' }).style).toBe('lazer');
  });
});

describe('Auto cursor styles (synthetic map)', () => {
  const { beatmap } = SYNTHETIC;

  it.each([...STYLES, ...TUNED_STYLES])('%j: perfect, within the bounds', (cursor) => {
    for (const travel of [true, false]) {
      const inputs = generateAutoInputs(beatmap, { cursor, travel });
      expectPerfect(beatmap, inputs);
      const measured = expectWithinBounds(beatmap, inputs, cursor);
      expect(measured.sliders).toBe(12);
      // Inputs come sorted.
      for (let i = 1; i < inputs.length; i++) {
        expect(inputs[i]!.time).toBeGreaterThanOrEqual(inputs[i - 1]!.time);
      }
    }
  });

  it('a circle during a slider is still clicked on time, as before (a documented limit)', () => {
    const map = makeMap({
      hitObjects: [
        '100,100,1000,1,0',
        '100,200,1500,2,0,L|450:200,1,350',
        '300,320,2000,1,0',
        '200,100,3200,1,0',
      ],
    });
    const results = (cursor: AutoCursorOptions) => {
      const game = createGame(map, { mods: applied('NF') });
      playInputs(game, generateAutoInputs(map, { cursor }));
      return game.objects.map((state) => state.result);
    };
    const reference = results({ style: 'lazer' });
    expect(reference[2]).toBe(300);
    for (const cursor of STYLES) {
      if (cursor.style !== 'natural') {
        expect(results(cursor)).toEqual(reference);
        continue;
      }
      // 'natural' plays them the same way (the travel to the last circle
      // differs): never worse than lazer.
      const natural = results(cursor);
      natural.forEach((result, i) => {
        expect(result as number).toBeGreaterThanOrEqual(reference[i] as number);
      });
    }
  });

  it("is 'lazer' by default", () => {
    expect(generateAutoInputs(beatmap)).toEqual(
      generateAutoInputs(beatmap, { cursor: { style: 'lazer' } }),
    );
    expect(generateAutoInputs(beatmap, { cursor: {} })).toEqual(generateAutoInputs(beatmap));
  });

  const spinners = beatmap.hitObjects.filter((object) => object.kind === 'spinner');
  const spinnerMoves = (cursor: AutoCursorOptions) =>
    moves(generateAutoInputs(beatmap, { cursor })).filter((move) =>
      spinners.some((object) => move.time >= object.time && move.time <= object.endTime),
    );

  it("'lazer' and 'dancer' play spinners the same way", () => {
    const reference = spinnerMoves({ style: 'lazer' });
    // One sample every AUTO_SPINNER_FRAME_INTERVAL ms of every spinner.
    const spun = spinners.reduce((sum, object) => sum + object.endTime - object.time, 0);
    expect(reference.length).toBeGreaterThanOrEqual(
      Math.floor(spun / AUTO_SPINNER_FRAME_INTERVAL) - spinners.length,
    );
    expect(spinnerMoves({ style: 'dancer' })).toEqual(reference);
  });

  it("'lazer' eases out on a straight line; 'dancer' bends and arrives on time", () => {
    const map = makeMap({
      hitObjects: ['100,100,1000,1,0', '400,100,2000,1,0', '400,300,3000,1,0'],
    });
    const lazer = moves(generateAutoInputs(map, { cursor: { style: 'lazer' } }));
    // The sample at 1248: u = 0.248, so u * (2 - u) of the way.
    const quarter = cursorAt(lazer, 1250);
    expect(quarter.time).toBe(1248);
    expect(quarter.x).toBeCloseTo(100 + 300 * 0.248 * 1.752, 9);
    expect(quarter.y).toBeCloseTo(100, 9);
    const dancer = moves(generateAutoInputs(map, { cursor: { style: 'dancer' } }));
    // Into the third circle the curve leaves rightwards (the way it came) before turning down.
    const early = cursorAt(dancer, 2200);
    expect(early.x).toBeGreaterThan(400.5);
    expect(cursorAt(dancer, 3000)).toMatchObject({ x: 400, y: 300 });
  });
});
