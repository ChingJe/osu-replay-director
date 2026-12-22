import { describe, expect, it } from 'vitest';
import { AUTO_CURSOR_STYLES } from '../src/auto/auto-cursor.ts';
import type { AutoCursorOptions } from '../src/auto/auto-cursor.ts';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import { clockRate } from '../src/mods.ts';
import type { AppliedMod } from '../src/mods.ts';
import { processBeatmap } from '../src/objects/process.ts';
import { createRules } from '../src/rules/create.ts';
import { osuFile } from '../../../test-support/osu-file.ts';
import { expectPerfect } from './auto-cursor-checks.ts';

// Auto with the mods the application lets it play with (EZ, HT, NF, HR, HD,
// DT, NC, FL; DT and NC from 1.01 to 2.00 times, HT from 0.50 to 0.99) gets
// every object a 300 and the full combo, with every cursor style, judged by
// stable's rules, which Auto plays by.

/**
 * A synthetic map that is hard at speed: a 1/4 stream at 180 BPM, jumps
 * across the playfield, sliders with ticks and repeats, a short kick slider,
 * a stack, and a spinner. OD 9 and AR 9.5, so that HR and DT leave little
 * room.
 */
const MAP = osuFile({
  general: { StackLeniency: 0.7 },
  difficulty: {
    HPDrainRate: 6,
    CircleSize: 4.5,
    OverallDifficulty: 9,
    ApproachRate: 9.5,
    SliderMultiplier: 1.8,
    SliderTickRate: 2,
  },
  timingPoints: ['0,333.333333333333,4,2,0,100,1,0'],
  hitObjects: [
    // A stream of eight 1/4 notes.
    ...Array.from(
      { length: 8 },
      (_, k) =>
        `${120 + k * 30},${200 - (k % 2) * 20},${1000 + Math.round(k * 83.333)},${k === 0 ? 5 : 1},0`,
    ),
    // Jumps on 1/2.
    '40,40,1833,5,0',
    '470,340,2000,1,0',
    '40,340,2167,1,0',
    '470,40,2333,1,0',
    // A slider with two repeats and ticks, then one across the playfield.
    '100,192,2667,6,0,L|300:192,3,200',
    '420,100,4667,2,0,B|300:20|160:120|60:320,1,400',
    // A kick slider and a stack of three.
    '256,300,6000,2,0,L|276:300,1,20',
    '256,192,6333,5,0',
    '256,192,6500,1,0',
    '256,192,6667,1,0',
    // A spinner of a second and a half.
    '256,192,7000,12,0,8500',
    '200,100,9000,5,0',
  ],
});

/** The mods to check: each on its own, the speeds at their ends and defaults, and combinations. */
const MOD_SETS: readonly (readonly AppliedMod[])[] = [
  [],
  [{ acronym: 'EZ' }],
  [{ acronym: 'HR' }],
  [{ acronym: 'NF' }],
  [{ acronym: 'HD' }, { acronym: 'FL' }],
  [{ acronym: 'DT' }],
  [{ acronym: 'DT', settings: { speed_change: 1.01 } }],
  [{ acronym: 'DT', settings: { speed_change: 2 } }],
  [{ acronym: 'NC' }],
  [{ acronym: 'NC', settings: { speed_change: 1.25 } }],
  [{ acronym: 'HT' }],
  [{ acronym: 'HT', settings: { speed_change: 0.5 } }],
  [{ acronym: 'HT', settings: { speed_change: 0.99 } }],
  [{ acronym: 'HD' }, { acronym: 'HR' }, { acronym: 'DT', settings: { speed_change: 2 } }],
  [{ acronym: 'EZ' }, { acronym: 'HT', settings: { speed_change: 0.5 } }],
  [{ acronym: 'NF' }, { acronym: 'EZ' }, { acronym: 'NC', settings: { speed_change: 1.75 } }],
];

const label = (mods: readonly AppliedMod[]): string =>
  mods.length === 0
    ? 'no mods'
    : mods
        .map((mod) =>
          mod.settings?.speed_change === undefined
            ? mod.acronym
            : `${mod.acronym} ${mod.settings.speed_change}×`,
        )
        .join(' ');

const CURSORS: readonly AutoCursorOptions[] = [
  ...AUTO_CURSOR_STYLES.map((style) => ({ style })),
  // The natural cursor's other key styles and another seed.
  { style: 'natural', keys: 'single', seed: 7 },
  { style: 'natural', keys: 'alternate', seed: 12345 },
];

describe('Auto with mods and speeds', () => {
  for (const mods of MOD_SETS) {
    it(`gets all 300s and the full combo with ${label(mods)}`, () => {
      const rules = createRules({ client: 'stable', mods });
      const beatmap = processBeatmap(parseBeatmap(MAP, rules.client), { mods: rules.mods });
      for (const cursor of CURSORS) {
        const inputs = generateAutoInputs(beatmap, { cursor, mods: rules.mods });
        expectPerfect(beatmap, inputs, { rules });
      }
    });
  }

  it('plays at the speed the mods give: the natural cursor’s human timings are in real time', () => {
    const fast: AppliedMod[] = [{ acronym: 'DT', settings: { speed_change: 2 } }];
    expect(clockRate(fast)).toBe(2);
    const beatmap = processBeatmap(parseBeatmap(MAP, 'stable'), { mods: fast });
    const cursor: AutoCursorOptions = { style: 'natural' };
    const first = (inputs: ReturnType<typeof generateAutoInputs>): number => inputs[0]!.time;
    // The cursor sets off a fixed real time before the first object: twice as long in
    // beatmap time at twice the speed.
    const lead = 1000 - first(generateAutoInputs(beatmap, { cursor }));
    const leadFast = 1000 - first(generateAutoInputs(beatmap, { cursor, mods: fast }));
    expect(leadFast / lead).toBeCloseTo(2, 1);
  });
});
