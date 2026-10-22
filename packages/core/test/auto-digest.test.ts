/**
 * Full-precision safety net for Auto: for each cursor style, natural preset and key style, on
 * two small maps, a hash of every input Auto generates (time, position, key and kind, written
 * exactly) must match the stored one. The golden-path test next to this one stores a readable
 * sample of the natural cursor's path; this one catches any change at all, however small or
 * wherever it is, so that refactoring Auto or the natural cursor cannot alter their output by
 * accident.
 *
 * When the output is changed on purpose, regenerate the digests (and look at the golden-path
 * test's diff to see what changed):
 *
 *   ORD_UPDATE_NATURAL_GOLDEN=1 npx vitest run packages/core/test/auto-digest.test.ts
 *   npx prettier --write packages/core/test/fixtures/auto-digest.json
 */

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { AutoCursorOptions } from '../src/auto/auto-cursor.ts';
import { AUTO_KEY_STYLES } from '../src/auto/auto-cursor.ts';
import { generateAutoInputs } from '../src/auto/auto.ts';
import type { AutoOptions } from '../src/auto/auto.ts';
import { NATURAL_PRESETS, NATURAL_PRESET_IDS } from '../src/auto/natural-presets.ts';
import type { GameInput } from '../src/game/types.ts';
import type { ProcessedBeatmap } from '../src/objects/types.ts';
import { makeMap } from './game-helpers.ts';
import { applied } from './mods.ts';

const FIXTURE = fileURLToPath(new URL('./fixtures/auto-digest.json', import.meta.url));
const UPDATE = process.env.ORD_UPDATE_NATURAL_GOLDEN === '1';

const MAPS: Record<string, ProcessedBeatmap> = {
  /** Circles, a jump, a stack, a short stream, two sliders and a spinner. */
  compact: makeMap({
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
  }),
  /**
   * Waits of 2 s, a break, a circle during a long slider, short sliders (one with repeats), a
   * stream and a spinner. At 0.28 px/ms a slider lasts its length / 0.28 ms.
   */
  varied: makeMap({
    events: ['2,7600,11000'],
    hitObjects: [
      '100,100,1000,1,0',
      '300,120,1300,1,0',
      '300,250,1600,2,0,L|360:250,1,60',
      '150,300,2000,1,0',
      // 2 s without objects.
      '60,60,4000,6,0,B|200:40|300:200|450:180,1,560',
      // During the slider above (4000 to 6000).
      '400,320,5000,1,0',
      '320,80,6500,1,0',
      '350,95,6625,1,0',
      '380,110,6750,1,0',
      '410,125,6875,1,0',
      // The break, 7600 to 11000.
      '200,250,11200,5,0',
      '256,192,11500,12,0,13000',
      // 2 s without objects.
      '100,320,15000,1,0',
      '200,300,15200,2,0,L|240:300,3,40',
      '450,60,16500,1,0',
    ],
  }),
};

/** The cursor options of each case, by name. */
const CURSORS: Record<string, AutoCursorOptions> = {
  lazer: { style: 'lazer' },
  dancer: { style: 'dancer' },
  ...Object.fromEntries(
    NATURAL_PRESET_IDS.map((preset) => [
      `natural-${preset}`,
      { style: 'natural', tuning: NATURAL_PRESETS[preset] },
    ]),
  ),
  ...Object.fromEntries(
    AUTO_KEY_STYLES.map((keys, i) => [
      `natural-keys-${keys}`,
      { style: 'natural', keys, seed: 7 + i },
    ]),
  ),
};

/** Every case: each cursor on each map, and the natural cursor's default under DT. */
function cases(): Record<string, { map: ProcessedBeatmap; options: AutoOptions }> {
  const result: Record<string, { map: ProcessedBeatmap; options: AutoOptions }> = {};
  for (const [mapName, map] of Object.entries(MAPS)) {
    for (const [cursorName, cursor] of Object.entries(CURSORS)) {
      result[`${mapName}/${cursorName}`] = { map, options: { cursor } };
    }
  }
  result['varied/natural-dt'] = {
    map: MAPS.varied!,
    options: { cursor: { style: 'natural' }, mods: applied('DT') },
  };
  return result;
}

/** One line per input, numbers written exactly (`String` round-trips a double). */
function line(input: GameInput): string {
  return input.type === 'move'
    ? `move ${input.time} ${input.x} ${input.y}`
    : `${input.type} ${input.time} ${input.source}`;
}

interface Digest {
  readonly inputs: number;
  readonly sha256: string;
}

function digest(inputs: readonly GameInput[]): Digest {
  const hash = createHash('sha256');
  for (const input of inputs) hash.update(`${line(input)}\n`);
  return { inputs: inputs.length, sha256: hash.digest('hex') };
}

describe("Auto's inputs: full-precision digests", () => {
  const actual = Object.fromEntries(
    Object.entries(cases()).map(([name, { map, options }]) => [
      name,
      digest(generateAutoInputs(map, options)),
    ]),
  );
  if (UPDATE) writeFileSync(FIXTURE, `${JSON.stringify(actual)}\n`);
  const stored = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Record<string, Digest>;

  it('has a stored digest for every case, and no other', () => {
    expect(Object.keys(stored).sort()).toEqual(Object.keys(actual).sort());
  });

  it.each(Object.keys(actual))('reproduces the stored inputs exactly (%s)', (name) => {
    expect(actual[name]).toEqual(stored[name]);
  });
});
