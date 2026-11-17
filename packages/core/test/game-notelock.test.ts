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
import {
  click,
  judgements,
  makeGame,
  makeMap,
  ofType,
  perturbInputs,
  playWithAdvances,
} from './game-helpers.ts';
import type { MapOptions } from './game-helpers.ts';
import { applied } from './mods.ts';

/** Acronyms of the mods the application offers so far. */
type Mod = 'NF' | 'HD' | 'DT';

// With the defaults of `makeMap`: radius 36.48, preempt 600, hit windows 32 / 76 / 120.

const NF = { mods: applied('NF') } as const;

/** Where `circlesAt` puts circle `i`: a grid, five per row, far enough apart not to overlap. */
const xOf = (i: number): number => 60 + (i % 5) * 90;
const yOf = (i: number): number => 60 + Math.floor(i / 5) * 90;

/** Circles apart from each other, one per given time. */
function circlesAt(...times: number[]): MapOptions {
  return { hitObjects: times.map((time, i) => `${xOf(i)},${yOf(i)},${time},1,0`) };
}

describe('notelock', () => {
  it('shakes a later circle while an earlier one is unjudged, even at the earlier time', () => {
    const game = makeGame(circlesAt(1000, 1100), NF);
    expect(click(game, 1000, xOf(1), yOf(1))).toEqual([
      { type: 'shake', time: 1000, objectIndex: 1, reason: 'notelock' },
    ]);
    expect(game.objects[0]!.result).toBeNull();
    expect(game.objects[1]!.result).toBeNull();
    // Both can still be hit in order afterwards.
    expect(judgements(click(game, 1000, xOf(0), yOf(0)))).toMatchObject([
      { objectIndex: 0, result: 300, combo: 1 },
    ]);
    expect(judgements(click(game, 1100, xOf(1), yOf(1)))).toMatchObject([
      { objectIndex: 1, result: 300, combo: 2 },
    ]);
  });

  it('never shakes a slider head, locked or too early, and the click is still used up', () => {
    // A circle at 1000 and a slider at 1100 whose head is clicked at 1000 (locked), and a
    // slider head at 3000 clicked 500 ms early.
    const game = makeGame(
      {
        hitObjects: [
          '60,60,1000,1,0',
          '150,60,1100,2,0,L|250:60,1,100',
          '60,300,3000,2,0,L|160:300,1,100',
        ],
      },
      NF,
    );
    expect(ofType(click(game, 1000, 150, 60), 'shake')).toEqual([]);
    expect(game.objects[1]!.result).toBeNull();
    expect(ofType(click(game, 2500, 60, 300), 'shake')).toEqual([]);
    // A circle still shakes.
    const circles = makeGame(circlesAt(1000, 1100), NF);
    expect(ofType(click(circles, 1000, xOf(1), yOf(1)), 'shake')).toHaveLength(1);
  });

  it('does not lock objects less than 3 ms apart behind each other', () => {
    // P at 900, then A at 1000 and B at 1003 and C at 1004, apart from each other.
    const map = {
      hitObjects: ['200,300,900,1,0', '100,100,1000,1,0', '300,100,1003,1,0', '400,300,1004,1,0'],
    };
    const game = makeGame(map, NF);
    click(game, 900, 200, 300);
    // A is unjudged, but B starts no more than 3 ms after A ends.
    expect(judgements(click(game, 1000, 300, 100))).toMatchObject([
      { objectIndex: 2, result: 300 },
    ]);
    // C starts 4 ms after A: locked.
    expect(click(game, 1000, 400, 300)).toEqual([
      { type: 'shake', time: 1000, objectIndex: 3, reason: 'notelock' },
    ]);
  });

  it('locks a later circle from the moment it starts to appear', () => {
    // A at 1000; B at 1300 starts to fade in at 1300 - preempt = 700. While
    // A is unjudged, a click on B shakes it once it is visible, not before.
    const before = makeGame(circlesAt(1000, 1300), NF);
    expect(click(before, 699, xOf(1), yOf(1))).toEqual([]);
    const game = makeGame(circlesAt(1000, 1300), NF);
    expect(click(game, 700, xOf(1), yOf(1))).toEqual([
      { type: 'shake', time: 700, objectIndex: 1, reason: 'notelock' },
    ]);
    expect(game.objects[0]!.result).toBeNull();
    expect(game.objects[1]!.result).toBeNull();
  });

  it('exactly 400 ms early shakes, 399 ms early is a miss', () => {
    // A at 1000, B at 1500 (visible from 900). At 1100 B is exactly 400 ms early.
    const game = makeGame(circlesAt(1000, 1500), NF);
    click(game, 1000, xOf(0), yOf(0));
    expect(click(game, 1100, xOf(1), yOf(1))).toEqual([
      { type: 'shake', time: 1100, objectIndex: 1, reason: 'early' },
    ]);
    expect(game.objects[1]!.result).toBeNull();
    expect(judgements(click(game, 1101, xOf(1), yOf(1)))).toMatchObject([
      { objectIndex: 1, result: 0, time: 1101 },
    ]);
  });

  it('never shakes an object that is already judged, even in an unsorted beatmap', () => {
    // processBeatmap sorts objects by time; build an unsorted one by hand to
    // check the guard: X at 1000 comes first, Y at 500 second.
    const sorted = makeMap(circlesAt(500, 1000));
    const [early, late] = sorted.hitObjects;
    const unsorted: ProcessedBeatmap = {
      ...sorted,
      hitObjects: [
        { ...late!, index: 0 },
        { ...early!, index: 1 },
      ],
    };
    const game = createGame(unsorted, NF);
    // Y is missed from 500 + 121 (the 50 window of 120 ms and one more): a
    // frame after that misses it while X is still unjudged.
    const frame = { time: 700, position: { x: 0, y: 0 }, keys: [] };
    expect(judgements(game.applyFrame(frame))).toMatchObject([{ objectIndex: 1, result: 0 }]);
    // A click on Y does nothing now.
    expect(click(game, 700, xOf(0), yOf(0))).toEqual([]);
    expect(game.objects[1]!.result).toBe(0);
    // X can still be hit.
    expect(judgements(click(game, 1000, xOf(1), yOf(1)))).toMatchObject([
      { objectIndex: 0, result: 300 },
    ]);
  });
});

describe('notelock: Auto and cadence (synthetic map)', () => {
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
    expect(game.counts).toEqual({
      count300: hitObjects.length,
      count100: 0,
      count50: 0,
      countMiss: 0,
    });
    expect(game.maxCombo).toBe(beatmap.maxCombo);
  });

  it.each([1, 2, 3])('seed %d: sloppy inputs give the same result at any cadence', (seed) => {
    const inputs = perturbInputs(generateAutoInputs(beatmap), seed);
    for (const mods of [['NF'], []] as Mod[][]) {
      const reference = createGame(beatmap, { mods: applied(...mods) });
      const referenceEvents = playWithAdvances(reference, inputs, end, null);
      for (const advanceSeed of [20, 21]) {
        const game = createGame(beatmap, { mods: applied(...mods) });
        expect(playWithAdvances(game, inputs, end, advanceSeed)).toEqual(referenceEvents);
        expect(game.snapshot()).toEqual(reference.snapshot());
      }
      // Events stay in time order and every object is judged exactly once.
      for (let i = 1; i < referenceEvents.length; i++) {
        expect(referenceEvents[i]!.time).toBeGreaterThanOrEqual(referenceEvents[i - 1]!.time);
      }
      if (mods.includes('NF')) {
        expect(reference.finished).toBe(true);
        const judged = judgements(referenceEvents).map((event) => event.objectIndex);
        expect([...judged].sort((a, b) => a - b)).toEqual(hitObjects.map((_, i) => i));
        const { count300, count100, count50, countMiss } = reference.counts;
        expect(count300 + count100 + count50 + countMiss).toBe(hitObjects.length);
        expect(countMiss).toBeGreaterThan(0);
      }
    }
  });
});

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
  'Auto and notelock on local real map (local data)',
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

    it.each(DIFFICULTIES)('%s: all 300s, SS, full combo', (version, maxCombo) => {
      const beatmap = byVersion.get(version)!;
      const game = createGame(beatmap);
      const events = playInputs(game, generateAutoInputs(beatmap));

      expect(game.finished).toBe(true);
      expect(game.failed).toBe(false);
      expect(game.counts).toEqual({
        count300: beatmap.hitObjects.length,
        count100: 0,
        count50: 0,
        countMiss: 0,
      });
      expect(game.grade).toBe('SS');
      expect(game.maxCombo).toBe(maxCombo);
      const types = new Set(events.map((event) => event.type));
      expect(types.has('shake')).toBe(false);
      expect(types.has('comboBreak')).toBe(false);
      expect(events.filter((event) => event.type === 'sliderPoint' && !event.hit)).toEqual([]);
    });

    it.each(DIFFICULTIES)('%s: sloppy inputs do not depend on the advance cadence', (version) => {
      const beatmap = byVersion.get(version)!;
      const end = beatmapEndTime(beatmap);
      const inputs = perturbInputs(generateAutoInputs(beatmap), 1);
      const reference = createGame(beatmap, { mods: applied('NF') });
      const referenceEvents = playWithAdvances(reference, inputs, end, null);
      expect(reference.finished).toBe(true);
      expect(reference.counts.countMiss).toBeGreaterThan(0);
      expect(reference.counts.count300).toBeGreaterThan(0);

      const game = createGame(beatmap, { mods: applied('NF') });
      expect(playWithAdvances(game, inputs, end, 10)).toEqual(referenceEvents);
      expect(game.snapshot()).toEqual(reference.snapshot());
    });

    it('DiffD: sloppy inputs get clicks locked out', () => {
      const beatmap = byVersion.get('DiffD')!;
      const inputs = perturbInputs(generateAutoInputs(beatmap), 1);
      const game = createGame(beatmap, { mods: applied('NF') });
      const events: GameEvent[] = playWithAdvances(game, inputs, beatmapEndTime(beatmap), null);
      const locked = ofType(events, 'shake').filter((event) => event.reason === 'notelock');
      expect(locked.length).toBeGreaterThan(0);
    });
  },
);
