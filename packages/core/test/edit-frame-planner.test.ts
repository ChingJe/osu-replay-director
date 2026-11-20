// `FramePlanner` against the plan as it was made one call at a time (`legacyFramePlan`): on random
// time lines (clips and gaps, dissolves and dips on edges and joins, cards, failure effects,
// pictures and videos with speeds, hidden and disabled tracks and clips, fades, keyframes, a play
// at another rate, a range with its fade), every frame and subframe of every motion blur setting
// has the same plan to the last bit, the same sessions read at the same times in the same order,
// and the same keys; and the frames a run of the planner says have the same clips do.
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import type { AssetRef } from '../src/asset-refs.ts';
import { frameTime, subframeTimes } from '../src/export/frame-clock.ts';
import type { MotionBlurSettings } from '../src/export/job.ts';
import type { EditTimeline, VideoClip, VideoTrack } from '../src/edit/edit-timeline.ts';
import { clipLayers, framePlanAt } from '../src/edit/frame-plan.ts';
import type { PlanInput } from '../src/edit/frame-plan.ts';
import { FramePlanner } from '../src/edit/plan/planner.ts';
import type { ElementType } from '../src/styles/element-types.ts';
import {
  background,
  element,
  fail,
  gameplay,
  scene,
  timeline,
  transform,
  transition,
  videoTrack,
} from './edit-fixtures.ts';
import { PICTURE, ramp } from './edit-plan-fixtures.ts';
import { legacyAdvance, legacyFramePlan, legacyKeys } from './legacy-frame-plan.ts';

type Rng = () => number;

/** Equal to the last bit (+0 and -0 differ), reported by `toEqual` when they are not; quick when they are. */
function same(actual: unknown, expected: unknown, label: string): void {
  if (!isDeepStrictEqual(actual, expected)) expect(actual, label).toStrictEqual(expected);
}

/** A small seeded generator (mulberry32). */
function random(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(r: Rng, items: readonly T[]): T => items[Math.floor(r() * items.length)]!;
const between = (r: Rng, low: number, high: number): number => low + r() * (high - low);

const ELEMENTS = new Map<string, { type: ElementType; asset: AssetRef | null; loop?: boolean }>([
  ['score', { type: 'score', asset: null }],
  ['text', { type: 'text', asset: null }],
  ['picture', { type: 'image', asset: PICTURE }],
  ['clip', { type: 'video', asset: PICTURE, loop: true }],
  ['movie', { type: 'video', asset: { ...PICTURE, sha256: 'b'.repeat(64) } }],
]);

/** A random clip of the kind that suits `track`'s turn, at `start`, `length` ms long. */
function clipAtStart(
  r: Rng,
  id: string,
  start: number,
  length: number,
  rate: number,
  origin: number,
): VideoClip {
  const kind = pick(r, [
    'playfield',
    'playfield',
    'element',
    'element',
    'scene',
    'fail',
    'background',
  ] as const);
  let clip: VideoClip;
  switch (kind) {
    case 'playfield': {
      const inPoint = origin + start * rate;
      clip = gameplay(id, start, inPoint, inPoint + length * rate);
      break;
    }
    case 'element': {
      const elementId = pick(r, [...ELEMENTS.keys()]);
      const reads = elementId === 'score' || elementId === 'text';
      const replay = reads && r() < 0.7 ? { inPoint: origin + start * rate } : null;
      clip = element(id, elementId, start, length, {
        replay,
        media: { inPoint: between(r, 0, 3000), speed: pick(r, [1, 1, 0.5, 2, 1.25]) },
      });
      break;
    }
    case 'scene':
      clip = scene(id, start, length, { inPoint: between(r, 0, 500) });
      break;
    case 'fail':
      clip = fail(id, start, length);
      break;
    case 'background':
      clip = background(id, start, length);
      break;
  }
  if (r() < 0.3) {
    clip.fadeInMs = Math.min(length, between(r, 0, 800));
    clip.fadeOutMs = Math.min(length - clip.fadeInMs, between(r, 0, 800));
  }
  if (r() < 0.3) {
    clip.transform = {
      ...transform(r() < 0.5 ? { x: 10, y: 20, width: 300, height: 200 } : null),
      opacity: ramp([
        [0, 1],
        [length / 2, between(r, 0, 1)],
      ]),
      scale: ramp([
        [0, 1],
        [length, between(r, 0.5, 2)],
      ]),
    };
  }
  clip.disabled = r() < 0.05;
  return clip;
}

/** A random plan input; `frameMs` is one frame at `fps`. */
function randomInput(seed: number, fps: number): PlanInput {
  const r = random(seed);
  const frameMs = 1000 / fps;
  const rate = pick(r, [1, 1, 1.5, 0.75]);
  const origins = [0, 4000, 12_345.678];
  const tracks: VideoTrack[] = [];
  const trackCount = 1 + Math.floor(r() * 5);
  for (let t = 0; t < trackCount; t++) {
    const clips: VideoClip[] = [];
    let at = pick(r, [0, 0, 500, 5 * frameMs, between(r, 0, 3000)]);
    const count = 1 + Math.floor(r() * 6);
    for (let c = 0; c < count; c++) {
      // Lengths and starts on frame times, or anywhere.
      const length = r() < 0.5 ? Math.ceil(between(r, 3, 120)) * frameMs : between(r, 150, 4000);
      clips.push(clipAtStart(r, `t${t}c${c}`, at, length, rate, pick(r, origins)));
      // Touching, a gap, or (rarely) a little overlap.
      const gap = pick(r, [0, 0, 0, frameMs, between(r, 1, 2000), -between(r, 0, 40)]);
      at = Math.max(0, at + length + gap);
    }
    const transitions = [];
    for (let k = 0; k < clips.length; k++) {
      const clip = clips[k]!;
      const kind = pick(r, ['crossDissolve', 'dipToBlack'] as const);
      const durationMs = between(r, 60, 2500);
      if (r() < 0.2) {
        transitions.push(
          transition(`x${t}s${k}`, kind, durationMs, { edge: 'start', clip: clip.id }),
        );
      }
      if (r() < 0.2) {
        transitions.push(
          transition(`x${t}e${k}`, kind, durationMs, { edge: 'end', clip: clip.id }),
        );
      }
      const next = clips[k + 1];
      if (next !== undefined && r() < 0.5) {
        const align = pick(r, ['end', 'center', 'start'] as const);
        transitions.push(
          transition(`x${t}j${k}`, kind, durationMs, {
            edge: 'join',
            left: clip.id,
            right: next.id,
            align,
          }),
        );
      }
    }
    tracks.push(
      videoTrack(`track${t}`, clips, {
        transitions,
        disabled: r() < 0.1,
        hidden: r() < 0.15,
        priority: r() < 0.3 ? Math.floor(between(r, -2, 3)) : null,
      }),
    );
  }
  const base: EditTimeline = timeline({
    clockRate: rate,
    playExtent: { start: 1000, end: 61_000 },
    video: tracks,
  });
  const range =
    r() < 0.3
      ? {
          start: between(r, 0, 4000),
          end: between(r, 5000, 20_000),
          fadeMs: pick(r, [0, 500, 1500]),
        }
      : null;
  return {
    timeline: base,
    facts: {
      play: { start: 1000, end: 61_000, failTime: null, clockRate: rate },
      previewTime: 0,
      songLength: 1,
      appears: {},
    },
    frameMs,
    preview: r() < 0.5,
    offline: new Map<string, string>(r() < 0.3 ? [[PICTURE.sha256, 'picture.png']] : []),
    elements: ELEMENTS,
    resolvedRects: new Map(),
    range,
  };
}

const BLURS: MotionBlurSettings[] = [
  { enabled: false, frames: 8, shutter: 1 },
  { enabled: true, frames: 4, shutter: 0.5 },
  { enabled: true, frames: 8, shutter: 1 },
];

/** The frames worth looking at: around every boundary of the time line, and some anywhere. */
function framesToCheck(input: PlanInput, fps: number, r: Rng): number[] {
  const frames = new Set<number>();
  const end = Math.ceil(
    ((Math.max(...input.timeline.video.flatMap((t) => t.clips.map((c) => c.start + 4000)), 1000) +
      3000) *
      fps) /
      1000,
  );
  for (let i = 0; i < 40; i++) frames.add(Math.floor(r() * end));
  const times: number[] = [];
  for (const track of input.timeline.video) {
    for (const clip of track.clips) times.push(clip.start, clip.start + 1000, clip.start + 3000);
  }
  for (const time of times) {
    const near = Math.floor((time * fps) / 1000);
    for (let d = -2; d <= 2; d++) if (near + d >= 0) frames.add(near + d);
  }
  return [...frames].sort((a, b) => a - b);
}

const CASES = 60;

describe('FramePlanner against the plan made one call at a time', () => {
  for (const fps of [30, 60]) {
    it(
      `gives the same plans, reads and keys for every frame and subframe at ${fps} fps`,
      { timeout: 120_000 },
      () => {
        let layers = 0;
        let reads = 0;
        const seen = new Map<string, number>();
        for (let seed = 1; seed <= CASES; seed++) {
          const input = randomInput(seed * 7 + fps, fps);
          const planner = new FramePlanner(input);
          const r = random(seed);
          for (const index of framesToCheck(input, fps, r)) {
            const whole = frameTime(index, fps);
            const choice = planner.select(whole);
            const keys = new Set<string>();
            for (const blur of BLURS) {
              for (const time of subframeTimes(index, fps, blur)) {
                const reference = legacyFramePlan(input, time, whole);
                same(planner.plan(choice, time, whole), reference, `plan ${seed} ${index} ${time}`);
                same(framePlanAt(input, time, whole), reference, `framePlanAt ${seed} ${index}`);
                const advance = legacyAdvance(reference);
                same(planner.advance(choice, time), advance, `advance ${seed} ${index} ${time}`);
                // The elements keep nothing from one frame to the next, so they are no keys any more.
                for (const key of legacyKeys(reference.layers)) {
                  if (!key.startsWith('element:')) keys.add(key);
                }
                layers += reference.layers.length;
                for (const layer of reference.layers) {
                  seen.set(layer.kind, (seen.get(layer.kind) ?? 0) + 1);
                }
                if (reference.fadeToBlack > 0)
                  seen.set('rangeFade', (seen.get('rangeFade') ?? 0) + 1);
                reads += advance.reads.length;
              }
            }
            expect([...choice.keys].sort(), `keys ${seed} ${index}`).toEqual([...keys].sort());
          }
        }
        // The random time lines do draw things.
        expect(layers).toBeGreaterThan(1000);
        expect(reads).toBeGreaterThan(500);
        for (const kind of [
          'play',
          'element',
          'scene',
          'fail',
          'background',
          'dissolve',
          'cover',
          'rangeFade',
        ]) {
          expect(seen.get(kind) ?? 0, kind).toBeGreaterThan(20);
        }
      },
    );

    it(`says where a run of frames with the same clips begins, at ${fps} fps`, () => {
      let longest = 0;
      for (let seed = 1; seed <= CASES; seed++) {
        const input = randomInput(seed * 11 + fps, fps);
        const planner = new FramePlanner(input);
        const r = random(seed + 1000);
        for (const index of framesToCheck(input, fps, r)) {
          const sameAs = (frame: number): string => {
            const time = frameTime(frame, fps);
            const plan = legacyFramePlan(input, time, time);
            return (
              JSON.stringify(clipLayers(plan.layers).map((layer) => [layer.kind, layer.clipId])) +
              JSON.stringify(plan.layers.map((layer) => [layer.kind, layer.track]))
            );
          };
          const floor = Math.max(0, index - 3000);
          const first = planner.runFrom(index, floor, fps);
          expect(first).toBeGreaterThanOrEqual(floor);
          expect(first).toBeLessThanOrEqual(index);
          for (let frame = first; frame <= index; frame += 1 + Math.floor(r() * 5)) {
            expect(sameAs(frame), `${seed} frame ${frame} of the run to ${index}`).toBe(
              sameAs(index),
            );
          }
          expect(sameAs(index)).toBe(sameAs(first));
          // The frame before the run is not claimed (it is allowed to be the same, never to be wrongly in).
          longest = Math.max(longest, index - first);
        }
      }
      // Some runs are long: the search has something to skip.
      expect(longest).toBeGreaterThan(100);
    });
  }
});
