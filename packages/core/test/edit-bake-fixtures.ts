// Helpers of the tests of baking a group's adjustment and of dragging on the monitor: a time line
// with a group, and a reference that works out what a clip shows (its centre, size, angle and
// opacity, or its level in dB) from the time line alone, to compare before and after an edit.
import { expect } from 'vitest';
import type {
  Animated,
  AudioClip,
  AudioGroup,
  AudioTrack,
  EditTimeline,
  Keyframe,
  Vec2,
  VideoClip,
  VideoGroup,
  VideoGroupAdjust,
} from '../src/edit/edit-timeline.ts';
import { groupPivot, staticBox } from '../src/edit/groups.ts';
import { numberAt, vec2At } from '../src/edit/keyframes.ts';
import { allWindows } from '../src/edit/ops/group-members.ts';
import { framePlanAt } from '../src/edit/frame-plan.ts';
import { CTX, scenario } from './edit-ops-fixtures.ts';
import { videoGroup } from './edit-fixtures.ts';
import type { ElementClip } from '../src/edit/edit-timeline.ts';
import type { ElementType } from '../src/styles/element-types.ts';

export const FRAME = CTX.frameMs;
export const RECTS = CTX.resolvedRects;

/** The elements the frame plan draws (id → type; no files). */
export type PlanElements = ReadonlyMap<string, { type: ElementType; asset: null }>;

/** The elements `camScenario` draws: its text clips and its video clip. */
const PLAN_ELEMENTS: PlanElements = new Map<string, { type: ElementType; asset: null }>([
  ['custom-text', { type: 'text', asset: null }],
  ['custom-video', { type: 'video', asset: null }],
]);

/**
 * What the frame plan draws for an element clip: the layer's final centre, scale, angle and
 * opacity on the picture, worked out from its `Placement` (the clip's own transform, then the
 * group's similarity about the pivot, clockwise with y down). Null when the clip is not drawn.
 * `frameTime` is the whole frame's time, `time` the subframe's.
 */
export function drawnLook(
  timeline: EditTimeline,
  clipId: string,
  time: number,
  frameTime: number = time,
  elements: PlanElements = PLAN_ELEMENTS,
): Look | null {
  const plan = framePlanAt(
    {
      timeline,
      facts: CTX.facts,
      frameMs: FRAME,
      preview: false,
      offline: new Map(),
      elements,
      resolvedRects: RECTS,
      range: null,
    },
    time,
    frameTime,
  );
  const layer = plan.layers.find((l) => l.kind === 'element' && l.clipId === clipId);
  if (layer === undefined || layer.kind !== 'element') return null;
  const { placement } = layer;
  const box = placement.rect ?? RECTS.get(layer.elementId)!;
  let centre: Vec2 = [
    box.x + box.width / 2 + placement.position[0],
    box.y + box.height / 2 + placement.position[1],
  ];
  let scale = placement.scale;
  let rotation = placement.rotation;
  const group = placement.group;
  if (group !== null) {
    const radians = (group.rotation * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const dx = centre[0] - group.pivot[0];
    const dy = centre[1] - group.pivot[1];
    centre = [
      group.pivot[0] + group.position[0] + group.scale * (cos * dx - sin * dy),
      group.pivot[1] + group.position[1] + group.scale * (sin * dx + cos * dy),
    ];
    scale *= group.scale;
    rotation += group.rotation;
  }
  return { centre, scale, rotation, opacity: placement.opacity };
}

export const LINEAR: [number, number, number, number] = [0, 0, 1, 1];

/** An animated value with straight keys `[at, value]`. */
export function keyed<T>(
  value: T,
  keys: readonly [number, T][],
  curve: Keyframe<T>['curve'] = LINEAR,
): Animated<T> {
  return {
    value,
    keys: keys.map(([at, v], n) => ({ id: `k${n + 1}`, at, value: v, curve })),
  };
}

export const adjust = (extra: Partial<VideoGroupAdjust> = {}): VideoGroupAdjust => ({
  ...videoGroup('x').adjust,
  ...extra,
});

/**
 * The scenario with the tracks `over` (e1 5–8 s, e2 31–35 s with a box of its own) and `cam`
 * (v1 30–38 s) in the group `cam-group`, whose adjustment is `adjustment`. e2 lies inside v1, so
 * the group's members overlap from 31 s to 35 s.
 */
export function camScenario(
  adjustment: Partial<VideoGroupAdjust> = {},
  extra: Partial<VideoGroup> = {},
): EditTimeline {
  const base = scenario();
  base.groups = [videoGroup('cam-group', { name: 'Cam', adjust: adjust(adjustment), ...extra })];
  base.video[1]!.group = 'cam-group';
  base.video[2]!.group = 'cam-group';
  const e2 = base.video[1]!.clips[1] as ElementClip;
  e2.start = 31_000;
  e2.duration = 4000;
  e2.transform.rect = { x: 700, y: 400, width: 240, height: 120 };
  return base;
}

export const clipIn = (timeline: EditTimeline, id: string): VideoClip =>
  timeline.video.flatMap((track) => track.clips).find((clip) => clip.id === id)!;
export const groupIn = (timeline: EditTimeline, id = 'cam-group'): VideoGroup =>
  timeline.groups.find((group) => group.id === id) as VideoGroup;

/** What a clip shows at video time `t`. */
export interface Look {
  centre: Vec2;
  scale: number;
  rotation: number;
  opacity: number;
}

/** A clip's look at `t`, its own transform and then its group's (a plain reference of the maths). */
export function lookOf(timeline: EditTimeline, clipId: string, t: number): Look {
  const track = timeline.video.find((candidate) =>
    candidate.clips.some((clip) => clip.id === clipId),
  )!;
  const clip = track.clips.find((candidate) => candidate.id === clipId)!;
  const rel = t - clip.start;
  const box = staticBox(clip, RECTS);
  const position = vec2At(clip.transform.position, rel);
  let centre: Vec2 = [box.x + box.width / 2 + position[0], box.y + box.height / 2 + position[1]];
  let scale = numberAt(clip.transform.scale, rel);
  let rotation = numberAt(clip.transform.rotation, rel);
  let opacity = numberAt(clip.transform.opacity, rel);
  const group =
    track.group === null ? undefined : timeline.groups.find((g) => g.id === track.group);
  if (group !== undefined && group.kind === 'video') {
    const pivot = groupPivot(timeline, group.id, t, RECTS, FRAME);
    const shift = vec2At(group.adjust.position, t);
    const groupScale = numberAt(group.adjust.scale, t);
    const groupAngle = numberAt(group.adjust.rotation, t);
    const cos = Math.cos((groupAngle * Math.PI) / 180);
    const sin = Math.sin((groupAngle * Math.PI) / 180);
    const dx = centre[0] - pivot[0];
    const dy = centre[1] - pivot[1];
    centre = [
      pivot[0] + shift[0] + groupScale * (cos * dx - sin * dy),
      pivot[1] + shift[1] + groupScale * (sin * dx + cos * dy),
    ];
    scale *= groupScale;
    rotation += groupAngle;
    opacity *= numberAt(group.adjust.opacity, t);
  }
  return { centre, scale, rotation, opacity };
}

/** The video times to compare a clip at: every frame of its span (transition windows included). */
export function framesOfClip(timeline: EditTimeline, clipId: string): number[] {
  const track = timeline.video.find((candidate) =>
    candidate.clips.some((clip) => clip.id === clipId),
  )!;
  const window = allWindows(track, timeline.clockRate, FRAME).find((w) => w.clip.id === clipId)!;
  const times: number[] = [];
  for (let k = Math.ceil(window.from / FRAME); k * FRAME < window.to; k++) times.push(k * FRAME);
  return times;
}

export interface Tolerance {
  centre: number;
  scale: number;
  rotation: number;
  opacity: number;
}
export const EXACT: Tolerance = { centre: 1e-9, scale: 1e-12, rotation: 1e-9, opacity: 1e-12 };
export const SAMPLED: Tolerance = { centre: 0.06, scale: 2e-4, rotation: 0.02, opacity: 1 / 512 };

/** The largest differences between two looks, per property. */
function gap(a: Look, b: Look): Tolerance {
  return {
    centre: Math.hypot(a.centre[0] - b.centre[0], a.centre[1] - b.centre[1]),
    scale: Math.abs(a.scale - b.scale),
    rotation: Math.abs(a.rotation - b.rotation),
    opacity: Math.abs(a.opacity - b.opacity),
  };
}

/**
 * Like `expectSameLook`, but compares what `framePlanAt` draws (`drawnLook`), the reference the
 * renderer follows, rather than this file's own working of the maths. Returns the worst gaps.
 */
export function expectSameDrawing(
  before: EditTimeline,
  after: EditTimeline,
  clipId: string,
  tolerance: Tolerance,
  offsets: readonly number[] = [0],
): Tolerance {
  const worst: Tolerance = { centre: 0, scale: 0, rotation: 0, opacity: 0 };
  for (const frame of framesOfClip(before, clipId)) {
    for (const offset of offsets) {
      const t = frame + offset * FRAME;
      const a = drawnLook(before, clipId, t, frame);
      const b = drawnLook(after, clipId, t, frame);
      expect(b === null, `${clipId} drawn at ${t}`).toBe(a === null);
      if (a === null || b === null) continue;
      const difference = gap(a, b);
      for (const key of Object.keys(worst) as (keyof Tolerance)[]) {
        worst[key] = Math.max(worst[key], difference[key]);
      }
    }
  }
  expect(worst.centre, `${clipId} centre`).toBeLessThanOrEqual(tolerance.centre);
  expect(worst.scale, `${clipId} scale`).toBeLessThanOrEqual(tolerance.scale);
  expect(worst.rotation, `${clipId} rotation`).toBeLessThanOrEqual(tolerance.rotation);
  expect(worst.opacity, `${clipId} opacity`).toBeLessThanOrEqual(tolerance.opacity);
  return worst;
}

/**
 * Expects `clipId` to look the same in `after` as in `before` at every frame of its span (and,
 * with `offsets`, at those fractions of a frame after each frame), within `tolerance`.
 */
export function expectSameLook(
  before: EditTimeline,
  after: EditTimeline,
  clipId: string,
  tolerance: Tolerance,
  offsets: readonly number[] = [0],
): void {
  const worst: Tolerance = { centre: 0, scale: 0, rotation: 0, opacity: 0 };
  for (const frame of framesOfClip(before, clipId)) {
    for (const offset of offsets) {
      const t = frame + offset * FRAME;
      const difference = gap(lookOf(before, clipId, t), lookOf(after, clipId, t));
      for (const key of Object.keys(worst) as (keyof Tolerance)[]) {
        worst[key] = Math.max(worst[key], difference[key]);
      }
    }
  }
  expect(worst.centre, `${clipId} centre`).toBeLessThanOrEqual(tolerance.centre);
  expect(worst.scale, `${clipId} scale`).toBeLessThanOrEqual(tolerance.scale);
  expect(worst.rotation, `${clipId} rotation`).toBeLessThanOrEqual(tolerance.rotation);
  expect(worst.opacity, `${clipId} opacity`).toBeLessThanOrEqual(tolerance.opacity);
}

/** An audio clip's level in dB at video time `t`: track, group, gain and volume line. */
export function levelOf(timeline: EditTimeline, clipId: string, t: number): number {
  const track = timeline.audio.find((candidate) =>
    candidate.clips.some((c) => c.id === clipId),
  ) as AudioTrack;
  const clip = track.clips.find((c) => c.id === clipId) as AudioClip;
  const group =
    track.group === null
      ? undefined
      : (timeline.groups.find((g) => g.id === track.group) as AudioGroup);
  let source = t - clip.start;
  if (clip.kind === 'gameplayAudio' && clip.part === 'play')
    source = clip.inPoint + source * timeline.clockRate;
  else if (clip.kind === 'song')
    source = clip.inPoint + source * (clip.speed === 'play' ? timeline.clockRate : 1);
  else if (clip.kind === 'media') source = clip.inPoint + source;
  const points = clip.volume;
  let line = 0;
  if (points.length > 0) {
    if (source <= points[0]!.at) line = points[0]!.db;
    else if (source >= points[points.length - 1]!.at) line = points[points.length - 1]!.db;
    else {
      const next = points.findIndex((p) => p.at >= source);
      const a = points[next - 1]!;
      const b = points[next]!;
      line = a.db + ((b.db - a.db) * (source - a.at)) / (b.at - a.at);
    }
  }
  const groupDb = group === undefined ? 0 : numberAt(group.adjust.volumeDb, t);
  return track.volumeDb + groupDb + clip.gainDb + line;
}
