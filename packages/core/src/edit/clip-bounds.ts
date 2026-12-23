import type { LayoutRect } from '../styles/reference-frame.ts';
import type { ClipTransform, Vec2 } from './edit-timeline.ts';
import { cropAt, numberAt, vec2At } from './keyframes.ts';

export interface Bounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Shares of the way from one keyframe to the next; the last is just before a jump there. */
const SHARES = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1 - 1e-6];

/** The upright box around what is drawn of `box` at `at` (ms into the clip), scaled and turned about `centre`. */
export function boundsAt(
  transform: Readonly<ClipTransform>,
  box: Readonly<LayoutRect>,
  centre: Readonly<Vec2>,
  at: number,
): Bounds {
  const [x, y] = vec2At(transform.position, at);
  const scale = numberAt(transform.scale, at);
  const radians = (numberAt(transform.rotation, at) * Math.PI) / 180;
  const crop = cropAt(transform.crop, at);
  const cos = scale * Math.cos(radians);
  const sin = scale * Math.sin(radians);
  const across = [box.x + crop[0] * box.width, box.x + (1 - crop[2]) * box.width];
  const down = [box.y + crop[1] * box.height, box.y + (1 - crop[3]) * box.height];
  const corners = across.flatMap((px) =>
    down.map((py): Vec2 => {
      const [dx, dy] = [px - centre[0], py - centre[1]];
      return [centre[0] + x + cos * dx - sin * dy, centre[1] + y + sin * dx + cos * dy];
    }),
  );
  return around(corners.map(([px, py]) => ({ left: px, right: px, top: py, bottom: py })));
}

function around(all: readonly Bounds[]): Bounds {
  return all.reduce((a, b) => ({
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  }));
}

/** Everywhere `box` is drawn in a clip `duration` ms long, keyframes and all. */
export function boundsOverClip(
  transform: Readonly<ClipTransform>,
  box: Readonly<LayoutRect>,
  duration: number,
): Bounds {
  const { position, scale, rotation, crop } = transform;
  const centre: Vec2 = [box.x + box.width / 2, box.y + box.height / 2];
  const keyed = [position.keys, scale.keys, rotation.keys, crop.keys].flatMap((keys) =>
    keys.map(({ at }) => at),
  );
  if (keyed.length === 0) return boundsAt(transform, box, centre, 0);
  const stops = [...new Set([0, ...keyed, duration])]
    .filter((at) => at >= 0 && at <= duration)
    .sort((a, b) => a - b);
  const moments = stops.flatMap((from, index) => {
    const to = stops[index + 1];
    return to === undefined ? [from] : SHARES.map((share) => from + (to - from) * share);
  });
  return around(moments.map((at) => boundsAt(transform, box, centre, at)));
}
