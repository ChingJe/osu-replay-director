import { beforeAll, expect, it } from 'vitest';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import type { AutoCursorOptions } from '../src/auto/auto-cursor.ts';
import { generateAutoInputs, generateAutoInputsFrom } from '../src/auto/auto.ts';
import { sameRhythm } from '../src/auto/natural/keys.ts';
import { sliderLastPoint } from '../src/game/playback.ts';
import type { AutoOptions } from '../src/auto/auto.ts';
import type { CursorMoveInput, GameInput } from '../src/game/types.ts';
import { processBeatmap } from '../src/objects/process.ts';
import { sliderBallPositionAt } from '../src/objects/slider.ts';
import type { HitObject, ProcessedBeatmap } from '../src/objects/types.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { readZipTextEntries } from './zip-reader.ts';
import {
  moves,
  cursorAt,
  expectPerfect,
  expectWithinBounds,
  standsStill,
} from './auto-cursor-checks.ts';
import { applied, dt } from './mods.ts';

// Auto cursor styles on real beatmaps (local data).

/** Option sets for 'natural': each key style, and a few seeds. */
const NATURAL_CASES: AutoCursorOptions[] = [
  { style: 'natural' },
  { style: 'natural', keys: 'single' },
  { style: 'natural', keys: 'alternate' },
  { style: 'natural', seed: 2 },
  { style: 'natural', seed: 3, keys: 'single' },
  { style: 'natural', seed: 7, keys: 'alternate' },
];

/**
 * Stacks (consecutive circles within 0.3 radii and 300 ms) and kick
 * sliders (last scoring point less than 70 ms after the head, the ball moving at
 * least half a radius): the cursor never stands still between two samples,
 * and covers at least 0.02 radii during a kick slider. Returns how many of
 * each were checked.
 */
function checkKeepsMoving(
  beatmap: ProcessedBeatmap,
  list: readonly CursorMoveInput[],
): { stacks: number; kicks: number } {
  const R = beatmap.difficulty.radius;
  const objects = beatmap.hitObjects;
  let stacks = 0;
  let kicks = 0;
  for (let i = 0; i < objects.length; i++) {
    const a = objects[i]!;
    const b = objects[i + 1];
    const apart = b
      ? Math.hypot(
          a.stackedPosition.x - b.stackedPosition.x,
          a.stackedPosition.y - b.stackedPosition.y,
        )
      : Number.POSITIVE_INFINITY;
    const stacked = b && b.time - a.time <= 300 && apart < 0.3 * R;
    if (stacked && a.kind === 'circle' && b.kind === 'circle') {
      stacks++;
      expect(standsStill(list, a.time, b.time), `stack ${i} -> ${i + 1}`).toBe(false);
    }
    if (a.kind === 'slider' && sliderLastPoint(a) - a.time < 70) {
      let ball = 0;
      let previous = sliderBallPositionAt(a, a.time);
      for (let time = a.time + 4; time <= a.endTime; time += 4) {
        const next = sliderBallPositionAt(a, time);
        ball += Math.hypot(next.x - previous.x, next.y - previous.y);
        previous = next;
      }
      if (ball < 0.5 * R) continue;
      let travelled = 0;
      let last: CursorMoveInput | null = null;
      for (const move of list) {
        if (move.time < a.time) continue;
        if (move.time > a.endTime) break;
        if (last) travelled += Math.hypot(move.x - last.x, move.y - last.y);
        last = move;
      }
      kicks++;
      expect(travelled / R, `kick slider ${i}`).toBeGreaterThanOrEqual(0.02);
      expect(standsStill(list, a.time, a.endTime), `kick slider ${i}`).toBe(false);
    }
  }
  return { stacks, kicks };
}

/**
 * Inputs for the part of `beatmap` from `from` to `to` (with 2.5 s before
 * and 1.5 s after), generated alone.
 */
function segmentInputs(
  beatmap: ProcessedBeatmap,
  from: number,
  to: number,
  cursor: AutoCursorOptions,
): { inputs: GameInput[]; first: number; last: number } {
  const hitObjects = beatmap.hitObjects.filter(
    (object) => object.endTime >= from - 2500 && object.time <= to + 1500,
  );
  const part = { ...beatmap, hitObjects } as ProcessedBeatmap;
  // Away from the ends of the part, where it does not know the objects around it.
  return {
    inputs: generateAutoInputs(part, { cursor }),
    first: hitObjects[2]?.time ?? to,
    last: hitObjects[hitObjects.length - 3]?.time ?? from,
  };
}

/**
 * The time of the first object from `time` on that changes the rhythm (see
 * `sameRhythm`; no mods here, so beatmap and real time agree).
 */
function rhythmChangeAfter(objects: readonly HitObject[], time: number): number | null {
  const gap = (k: number): number => objects[k]!.time - objects[k - 1]!.endTime;
  for (let k = 2; k < objects.length; k++) {
    if (objects[k]!.time < time) continue;
    if (!sameRhythm(gap(k - 1), gap(k))) return objects[k]!.time;
  }
  return null;
}

/** The checks of 'natural' over a set of real difficulties. */
function naturalOnRealMaps(
  load: () => Promise<Map<string, ProcessedBeatmap>>,
  maxCombos: [string, number][],
): void {
  const byVersion = new Map<string, ProcessedBeatmap>();
  beforeAll(async () => {
    for (const [version, beatmap] of await load()) byVersion.set(version, beatmap);
  });

  it.each(maxCombos)(
    '%s: every key style and a few seeds: all 300s, full combo, within the bounds',
    (version, maxCombo) => {
      const beatmap = byVersion.get(version)!;
      expect(beatmap.maxCombo).toBe(maxCombo);
      for (const cursor of NATURAL_CASES) {
        const inputs = generateAutoInputs(beatmap, { cursor });
        expectPerfect(beatmap, inputs, {}, maxCombo);
        const measured = expectWithinBounds(beatmap, inputs, cursor);
        expect(measured.clicks).toBe(
          beatmap.hitObjects.filter((object) => object.kind !== 'spinner').length,
        );
        checkKeepsMoving(beatmap, moves(inputs));
      }
    },
  );

  it.each(maxCombos)(
    '%s: DT 1.5 and 2.0 and HT: perfect, within the bounds',
    (version, maxCombo) => {
      const beatmap = byVersion.get(version)!;
      for (const mods of [[dt(1.5)], [dt(2)], applied('HT')]) {
        for (const cursor of NATURAL_CASES.slice(0, 3)) {
          const inputs = generateAutoInputs(beatmap, { cursor, mods });
          expectPerfect(beatmap, inputs, { mods }, maxCombo);
          expectWithinBounds(beatmap, inputs, cursor);
        }
      }
    },
  );

  it.each(maxCombos)(
    '%s: generateAutoInputsFrom gives exactly the inputs after the time',
    (version) => {
      const beatmap = byVersion.get(version)!;
      const end = beatmap.hitObjects[beatmap.hitObjects.length - 1]!.endTime;
      const settings: AutoOptions[] = [
        { cursor: { style: 'natural' } },
        { cursor: { style: 'lazer' } },
        { cursor: { style: 'dancer' } },
        { cursor: { style: 'natural', keys: 'single', seed: 4 } },
        { cursor: { style: 'natural' }, mods: applied('DT') },
      ];
      for (const options of settings) {
        const full = generateAutoInputs(beatmap, options);
        for (const from of [
          -1,
          end * 0.2,
          end * 0.31,
          end * 0.5,
          end * 0.61,
          end * 0.95,
          end + 5000,
        ]) {
          expect(generateAutoInputsFrom(beatmap, options, from)).toEqual(
            full.filter((input) => input.time > from),
          );
        }
      }
    },
  );

  it.each(maxCombos)('%s: the same for the same seed, different for another', (version) => {
    const beatmap = byVersion.get(version)!;
    const cursor = { style: 'natural' } as const;
    const a = generateAutoInputs(beatmap, { cursor });
    expect(generateAutoInputs(beatmap, { cursor })).toEqual(a);
    expect(generateAutoInputs(beatmap, { cursor: { ...cursor, seed: 2 } })).not.toEqual(a);
  });

  it.each(maxCombos)('%s: a part computed alone matches the whole map', (version) => {
    const beatmap = byVersion.get(version)!;
    const objects = beatmap.hitObjects;
    for (const cursor of NATURAL_CASES.slice(0, 3)) {
      const whole = moves(generateAutoInputs(beatmap, { cursor }));
      for (const u of [0.15, 0.35, 0.55, 0.75]) {
        const from = objects[Math.floor(objects.length * u)]!.time;
        const to = from + 6000;
        const { inputs, first, last } = segmentInputs(beatmap, from, to, cursor);
        const part = moves(inputs);
        let worst = 0;
        let compared = 0;
        for (let time = Math.max(from, first); time <= Math.min(to, last); time += 8) {
          compared++;
          const p = cursorAt(part, time);
          const q = cursorAt(whole, time);
          worst = Math.max(worst, Math.hypot(p.x - q.x, p.y - q.y));
        }
        expect(compared, `${from}..${to}`).toBeGreaterThan(20);
        expect(worst, `${from}..${to}`).toBeLessThan(0.5);
        // The keys and releases too, once the rhythm has changed (a streak
        // of hits at one rhythm decides its keys from its start).
        const since = rhythmChangeAfter(objects, Math.max(from, first));
        const until = Math.min(to, last) - 500;
        if (since === null || since >= until) continue;
        const keysOf = (list: readonly GameInput[]): string[] =>
          list.flatMap((input) =>
            input.type !== 'move' && input.time >= since && input.time <= until
              ? [`${input.type} ${input.source} ${input.time.toFixed(3)}`]
              : [],
          );
        const wholeKeys = keysOf(generateAutoInputs(beatmap, { cursor }));
        expect(wholeKeys.length, `${from}..${to}`).toBeGreaterThan(4);
        expect(keysOf(inputs), `${from}..${to}`).toEqual(wholeKeys);
      }
    }
  });
}

const DIFFICULTIES: [string, number][] = [
  ['Normal', 656],
  ["MapperA's Hard", 985],
  ["MapperB's Insane", 1242],
  ["MapperD's Special", 1658],
  ["MapperC's DiffC", 1714],
  ['DiffD', 1925],
];

async function loadOsz(file: string): Promise<Map<string, ProcessedBeatmap>> {
  const result = new Map<string, ProcessedBeatmap>();
  const files = await readZipTextEntries(file, (name) => name.endsWith('.osu'));
  for (const text of files.values()) {
    const parsed = parseBeatmap(text);
    result.set(parsed.metadata.version, processBeatmap(parsed));
  }
  return result;
}

describeWithLocalData(
  'Auto cursor styles on local real map (local data)',
  [LOCAL_FILES.realMapOsz],
  () => {
    const byVersion = new Map<string, ProcessedBeatmap>();
    beforeAll(async () => {
      const loaded = await loadOsz(localPath(LOCAL_FILES.realMapOsz));
      for (const [version, beatmap] of loaded) byVersion.set(version, beatmap);
    });

    it.each(DIFFICULTIES)(
      '%s: every style, all 300s and full combo, within the bounds',
      (version, maxCombo) => {
        const beatmap = byVersion.get(version)!;
        for (const style of ['lazer', 'dancer', 'natural'] as const) {
          const inputs = generateAutoInputs(beatmap, { cursor: { style } });
          expectPerfect(beatmap, inputs, {}, maxCombo);
          expectWithinBounds(beatmap, inputs, { style });
        }
      },
    );
  },
);

describeWithLocalData(
  "Auto cursor 'natural' on local real map (local data)",
  [LOCAL_FILES.realMapOsz],
  () => {
    naturalOnRealMaps(() => loadOsz(localPath(LOCAL_FILES.realMapOsz)), DIFFICULTIES);
  },
);

// Max combo reported by rosu-pp-js for each difficulty.
const EXTRA_MAP_DIFFICULTIES: [string, number][] = [
  ['DiffH', 2391],
  ["MapperE's DiffE", 2064],
  ['DiffF', 1703],
  ['DiffG', 2103],
];

/**
 * Extra Artist - Extra Map. The file is optional (see `LOCAL_FILES`): the suite
 * is skipped without it, also with `ORD_REQUIRE_LOCAL_DATA=1`.
 */
describeWithLocalData(
  "Auto cursor 'natural' on second local real map (optional local data)",
  [LOCAL_FILES.realMapExtraOsz],
  () => {
    naturalOnRealMaps(() => loadOsz(localPath(LOCAL_FILES.realMapExtraOsz)), EXTRA_MAP_DIFFICULTIES);
  },
);
