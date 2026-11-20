// Random plan inputs for the tests of the frame planner: time lines with clips and gaps,
// dissolves and dips on edges and joins, cards, failure effects, pictures and videos with speeds,
// hidden and disabled tracks and clips, fades, keyframes, a play at another rate and a range with
// its fade.
import { clipEnd } from '../src/edit/clips.ts';
import { isDeepStrictEqual } from 'node:util';
import { expect } from 'vitest';
import type { AssetRef } from '../src/asset-refs.ts';
import type { MotionBlurSettings } from '../src/export/job.ts';
import type { EditTimeline, VideoClip, VideoTrack } from '../src/edit/edit-timeline.ts';
import type { PlanInput } from '../src/edit/frame-plan.ts';
import { trackTransitions } from '../src/edit/transition-windows.ts';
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

export type Rng = () => number;

/** A small seeded generator (mulberry32). */
export function random(seed: number): Rng {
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
export function randomInput(seed: number, fps: number): PlanInput {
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

export const BLURS: MotionBlurSettings[] = [
  { enabled: false, frames: 8, shutter: 1 },
  { enabled: true, frames: 4, shutter: 0.5 },
  { enabled: true, frames: 8, shutter: 1 },
];

/**
 * Every time at which the clips shown can change, worked out from the time line itself: the clips'
 * starts and ends and the transition windows' starts, ends and middles.
 */
export function changeTimes(input: PlanInput): number[] {
  const { timeline, frameMs } = input;
  const times: number[] = [];
  for (const track of timeline.video) {
    for (const clip of track.clips) times.push(clip.start, clipEnd(clip, timeline.clockRate));
    for (const window of trackTransitions(
      track,
      timeline.clockRate,
      frameMs,
      timeline.playExtent,
    )) {
      times.push(window.start, window.end, window.start + (window.end - window.start) / 2);
    }
  }
  return times.filter(Number.isFinite);
}

/** The frames worth looking at: around every change of the time line, and some anywhere. */
export function framesToCheck(input: PlanInput, fps: number, r: () => number): number[] {
  const frames = new Set<number>();
  const end = Math.ceil(
    ((Math.max(...input.timeline.video.flatMap((t) => t.clips.map((c) => c.start + 4000)), 1000) +
      3000) *
      fps) /
      1000,
  );
  for (let i = 0; i < 40; i++) frames.add(Math.floor(r() * end));
  for (const time of changeTimes(input)) {
    const near = Math.floor((time * fps) / 1000);
    for (let d = -2; d <= 2; d++) if (near + d >= 0) frames.add(near + d);
  }
  return [...frames].sort((a, b) => a - b);
}

/**
 * Equal to the last bit (+0 and -0 differ), reported by `toStrictEqual` when they are not; quick
 * when they are.
 */
export function same(actual: unknown, expected: unknown, label: string): void {
  if (!isDeepStrictEqual(actual, expected)) expect(actual, label).toStrictEqual(expected);
}
