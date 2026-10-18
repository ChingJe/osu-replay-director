/**
 * Golden-path check of Auto's 'natural' cursor: a small fixed map and fixed
 * options must keep producing the stored path. The other natural-cursor
 * tests check properties (follows sliders, stays in bounds, ...); this one
 * catches any change of output at all, so that refactoring `game/natural/*`
 * cannot alter the motion by accident.
 *
 * When the motion is changed on purpose, regenerate the fixture and review
 * the diff:
 *
 *   ORD_UPDATE_NATURAL_GOLDEN=1 npx vitest run packages/core/test/natural-golden.test.ts
 *   npx prettier --write packages/core/test/fixtures/natural-golden.json
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { AutoCursorOptions } from '../src/game/auto-cursor.ts';
import { generateAutoInputs } from '../src/game/auto.ts';
import type { GameInput } from '../src/game/types.ts';
import { makeMap } from './game-helpers.ts';

const FIXTURE = fileURLToPath(new URL('./fixtures/natural-golden.json', import.meta.url));
const UPDATE = process.env.ORD_UPDATE_NATURAL_GOLDEN === '1';
/** Positions are stored to a thousandth of a pixel; allow for that rounding. */
const TOLERANCE = 0.002;
/** Every this many cursor moves one is stored, plus the last. */
const MOVE_STRIDE = 8;

/** Circles, a jump, a stack, a short stream, two sliders and a spinner. */
const BEATMAP = makeMap({
  hitObjects: [
    '80,80,1000,1,0',
    '420,90,1400,1,0',
    '250,300,1700,1,0',
    '100,200,2000,2,0,L|380:240,1,280',
    '200,200,3400,1,0',
    '200,200,3650,1,0',
    '200,200,3900,1,0',
    '120,100,4400,1,0',
    '160,110,4500,1,0',
    '200,120,4600,1,0',
    '240,130,4700,1,0',
    '300,320,5100,2,0,P|360:260|420:320,2,140',
    '256,192,6800,12,0,8000',
    '400,300,8400,1,0',
  ],
});

const CASES: Record<string, AutoCursorOptions> = {
  defaults: { style: 'natural' },
  custom: {
    style: 'natural',
    seed: 7,
    flow: 0.8,
    arrival: 0.4,
    scatter: 0.7,
    bow: 0.65,
    follow: 0.3,
    drift: 0.8,
    wander: 0.9,
  },
};

type Sample = [time: number, x: number, y: number] | [time: number, action: string];

const round = (value: number): number => Math.round(value * 1000) / 1000;

function samples(inputs: readonly GameInput[]): Sample[] {
  const result: Sample[] = [];
  let moveCount = 0;
  inputs.forEach((input, i) => {
    if (input.type !== 'move') {
      result.push([round(input.time), `${input.type}:${input.source}`]);
      return;
    }
    if (moveCount++ % MOVE_STRIDE === 0 || i === inputs.length - 1) {
      result.push([round(input.time), round(input.x), round(input.y)]);
    }
  });
  return result;
}

interface Golden {
  inputCount: Record<string, number>;
  samples: Record<string, Sample[]>;
}

function current(): Golden {
  const golden: Golden = { inputCount: {}, samples: {} };
  for (const [name, cursor] of Object.entries(CASES)) {
    const inputs = generateAutoInputs(BEATMAP, { cursor });
    golden.inputCount[name] = inputs.length;
    golden.samples[name] = samples(inputs);
  }
  return golden;
}

describe("Auto cursor 'natural': golden path", () => {
  const actual = current();
  if (UPDATE) writeFileSync(FIXTURE, `${JSON.stringify(actual)}\n`);
  const stored = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Golden;

  it.each(Object.keys(CASES))('reproduces the stored path (%s)', (name) => {
    expect(actual.inputCount[name]).toBe(stored.inputCount[name]);
    const got = actual.samples[name]!;
    const want = stored.samples[name]!;
    expect(got.length).toBe(want.length);
    got.forEach((sample, i) => {
      const expected = want[i]!;
      const where = `${name} sample ${i}`;
      expect(sample.length, where).toBe(expected.length);
      expect(sample[0], where).toBeCloseTo(expected[0], 3);
      if (sample.length === 2) {
        expect(sample[1], where).toBe(expected[1]);
      } else {
        expect(Math.abs((sample[1] as number) - (expected[1] as number)), where).toBeLessThan(
          TOLERANCE,
        );
        expect(Math.abs((sample[2] as number) - (expected[2] as number)), where).toBeLessThan(
          TOLERANCE,
        );
      }
    });
  });
});
