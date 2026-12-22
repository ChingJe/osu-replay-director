/**
 * What the top and bottom edges of the horizontal frame cut off a clip, as a crop of the clip: in
 * a vertical video there is picture above and below, where the clip would go on. The left and
 * right edges stay the edges of the video.
 */

import { REFERENCE_FRAMES } from '../styles/reference-frame.ts';
import type { LayoutRect } from '../styles/reference-frame.ts';
import type { Animated, ClipTransform, Crop, Keyframe, Vec2 } from './edit-timeline.ts';
import { cropAt, numberAt, vec2At } from './keyframes.ts';
import { MAX_KEYS_PER_PROPERTY } from './limits.ts';
import { SHRUNK_FRAME } from './shrink-frame.ts';

const FRAME_HEIGHT = REFERENCE_FRAMES.horizontal.height;
/** How far over an edge a clip is before it is cut, reference pixels. */
const OVER = 0.01;
/** The share of a clip that is left when none of it is in the frame: a crop leaves something. */
const NOTHING = 1e-6;
/** How far a sampled crop may be from the exact one, shares of the box. */
const TOLERANCE = 1e-3;
const MOST_HALVINGS = 7;
/** How long before a jump the value it jumps from has a key, ms. */
const BEFORE_JUMP = 0.01;

type Moving = Pick<ClipTransform, 'position' | 'scale' | 'rotation' | 'crop'>;

interface Placing {
  readonly position: Vec2;
  readonly scale: number;
  readonly rotation: number;
  readonly crop: Crop;
}

interface Inside {
  readonly crop: Crop;
  /** Whether an edge of the frame cuts any of it. */
  readonly cut: boolean;
}

/** The points of `polygon` where `depth` is not negative, with those where it crosses 0. */
function clipped(polygon: readonly Vec2[], depth: (point: Vec2) => number): Vec2[] {
  const kept: Vec2[] = [];
  polygon.forEach((point, index) => {
    const before = polygon[(index + polygon.length - 1) % polygon.length]!;
    const [from, to] = [depth(before), depth(point)];
    if (from < 0 !== to < 0) {
      const share = from / (from - to);
      kept.push([
        before[0] + (point[0] - before[0]) * share,
        before[1] + (point[1] - before[1]) * share,
      ]);
    }
    if (to >= 0) kept.push(point);
  });
  return kept;
}

/**
 * The crop of `box`, turned and scaled about the point `centre`, that leaves what `placing` shows of
 * it between the top and the bottom of the horizontal frame: exact at right angles, at others the
 * smallest upright rectangle of the box that has all of it.
 */
function insideFrame(
  box: Readonly<LayoutRect>,
  centre: Readonly<Vec2>,
  { position, scale, rotation, crop }: Placing,
): Inside {
  const radians = (rotation * Math.PI) / 180;
  const across = scale * Math.sin(radians);
  const down = scale * Math.cos(radians);
  const y = ([u, v]: Vec2): number =>
    centre[1] +
    position[1] +
    across * (box.x + u * box.width - centre[0]) +
    down * (box.y + v * box.height - centre[1]);
  const [left, top, right, bottom] = [crop[0], crop[1], 1 - crop[2], 1 - crop[3]];
  const corners: Vec2[] = [
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom],
  ];
  const heights = corners.map(y);
  const [highest, lowest] = [Math.min(...heights), Math.max(...heights)];
  if (highest >= -OVER && lowest <= FRAME_HEIGHT + OVER) return { crop: [...crop], cut: false };
  const inside = clipped(clipped(corners, y), (point) => FRAME_HEIGHT - y(point));
  const us = inside.map(([u]) => u);
  const vs = inside.map(([, v]) => v);
  if (inside.length < 3 || Math.max(...vs) - Math.min(...vs) < NOTHING) {
    // The side of the box nearest the frame stays, so that a clip that comes in grows from there.
    const nearest = lowest <= 0 ? heights.indexOf(lowest) : heights.indexOf(highest);
    return {
      cut: true,
      crop:
        nearest < 2
          ? [crop[0], crop[1], crop[2], Math.max(crop[3], 1 - crop[1] - NOTHING)]
          : [crop[0], Math.max(crop[1], 1 - crop[3] - NOTHING), crop[2], crop[3]],
    };
  }
  return {
    cut: true,
    crop: [
      Math.max(crop[0], Math.min(...us)),
      Math.max(crop[1], Math.min(...vs)),
      Math.max(crop[2], 1 - Math.max(...us)),
      Math.max(crop[3], 1 - Math.max(...vs)),
    ],
  };
}

function distance(a: Crop, b: Crop): number {
  return Math.max(...a.map((value, side) => Math.abs(value - b[side]!)));
}

/** The crops from `from` to `to` (without the one at `to`) that straight lines join closely enough. */
function between(
  at: (time: number) => Crop,
  from: number,
  to: number,
  halvings: number,
): [time: number, crop: Crop][] {
  const [start, end] = [at(from), at(to)];
  const straight = [0.25, 0.5, 0.75].every((share) => {
    const line = start.map((value, side) => value + (end[side]! - value) * share) as Crop;
    return distance(line, at(from + (to - from) * share)) <= TOLERANCE;
  });
  if (straight || halvings === 0) return [[from, start]];
  const middle = (from + to) / 2;
  return [...between(at, from, middle, halvings - 1), ...between(at, middle, to, halvings - 1)];
}

/**
 * The crop a clip with `transform` in `box` of the horizontal frame has when what the frame's top
 * and bottom cut off is cut off it (see `insideFrame`); its own, untouched, when that is nothing at
 * any time. A clip that moves over an edge gets the keys that follow it.
 */
export function cropToFrame(
  transform: Readonly<Moving>,
  box: Readonly<LayoutRect>,
  centre: Readonly<Vec2>,
): Animated<Crop> {
  const { position, scale, rotation, crop } = transform;
  const own = { value: [...crop.value] as Crop, keys: crop.keys.map((key) => ({ ...key })) };
  const rest = insideFrame(box, centre, {
    position: position.value,
    scale: scale.value,
    rotation: rotation.value,
    crop: crop.value,
  });
  const animated = [position, scale, rotation, crop] as const;
  const times = [...new Set(animated.flatMap(({ keys }) => keys.map((key) => key.at)))].sort(
    (a, b) => a - b,
  );
  if (times.length === 0) return rest.cut ? { value: rest.crop, keys: [] } : own;

  let cut = false;
  const at = (time: number): Crop => {
    const found = insideFrame(box, centre, {
      position: vec2At(position, time),
      scale: numberAt(scale, time),
      rotation: numberAt(rotation, time),
      crop: cropAt(crop, time),
    });
    cut ||= found.cut;
    return found.crop;
  };
  const points: [time: number, crop: Crop][] = [];
  times.forEach((time, index) => {
    const next = times[index + 1];
    if (next === undefined) {
      points.push([time, at(time)]);
      return;
    }
    const jumps = animated.some(({ keys }) =>
      (keys as readonly Keyframe<unknown>[]).some(
        (key, n) => key.curve === 'hold' && key.at < next && (keys[n + 1]?.at ?? next + 1) === next,
      ),
    );
    const end = jumps ? Math.max((time + next) / 2, next - BEFORE_JUMP) : next;
    points.push(...between(at, time, end, MOST_HALVINGS));
    if (jumps) points.push([end, at(end)]);
  });
  if (!cut) return own;
  let kept = points;
  while (kept.length > MAX_KEYS_PER_PROPERTY) {
    kept = kept.filter((_, index) => index % 2 === 0 || index === kept.length - 1);
  }
  return {
    value: rest.crop,
    keys: kept.map(([time, value], index) => ({
      id: `k${index + 1}`,
      at: time,
      value,
      curve: [0, 0, 1, 1],
    })),
  };
}

/** `crop`, shares of the whole horizontal frame, as shares of the vertical one it is in the middle of. */
export function cropOfWholeFrame(crop: Readonly<Animated<Crop>>): Animated<Crop> {
  const above = SHRUNK_FRAME.y / REFERENCE_FRAMES.vertical.height;
  const height = SHRUNK_FRAME.height / REFERENCE_FRAMES.vertical.height;
  const sides = ([left, top, right, bottom]: Readonly<Crop>): Crop => [
    left,
    above + top * height,
    right,
    above + bottom * height,
  ];
  return {
    value: sides(crop.value),
    keys: crop.keys.map((key) => ({ ...key, value: sides(key.value) })),
  };
}
