import { describe, expect, it } from 'vitest';
import type { AutoCursorOptions } from '../src/auto/auto-cursor.ts';
import { generateAutoInputs, generateAutoInputsFrom } from '../src/auto/auto.ts';
import { clearBeforeLateHeads } from '../src/auto/frame-fixups.ts';
import { NATURAL_TUNING_RANGES } from '../src/auto/natural-tuning.ts';
import type { NaturalTuning } from '../src/auto/natural-tuning.ts';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import { createGame } from '../src/game/game.ts';
import { playInputs } from '../src/game/playback.ts';
import type { GameInput } from '../src/game/types.ts';
import { processBeatmap } from '../src/objects/process.ts';
import type { HitObject, ProcessedBeatmap } from '../src/objects/types.ts';
import { createRules } from '../src/rules/create.ts';
import { osuFile } from '../../../test-support/osu-file.ts';
import { makeMap } from './game-helpers.ts';
import { applied } from './mods.ts';

// Auto on small random maps with the odd objects that break it: sliders of
// no length (stacked on circles or not), buzz sliders, kick sliders (over
// within a few ms; straight, perfect circles and zigzags), spinners, under
// every mod set. Seeded, so a failure always reproduces.

const MODS = [[], ['DT'], ['HT'], ['EZ'], ['HR'], ['EZ', 'DT'], ['HR', 'DT'], ['EZ', 'HT']];

/** A random map of 10 to 24 objects from the generator `rnd`. */
function randomMap(rnd: () => number): {
  hitObjects: string[];
  timingPoints: string[];
  difficulty: Record<string, number>;
} {
  const pick = <T>(values: readonly T[]): T => values[Math.floor(rnd() * values.length)]!;
  const beat = 60000 / pick([120, 180, 240]);
  const sv = pick([-100, -50, -200]);
  const hitObjects: string[] = [];
  const timingPoints = [`0,${beat},4,2,0,100,1,0`, `0,${sv},4,2,0,100,0,0`];
  let t = 1000;
  let [px, py] = [256, 192];
  const count = 10 + Math.floor(rnd() * 15);
  for (let k = 0; k < count; k++) {
    const time = Math.round(t);
    const kind = rnd();
    let [x, y] = [20 + Math.floor(rnd() * 470), 20 + Math.floor(rnd() * 340)];
    if (rnd() < 0.15) [x, y] = [px, py];
    if (kind < 0.1 && k > 0) {
      const d = 120 + Math.floor(rnd() * 400);
      hitObjects.push(`256,192,${time},12,0,${time + d}`);
      t += d;
    } else if (kind < 0.25) {
      // No length at all.
      hitObjects.push(`${x},${y},${time},2,0,L|${x}:${y},${1 + Math.floor(rnd() * 3)},0`);
    } else if (kind < 0.32) {
      // A kick slider: 16 times as fast, over within a few ms; straight, a
      // half circle back (a perfect circle) or a zigzag.
      const size = pick([8, 12, 16, 24]);
      const slides = pick([1, 2, 3, 6]);
      const [ax, ay] = [Math.min(505 - size, x), Math.min(370 - 2 * size, y)];
      const [path, length] = pick([
        [`L|${ax + size}:${ay}`, size],
        [`P|${ax + size}:${ay + size}|${ax}:${ay + 2 * size}`, Math.round(Math.PI * size * 0.9)],
        [
          `L|${ax + size}:${ay}|${ax}:${ay + size / 3}|${ax + size}:${ay + (2 * size) / 3}`,
          2.5 * size,
        ],
      ] as const);
      timingPoints.push(`${time},-6.25,4,2,0,100,0,0`, `${time + 1},${sv},4,2,0,100,0,0`);
      hitObjects.push(`${ax},${ay},${time},2,0,${path},${slides},${length}`);
    } else if (kind < 0.55) {
      const length = pick([5, 20, 60, 140, 250]);
      const slides = 1 + Math.floor(rnd() * 4);
      hitObjects.push(
        `${x},${y},${time},2,0,L|${Math.min(505, x + length)}:${y},${slides},${length}`,
      );
      t += (length / (140 * (100 / -sv))) * beat * slides;
    } else {
      hitObjects.push(`${x},${y},${time},1,0`);
    }
    [px, py] = [x, y];
    t += pick([beat / 4, beat / 3, beat / 2, beat, beat * 4]);
  }
  return {
    hitObjects,
    timingPoints,
    difficulty: {
      HPDrainRate: 5,
      CircleSize: pick([2, 4, 6]),
      OverallDifficulty: pick([0, 4, 8, 10]),
      ApproachRate: pick([3, 5, 8, 9.5, 10]),
    },
  };
}

/** Whether `inputs` get every object a 300 and the full combo. */
function perfect(beatmap: ProcessedBeatmap, inputs: readonly GameInput[], mods: string[]): boolean {
  const rules = createRules({ client: 'stable', mods: applied(...mods) });
  const game = createGame(beatmap, { rules });
  const events = playInputs(game, inputs);
  return (
    game.counts.count300 === beatmap.hitObjects.length &&
    game.maxCombo === beatmap.maxCombo &&
    !events.some((event) => event.type === 'comboBreak')
  );
}

describe('Auto on random maps', () => {
  it('gets all 300s with the natural cursor under every mod set wherever the game’s Auto does', () => {
    let state = 20261019;
    const rnd = (): number => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state / 0x7fffffff;
    };
    const keyStyles = ['hybrid', 'single', 'alternate'] as const;
    const failures: string[] = [];
    let runs = 0;
    let impossible = 0;
    for (let trial = 0; trial < 10; trial++) {
      const map = randomMap(rnd);
      for (const mods of MODS) {
        const rules = createRules({ client: 'stable', mods: applied(...mods) });
        const beatmap = processBeatmap(
          parseBeatmap(osuFile({ ...map, general: { StackLeniency: 0.7 } })),
          { mods: rules.mods },
        );
        const cursor: AutoCursorOptions = {
          style: 'natural',
          keys: keyStyles[runs % 3]!,
          seed: 1 + Math.floor(rnd() * 100000),
        };
        runs++;
        // Some random maps cannot be played perfectly at all (a spinner too
        // short to clear); the game's own Auto playing them is the yardstick.
        const lazer = generateAutoInputs(beatmap, {
          cursor: { style: 'lazer' },
          mods: applied(...mods),
        });
        if (!perfect(beatmap, lazer, mods)) {
          impossible++;
          continue;
        }
        const inputs = generateAutoInputs(beatmap, { cursor, mods: applied(...mods) });
        if (!perfect(beatmap, inputs, mods)) {
          failures.push(`trial ${trial} ${mods.join('') || 'NM'} ${JSON.stringify(cursor)}`);
        }
      }
    }
    expect(failures).toEqual([]);
    expect(impossible).toBeLessThan(runs / 4);
  });

  it('does so with any tuning of the natural cursor, the same every time and in part', () => {
    let state = 20261021;
    const rnd = (): number => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state / 0x7fffffff;
    };
    /** Each field at either end of its range or anywhere between. */
    const pick = ([lo, hi]: readonly [number, number]): number => {
      const u = rnd();
      return u < 0.25 ? lo : u < 0.5 ? hi : lo + (hi - lo) * rnd();
    };
    const randomTuning = (): Partial<NaturalTuning> =>
      Object.fromEntries(
        Object.entries(NATURAL_TUNING_RANGES).map(([key, range]) => [
          key,
          key === 'kindBias' ? [0, 1, 2, 3].map(() => pick(range)) : pick(range),
        ]),
      );
    const failures: string[] = [];
    let runs = 0;
    for (let trial = 0; trial < 8; trial++) {
      const map = randomMap(rnd);
      for (const mods of MODS) {
        const rules = createRules({ client: 'stable', mods: applied(...mods) });
        const beatmap = processBeatmap(
          parseBeatmap(osuFile({ ...map, general: { StackLeniency: 0.7 } })),
          { mods: rules.mods },
        );
        const cursor: AutoCursorOptions = {
          style: 'natural',
          keys: (['hybrid', 'single', 'alternate'] as const)[runs % 3]!,
          seed: 1 + Math.floor(rnd() * 100000),
          tuning: randomTuning(),
        };
        runs++;
        const lazer = generateAutoInputs(beatmap, {
          cursor: { style: 'lazer' },
          mods: applied(...mods),
        });
        if (!perfect(beatmap, lazer, mods)) continue;
        const options = { cursor, mods: applied(...mods) };
        const inputs = generateAutoInputs(beatmap, options);
        const label = `trial ${trial} ${mods.join('') || 'NM'} ${JSON.stringify(cursor)}`;
        if (!perfect(beatmap, inputs, mods)) failures.push(`not perfect: ${label}`);
        if (inputs.some((input) => input.type === 'move' && !Number.isFinite(input.x + input.y))) {
          failures.push(`not finite: ${label}`);
        }
        if (JSON.stringify(generateAutoInputs(beatmap, options)) !== JSON.stringify(inputs)) {
          failures.push(`not the same twice: ${label}`);
        }
        const objects = beatmap.hitObjects;
        const from = objects[Math.floor(rnd() * objects.length)]!.time - 50;
        const part = generateAutoInputsFrom(beatmap, options, from);
        if (JSON.stringify(part) !== JSON.stringify(inputs.filter((input) => input.time > from))) {
          failures.push(`part differs from the whole: ${label}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('leaves no frame between a short slider’s end and its late head', () => {
    // At 1601 the slider is missed from 1600 on; the 8 ms grid has a sample
    // there, and Auto presses on time at 1601.
    for (const time of [1600, 1601, 1605]) {
      const map = makeMap({
        hitObjects: ['100,100,1000,1,0', `300,300,${time},2,0,L|300:300,1,0`, '100,300,2200,1,0'],
      });
      for (const cursor of [
        { style: 'lazer' },
        ...[1, 2, 3, 4, 5].map((seed) => ({ style: 'natural', seed })),
      ] as AutoCursorOptions[]) {
        const inputs = generateAutoInputs(map, { cursor });
        expect(perfect(map, inputs, []), `${time} ${JSON.stringify(cursor)}`).toBe(true);
        const press = inputs.find((input) => input.type === 'press' && input.time >= time - 20)!;
        const between = inputs.filter(
          (input) =>
            input !== press && input.time >= Math.ceil(time) - 1 && input.time < press.time,
        );
        expect(between, `${time} ${JSON.stringify(cursor)}`).toEqual([]);
      }
    }
  });

  it('keeps the other key’s release out of that gap too', () => {
    // A circle held across a zero-length slider's end: under DT its key
    // goes up 0.2 ms before the slider's head is due.
    const map = makeMap({
      hitObjects: [
        '100,100,1000,1,0',
        '200,100,5700,1,0',
        '200,108,5768,2,0,L|200:108,1,0',
        '400,300,6400,1,0',
      ],
    });
    for (let seed = 1; seed <= 40; seed++) {
      for (const mods of [[], ['DT'], ['HT']]) {
        const inputs = generateAutoInputs(map, {
          cursor: { style: 'natural', seed },
          mods: applied(...mods),
        });
        expect(perfect(map, inputs, mods), `seed ${seed} ${mods.join('')}`).toBe(true);
      }
    }
  });

  describe('clearing the gap before a late slider head', () => {
    type Entry = Parameters<typeof clearBeforeLateHeads>[0][number];
    const slider = (endTime: number): HitObject => ({ kind: 'slider', endTime }) as HitObject;
    const circle = { kind: 'circle' } as HitObject;
    let order = 0;
    const entry = (objectIndex: number, input: GameInput): Entry => ({
      input,
      objectIndex,
      order: order++,
    });
    const move = (objectIndex: number, time: number): Entry =>
      entry(objectIndex, { type: 'move', time, x: 0, y: 0 });
    const key = (
      objectIndex: number,
      type: 'press' | 'release',
      time: number,
      source = 'K1',
    ): Entry => entry(objectIndex, { type, time, source });
    const shown = (entries: Entry[]): string[] =>
      entries.map(({ input }) => `${input.type}@${input.time}`);

    it('clears every gap, with several samples in each', () => {
      // Missed from 999 and 1099; the heads are pressed at 1000 and 1100.
      // The samples come first, as Auto generates them.
      const entries = [
        move(0, 999.2),
        move(0, 999.6),
        move(1, 1099.5),
        key(0, 'press', 1000),
        key(0, 'release', 1050),
        key(1, 'press', 1100),
        key(1, 'release', 1150),
      ];
      clearBeforeLateHeads(entries, [slider(1000), slider(1100)]);
      expect(shown(entries)).toEqual(['press@1000', 'release@1050', 'press@1100', 'release@1150']);
    });

    it('moves a release out of every gap overlapping its own', () => {
      // Missed from 999 (pressed at 1003) and from 1001 (pressed at 1004).
      const entries = [
        key(0, 'press', 990, 'K2'),
        key(1, 'press', 1003, 'K1'),
        key(0, 'release', 1003.5, 'K2'),
        key(2, 'press', 1004, 'K2'),
      ];
      clearBeforeLateHeads(entries, [slider(500), slider(1000), slider(1002)]);
      const release = entries.find(({ input }) => input.type === 'release')!;
      expect(release.input.time).toBe(998.5);
    });

    it('moves a release out of a gap that only touches the one before it', () => {
      // Missed from 999 (pressed at 1001) and from 1001 (pressed at 1003):
      // half a millisecond before the second gap is inside the first.
      const entries = [
        key(0, 'press', 990, 'K2'),
        key(1, 'press', 1001, 'K1'),
        key(0, 'release', 1002, 'K2'),
        key(2, 'press', 1003, 'K2'),
      ];
      clearBeforeLateHeads(entries, [slider(500), slider(1000), slider(1002)]);
      const release = entries.find(({ input }) => input.type === 'release')!;
      expect(release.input.time).toBe(998.5);
    });

    it('keeps a release after its press when that press ends the gap before', () => {
      // Missed from 999 (pressed at 1001.7, by the release's own key) and
      // from 1002 (pressed at 1004): the release fits between the two gaps.
      const entries = [
        key(1, 'press', 1001.7, 'K1'),
        key(1, 'release', 1003, 'K1'),
        key(2, 'press', 1004, 'K2'),
      ];
      clearBeforeLateHeads(entries, [circle, slider(1000), slider(1003)]);
      const release = entries.find(({ input }) => input.type === 'release')!;
      expect(release.input.time).toBeCloseTo(1001.85);
    });

    it('moves a release out of the gap but never to or before its own press', () => {
      // The other key went down at 998.8 and comes up inside the gap.
      const entries = [
        key(0, 'press', 998.8, 'K2'),
        key(0, 'release', 999.3, 'K2'),
        key(1, 'press', 990, 'K1'),
        key(1, 'release', 999.9, 'K1'),
        key(2, 'press', 1000, 'K1'),
      ];
      clearBeforeLateHeads(entries, [circle, circle, slider(1000)]);
      const times = Object.fromEntries(
        entries.map(({ input }) => [
          `${input.type}${'source' in input ? input.source : ''}`,
          input.time,
        ]),
      );
      expect(times.releaseK1).toBe(998.5);
      expect(times.releaseK2).toBeGreaterThan(998.8);
      expect(times.releaseK2).toBeLessThan(999);
    });
  });
});
