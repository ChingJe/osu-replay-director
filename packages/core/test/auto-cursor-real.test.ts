import { beforeAll, expect, it } from 'vitest';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import { normalizeAutoCursor } from '../src/auto/auto-cursor.ts';
import type { AutoCursorOptions } from '../src/auto/auto-cursor.ts';
import { generateAutoInputs, generateAutoInputsFrom } from '../src/auto/auto.ts';
import { sliderLastPoint } from '../src/game/playback.ts';
import type { AutoOptions } from '../src/auto/auto.ts';
import type { CursorMoveInput, GameInput } from '../src/game/types.ts';
import { processBeatmap } from '../src/objects/process.ts';
import { sliderBallPositionAt } from '../src/objects/slider.ts';
import type { ProcessedBeatmap } from '../src/objects/types.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { readZipTextEntries } from './zip-reader.ts';
import { motionStats, naturalWaits } from './auto-measure.ts';
import { NATURAL_MOTION_REFERENCE } from './natural-motion-reference.ts';
import {
  moves,
  cursorAt,
  expectPerfect,
  expectWithinBounds,
  expectBlindTo,
  standsStill,
  ALL_ZERO,
  ALL_ONE,
} from './auto-cursor-checks.ts';
import { applied, dt } from './mods.ts';

// Auto cursor styles on real beatmaps (local data).

// ---------------------------------------------------------------- real maps

/** Option sets for 'natural', named as in `NATURAL_MOTION_REFERENCE`. */
const NATURAL_CASES: [string, AutoCursorOptions][] = [
  ['defaults', {}],
  ...(['flow', 'arrival', 'scatter', 'bow', 'follow', 'drift', 'wander'] as const).flatMap((key) =>
    [0, 1].map((value): [string, AutoCursorOptions] => [`${key}=${value}`, { [key]: value }]),
  ),
  ['all0', ALL_ZERO],
  ['all1', ALL_ONE],
  ['seed=2', { seed: 2 }],
  ['seed=3', { seed: 3 }],
  ['seed=7', { seed: 7 }],
].map(([name, options]) => [name as string, { style: 'natural', ...(options as object) }]);

/**
 * Option sets with continuous random values (a fixed stream, so the same
 * every run), plus one that missed a repeat of a DiffD buzz slider when
 * the cursor left at the tail judgement.
 */
const RANDOM_CASES: AutoCursorOptions[] = (() => {
  let state = 20261017;
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const cases: AutoCursorOptions[] = Array.from({ length: 6 }, () => ({
    style: 'natural',
    flow: next(),
    arrival: next(),
    scatter: next(),
    bow: next(),
    follow: next(),
    drift: next(),
    wander: next(),
    seed: 1 + Math.floor(next() * 100000),
  }));
  cases.push({
    style: 'natural',
    flow: 0.958,
    arrival: 0.293,
    scatter: 0.618,
    bow: 0.867,
    follow: 0.324,
    drift: 0.979,
    seed: 75035,
  });
  return cases;
})();

/**
 * How much worse than the reference the 60 fps measures may be: still frames
 * in percentage points (with the rounding of the table), and sudden starts
 * or stops. Small: the measures must not get noticeably worse.
 */
const MOTION_SLACK = { still: 0.25, count: 5 };
/**
 * With arrival 1 the cursor waits on the note: the style keeps it within a
 * few pixels where the prototype let it wander up to 20 px, so a few more
 * frames are still (measured: at most about 0.3 percentage points).
 */
const WAIT_STILL_SLACK = 0.35;

/**
 * Cases in which stacks and kick sliders must keep moving: the defaults and
 * each control at either end. With every control at 0 the cursor
 * stops on every note by design (flow 0), and stacks with it.
 */
const KEEPS_MOVING = (name: string): boolean => name !== 'all0';

/**
 * Stacks (consecutive circles within 0.3 radii and 300 ms) and kick
 * sliders (last scoring point less than 70 ms after the head, the ball moving at
 * least half a radius): the cursor never stands still between two samples,
 * and covers at least 0.02 radii during a kick slider. Returns how many of
 * each were checked, and the median ratio of the cursor's to the ball's path
 * over the kick sliders.
 */
function checkKeepsMoving(
  beatmap: ProcessedBeatmap,
  list: readonly CursorMoveInput[],
): { stacks: number; kicks: number; kickRatio: number } {
  const R = beatmap.difficulty.radius;
  const objects = beatmap.hitObjects;
  let stacks = 0;
  const ratios: number[] = [];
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
      expect(travelled / R, `kick slider ${i}`).toBeGreaterThanOrEqual(0.02);
      expect(standsStill(list, a.time, a.endTime), `kick slider ${i}`).toBe(false);
      ratios.push(travelled / ball);
    }
  }
  ratios.sort((x, y) => x - y);
  return { stacks, kicks: ratios.length, kickRatio: ratios[ratios.length >> 1] ?? 0 };
}

/**
 * Inputs for the part of `beatmap` from `from` to `to` (with 2.5 s before
 * and 1.5 s after, as the cursor study's segments), generated alone.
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
    '%s: every option set: all 300s, full combo, within the bounds, motion within the reference',
    (version, maxCombo) => {
      const beatmap = byVersion.get(version)!;
      expect(beatmap.maxCombo).toBe(maxCombo);
      const report: string[] = [];
      for (const [name, cursor] of NATURAL_CASES) {
        const inputs = generateAutoInputs(beatmap, { cursor });
        expectPerfect(beatmap, inputs, {}, maxCombo);
        const measured = expectWithinBounds(beatmap, inputs, cursor);
        expect(measured.clicks).toBe(
          beatmap.hitObjects.filter((object) => object.kind !== 'spinner').length,
        );
        // Left out: where the style rests until the next object appears.
        const follow = normalizeAutoCursor(cursor).follow;
        const motion = motionStats(beatmap, inputs, naturalWaits(beatmap, follow));
        // The style bounds free moves and does not look ahead where the
        // prototype did, which changes frames here and there (measured: at
        // most 25 more still frames in about 11000, five starts or stops
        // more; in other places fewer).
        // The prototype had no wander, which only acts in the waits left out.
        const reference = name.startsWith('wander=') ? 'defaults' : name;
        const [still, starts, stops] = NATURAL_MOTION_REFERENCE[reference]![version]!;
        const stillSlack = cursor.arrival === 1 ? WAIT_STILL_SLACK : MOTION_SLACK.still;
        expect(motion.still * 100, `${name}: still`).toBeLessThanOrEqual(still + stillSlack);
        expect(motion.starts, `${name}: sudden starts`).toBeLessThanOrEqual(
          starts + MOTION_SLACK.count,
        );
        expect(motion.stops, `${name}: sudden stops`).toBeLessThanOrEqual(
          stops + MOTION_SLACK.count,
        );
        if (KEEPS_MOVING(name)) {
          const kept = checkKeepsMoving(beatmap, moves(inputs));
          if (name === 'defaults' && kept.kicks > 0) expect(kept.kickRatio).toBeGreaterThan(0.8);
          if (name === 'defaults') report.push(`stacks ${kept.stacks}, kick sliders ${kept.kicks}`);
        }
        report.push(
          `${name}: click ${measured.click.toFixed(3)} ` +
            `follow-to-last ${measured.followToLast.toFixed(3)}`,
        );
      }
      console.log(`${version}: ${report.join('; ')}`);
    },
  );

  it.each(maxCombos)(
    '%s: random option values: all 300s, full combo, within the bounds',
    (version, maxCombo) => {
      const beatmap = byVersion.get(version)!;
      for (const cursor of RANDOM_CASES) {
        const inputs = generateAutoInputs(beatmap, { cursor });
        expectPerfect(beatmap, inputs, {}, maxCombo);
        expectWithinBounds(beatmap, inputs, cursor);
      }
    },
  );

  it.each(maxCombos)(
    '%s: DT 1.5 and 2.0: perfect, within the bounds, no foresight in beatmap time',
    (version, maxCombo) => {
      const beatmap = byVersion.get(version)!;
      for (const dtRate of [1.5, 2]) {
        for (const cursor of [
          { style: 'natural' },
          { style: 'natural', ...ALL_ONE },
          { style: 'natural', ...ALL_ZERO },
        ] as const) {
          const inputs = generateAutoInputs(beatmap, { cursor, mods: [dt(dtRate)] });
          expectPerfect(beatmap, inputs, { mods: [dt(dtRate)] }, maxCombo);
          expectWithinBounds(beatmap, inputs, cursor, { clockRate: dtRate });
        }
      }
    },
  );

  it.each(maxCombos)(
    '%s: the wander only acts while waiting for an object to appear',
    (version) => {
      const beatmap = byVersion.get(version)!;
      // Each wait up to the object after the one waited for (the cursor sets
      // off from wherever the wander has it, which shapes the way into that
      // object and its velocity there), and the rest after the last object.
      const objects = beatmap.hitObjects;
      const waits = naturalWaits(beatmap, 0.5, 120, Number.POSITIVE_INFINITY).map(
        ([from, to]): [number, number] => [
          from,
          objects.find((object) => object.time > to)?.time ?? Number.POSITIVE_INFINITY,
        ],
      );
      const last = objects[objects.length - 1]!;
      waits.push([last.time, Number.POSITIVE_INFINITY]);
      const waiting = (time: number): boolean =>
        waits.some(([from, to]) => time > from && time <= to);
      const still = moves(generateAutoInputs(beatmap, { cursor: { style: 'natural', wander: 0 } }));
      for (const wander of [0.5, 1]) {
        const moving = moves(generateAutoInputs(beatmap, { cursor: { style: 'natural', wander } }));
        expect(moving.map((m) => m.time)).toEqual(still.map((m) => m.time));
        let changed = 0;
        moving.forEach((m, k) => {
          const before = still[k]!;
          if (m.x === before.x && m.y === before.y) return;
          changed++;
          expect(waiting(m.time), `${wander}: moved at ${m.time}`).toBe(true);
        });
        // Slow and smooth: within the rests the wander's own speed (its offset
        // from the path without it) stays low: at most 0.7 of 0.6 radii at
        // 0.7 Hz, plus the fade over 150 ms, about 0.25 px/ms.
        let peak = 0;
        for (let k = 1; k < moving.length; k++) {
          if (!waiting(moving[k]!.time) || !waiting(moving[k - 1]!.time)) continue;
          const dt = moving[k]!.time - moving[k - 1]!.time;
          const dx = moving[k]!.x - still[k]!.x - (moving[k - 1]!.x - still[k - 1]!.x);
          const dy = moving[k]!.y - still[k]!.y - (moving[k - 1]!.y - still[k - 1]!.y);
          peak = Math.max(peak, Math.hypot(dx, dy) / dt);
        }
        expect(peak, `${wander}: wander speed`).toBeLessThan(0.25);
        if (waits.length > 0) expect(changed).toBeGreaterThan(0);
      }
    },
  );

  it.each(maxCombos)(
    '%s: blind to objects before they appear (moving or removing one changes nothing before)',
    (version) => {
      const beatmap = byVersion.get(version)!;
      const objects = beatmap.hitObjects;
      const preempt = beatmap.difficulty.preempt;
      const settings: AutoOptions[] = [
        { cursor: { style: 'natural' } },
        { cursor: { style: 'natural', ...ALL_ONE } },
        { cursor: { style: 'natural' }, mods: [dt(1.5)] },
        { cursor: { style: 'natural', seed: 5, ...ALL_ZERO } },
      ];
      // Objects that appear after the one before is done with (where the
      // cursor waits), and ones spread over the map.
      const waits = objects
        .map((_, k) => k)
        .filter((k) => k > 0 && objects[k]!.time - preempt + 120 > objects[k - 1]!.endTime);
      const picks = new Set<number>([
        ...waits.filter((_, k) => k % Math.max(1, Math.floor(waits.length / 2)) === 0).slice(0, 2),
        Math.floor(objects.length * 0.4),
        Math.floor(objects.length * 0.8),
      ]);
      let compared = 0;
      for (const options of settings) {
        for (const index of picks) compared += expectBlindTo(beatmap, options, index);
      }
      expect(compared).toBeGreaterThan(1000);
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
        { cursor: { style: 'natural', ...ALL_ONE } },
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
    for (const cursor of [{ style: 'natural' }, { style: 'natural', ...ALL_ONE }] as const) {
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

async function loadLocalOsz(): Promise<Map<string, ProcessedBeatmap>> {
  const result = new Map<string, ProcessedBeatmap>();
  const files = await readZipTextEntries(localPath(LOCAL_FILES.realMapOsz), (name) =>
    name.endsWith('.osu'),
  );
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
      for (const [version, beatmap] of await loadLocalOsz()) byVersion.set(version, beatmap);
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
    naturalOnRealMaps(loadLocalOsz, DIFFICULTIES);
  },
);

/**
 * Extra Artist - Extra Map, the map the natural style's motion measures were
 * first taken on. The file is optional (see `LOCAL_FILES`): the suite is
 * skipped without it, also with `ORD_REQUIRE_LOCAL_DATA=1`.
 */
// Max combo reported by rosu-pp-js for each difficulty.
const EXTRA_MAP_DIFFICULTIES: [string, number][] = [
  ['DiffH', 2391],
  ["MapperE's DiffE", 2064],
  ['DiffF', 1703],
  ['DiffG', 2103],
];

describeWithLocalData(
  "Auto cursor 'natural' on second local real map (optional local data)",
  [LOCAL_FILES.realMapExtraOsz],
  () => {
    naturalOnRealMaps(async () => {
      const result = new Map<string, ProcessedBeatmap>();
      const files = await readZipTextEntries(localPath(LOCAL_FILES.realMapExtraOsz), (name) =>
        name.endsWith('.osu'),
      );
      for (const text of files.values()) {
        const parsed = parseBeatmap(text);
        result.set(parsed.metadata.version, processBeatmap(parsed));
      }
      return result;
    }, EXTRA_MAP_DIFFICULTIES);
  },
);
