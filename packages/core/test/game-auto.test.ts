import { beforeAll, describe, expect, it } from 'vitest';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { beatmapEndTime, playInputs } from '../src/game/playback.ts';
import { createGame } from '../src/game/game.ts';
import type { GameEvent } from '../src/game/types.ts';
import { processBeatmap } from '../src/objects/process.ts';
import type { ProcessedBeatmap } from '../src/objects/types.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { readZipTextEntries } from './zip-reader.ts';
import { makeMap, perturbInputs, playWithAdvances, stableScoring } from './game-helpers.ts';
import { applied } from './mods.ts';

/** Acronyms of the mods the application offers so far. */
type Mod = 'NF' | 'HD' | 'DT';

// Max combo reported by rosu-pp-js for each difficulty.
const DIFFICULTIES: [string, number][] = [
  ['Normal', 656],
  ["MapperA's Hard", 985],
  ["MapperB's Insane", 1242],
  ["MapperD's Special", 1658],
  ["MapperC's DiffC", 1714],
  ['DiffD', 1925],
];

describeWithLocalData(
  'Auto on local real map (local data)',
  [LOCAL_FILES.realMapOsz],
  () => {
    const byVersion = new Map<string, ProcessedBeatmap>();

    beforeAll(async () => {
      const files = await readZipTextEntries(localPath(LOCAL_FILES.realMapOsz), (name) =>
        name.endsWith('.osu'),
      );
      for (const text of files.values()) {
        const parsed = parseBeatmap(text);
        byVersion.set(parsed.metadata.version, processBeatmap(parsed));
      }
    });

    function runAuto(version: string, mods: Mod[] = []) {
      const beatmap = byVersion.get(version)!;
      const game = createGame(beatmap, { mods: applied(...mods) });
      const events = playInputs(game, generateAutoInputs(beatmap));
      return { beatmap, game, events };
    }

    it.each([
      ['Normal', 3],
      ["MapperA's Hard", 4],
      ["MapperB's Insane", 4],
      ["MapperD's Special", 4],
      ["MapperC's DiffC", 5],
      ['DiffD', 5],
    ])('%s has difficulty multiplier %d', (version, multiplier) => {
      expect(stableScoring(createGame(byVersion.get(version)!)).difficultyMultiplier).toBe(
        multiplier,
      );
    });

    it('finds all six difficulties', () => {
      expect([...byVersion.keys()].sort()).toEqual(DIFFICULTIES.map(([name]) => name).sort());
    });

    it.each(DIFFICULTIES)('%s: all 300s, SS, full combo %d', (version, maxCombo) => {
      const { beatmap, game, events } = runAuto(version);
      expect(beatmap.maxCombo).toBe(maxCombo);

      expect(game.failed).toBe(false);
      expect(game.finished).toBe(true);
      expect(game.counts).toEqual({
        count300: beatmap.hitObjects.length,
        count100: 0,
        count50: 0,
        countMiss: 0,
      });
      expect(game.accuracy).toBe(1);
      expect(game.grade).toBe('SS');
      expect(game.maxCombo).toBe(maxCombo);
      expect(game.combo).toBe(maxCombo);
      expect(game.health).toBeGreaterThan(0);

      const types = new Set(events.map((event) => event.type));
      expect(types.has('comboBreak')).toBe(false);
      expect(types.has('failed')).toBe(false);
      expect(types.has('shake')).toBe(false);
      expect(events.at(-1)!.type).toBe('completed');
      expect(events.filter((event) => event.type === 'sliderPoint' && !event.hit)).toEqual([]);
      for (const state of game.objects) expect(state.result).toBe(300);

      // Events come out in time order.
      for (let i = 1; i < events.length; i++) {
        expect(events[i]!.time).toBeGreaterThanOrEqual(events[i - 1]!.time);
      }
      // The score is the sum of what the events report.
      const gained = (event: GameEvent): number => ('scoreGained' in event ? event.scoreGained : 0);
      expect(events.reduce((sum, event) => sum + gained(event), 0)).toBe(game.score);
    });

    it.each(DIFFICULTIES)('%s: the result does not depend on the advance cadence', (version) => {
      const beatmap = byVersion.get(version)!;
      const inputs = generateAutoInputs(beatmap);
      const reference = createGame(beatmap);
      playInputs(reference, inputs);

      // The same inputs with an `advance` every 16.67 ms in between.
      const game = createGame(beatmap);
      let frame = (inputs[0]?.time ?? 0) - 1000;
      for (const input of inputs) {
        for (; frame < input.time; frame += 1000 / 60) game.advance(frame);
        game.applyInput(input);
      }
      game.endInput();
      game.advance(reference.time);
      // Single inputs make a frame each, so a final release may come after
      // the frame that completes the play (and be ignored) where the
      // reference frame applied it first: the held keys may differ.
      expect({ ...game.snapshot(), held: null }).toEqual({ ...reference.snapshot(), held: null });
    });

    it.each(DIFFICULTIES)(
      '%s: sloppy inputs give the same events and state at any advance cadence',
      (version) => {
        const beatmap = byVersion.get(version)!;
        const end = beatmapEndTime(beatmap);
        for (const mods of [['NF'], []] as Mod[][]) {
          for (const seed of [1, 2]) {
            const inputs = perturbInputs(generateAutoInputs(beatmap), seed);
            const reference = createGame(beatmap, { mods: applied(...mods) });
            const referenceEvents = playWithAdvances(reference, inputs, end, null);
            if (mods.includes('NF')) {
              // The perturbation really produces a mixed bag of results.
              expect(reference.finished).toBe(true);
              expect(reference.counts.countMiss).toBeGreaterThan(0);
              expect(reference.counts.count100).toBeGreaterThan(0);
              expect(reference.counts.count300).toBeGreaterThan(0);
            }
            for (const advanceSeed of [10, 11]) {
              const game = createGame(beatmap, { mods: applied(...mods) });
              const events = playWithAdvances(game, inputs, end, advanceSeed);
              expect(events).toEqual(referenceEvents);
              expect(game.snapshot()).toEqual(reference.snapshot());
            }
          }
        }
      },
    );

    it.each(DIFFICULTIES)('%s: mods multiply the score and change nothing else', (version) => {
      const plain = runAuto(version).game;
      const combos: Mod[][] = [['HD'], ['DT'], ['NF'], ['HD', 'DT'], ['NF', 'HD', 'DT']];
      for (const mods of combos) {
        const { game, beatmap } = runAuto(version, mods);
        const multiplier = mods.reduce(
          (product, mod) => product * { NF: 0.5, HD: 1.06, DT: 1.12 }[mod],
          1,
        );
        expect(stableScoring(game).modMultiplier).toBeCloseTo(multiplier, 12);
        expect(game.clockRate).toBe(mods.includes('DT') ? 1.5 : 1);
        expect(game.finished).toBe(true);
        expect(game.accuracy).toBe(1);
        expect(game.maxCombo).toBe(beatmap.maxCombo);
        expect(game.grade).toBe(mods.includes('HD') ? 'SSH' : 'SS');
        expect(game.health).toBe(plain.health);
        if (multiplier > 1) expect(game.score).toBeGreaterThan(plain.score);
        else expect(game.score).toBeLessThan(plain.score);
      }
    });

    it.each(DIFFICULTIES)('%s: doing nothing fails, or misses everything with NF', (version) => {
      const beatmap = byVersion.get(version)!;
      const end = beatmap.hitObjects.at(-1)!.endTime + 1000;

      // Without any frame, everything happens at its own time.
      const game = createGame(beatmap);
      const events = game.endInput(end);
      expect(game.failed).toBe(true);
      expect(game.finished).toBe(false);
      expect(game.health).toBe(0);
      const failed = events.findIndex((event) => event.type === 'failed');
      expect(game.time).toBe(events[failed]!.time);
      expect(game.time).toBeLessThan(end);
      // During the fail animation only misses follow.
      expect(
        events.slice(failed + 1).every((event) => event.type !== 'judgement' || event.result === 0),
      ).toBe(true);
      expect(game.advance(end + 1000)).toEqual([]);

      const noFail = createGame(beatmap, { mods: applied('NF') });
      const noFailEvents = noFail.endInput(end);
      expect(noFail.failed).toBe(false);
      expect(noFail.finished).toBe(true);
      expect(noFail.counts).toEqual({
        count300: 0,
        count100: 0,
        count50: 0,
        countMiss: beatmap.hitObjects.length,
      });
      expect(noFail.score).toBe(0);
      expect(noFail.maxCombo).toBe(0);
      expect(noFail.accuracy).toBe(0);
      expect(noFail.grade).toBe('D');
      expect(noFail.health).toBe(0);
      expect(noFailEvents.at(-1)!.type).toBe('completed');
    });
  },
);

describe('generateAutoInputs', () => {
  it('returns nothing for a beatmap without objects', () => {
    const beatmap = processBeatmap(parseBeatmap('osu file format v14\n[HitObjects]\n'));
    expect(generateAutoInputs(beatmap)).toEqual([]);
    const game = createGame(beatmap);
    expect(game.advance(0)).toEqual([{ type: 'completed', time: 0 }]);
    expect(game.finished).toBe(true);
  });
});

describe('cadence independence with sloppy inputs (synthetic map)', () => {
  // Circles, sliders with ticks and repeats, a short slider and spinners.
  const hitObjects: string[] = [];
  let time = 1000;
  for (let i = 0; i < 12; i++) {
    hitObjects.push(`${60 + i * 30},${100 + (i % 3) * 40},${time},1,0`);
    time += 250;
    hitObjects.push(`100,${60 + i * 20},${time},2,0,L|450:${60 + i * 20},${1 + (i % 3)},350`);
    time += 1250 * (1 + (i % 3)) + 250;
    hitObjects.push(`300,300,${time},2,0,L|328:300,1,28`);
    time += 300;
    hitObjects.push(`256,192,${time},12,0,${time + 900 + i * 100}`);
    time += 1300 + i * 100;
  }
  const beatmap = makeMap({ hp: 3, hitObjects });
  const end = beatmapEndTime(beatmap);

  it('Auto plays it perfectly', () => {
    const game = createGame(beatmap);
    playInputs(game, generateAutoInputs(beatmap));
    expect(game.counts.count300).toBe(hitObjects.length);
    expect(game.maxCombo).toBe(beatmap.maxCombo);
  });

  it.each([1, 2, 3, 4, 5, 6])('seed %d: same events and state at any cadence', (seed) => {
    const inputs = perturbInputs(generateAutoInputs(beatmap), seed);
    for (const mods of [['NF'], []] as Mod[][]) {
      const reference = createGame(beatmap, { mods: applied(...mods) });
      const referenceEvents = playWithAdvances(reference, inputs, end, null);
      for (const advanceSeed of [20, 21, 22]) {
        const game = createGame(beatmap, { mods: applied(...mods) });
        expect(playWithAdvances(game, inputs, end, advanceSeed)).toEqual(referenceEvents);
        expect(game.snapshot()).toEqual(reference.snapshot());
      }
      // Stepping a millisecond at a time as well.
      const stepped = createGame(beatmap, { mods: applied(...mods) });
      const steppedEvents: GameEvent[] = [];
      let clock = inputs[0]!.time;
      for (const input of inputs) {
        for (; clock < input.time; clock += 1) steppedEvents.push(...stepped.advance(clock));
        steppedEvents.push(...stepped.applyInput(input));
      }
      steppedEvents.push(...stepped.endInput());
      steppedEvents.push(...stepped.advance(end));
      expect(steppedEvents).toEqual(referenceEvents);
      expect(stepped.snapshot()).toEqual(reference.snapshot());
    }
  });
});
