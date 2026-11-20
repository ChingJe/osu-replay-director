import type { StyleNode, StylePackManifest } from '../../types.ts';
import { READY, cubicPoints } from '../shared.ts';
import { boxAndPlace } from './geometry.ts';
import { setManifest } from './tokens.ts';
import type { HealthTokens, SetTokens } from './tokens.ts';

/**
 * The left bar's centre line from its outer end to the middle: a straight run, a smooth step
 * down (a cubic curve) and a short straight run to the gap. The right bar is its mirror image.
 */
function leftLine(line: HealthTokens['line']): [number, number][] {
  const [from, first, second, to] = line.step;
  return [line.outer, ...cubicPoints(from, first, second, to, line.segments), line.inner];
}

/** The line mirrored about the middle of a box `width` wide. */
function mirrored(points: readonly [number, number][], width: number): [number, number][] {
  return points.map(([x, y]) => [width - x, y]);
}

/** One bar: a line from its outer end to the middle, in `colour`, round at both ends. */
function bar(id: string, points: [number, number][], colour: string, trim?: string): StyleNode {
  return {
    type: 'polygon',
    id,
    points,
    close: 'none',
    stroke: { width: 'var(--thickness)', colour, cap: 'round', join: 'round' },
    ...(trim === undefined ? {} : { trimStart: trim, trimEnd: 1 }),
  };
}

/**
 * The health as two bars that run along a curve at the top, from the outer ends towards the
 * middle where the player's picture is; the health shortens each from its outer end, and a low
 * health turns it to the warning colour.
 */
export function healthSet(tokens: SetTokens): StylePackManifest {
  const { fill, danger, dangerAt, thickness, line } = tokens.health;
  const left = leftLine(line);
  const right = mirrored(left, boxAndPlace('health').box.width);
  const trim = '1 - clamp(var(--shown), 0, 1)';
  return setManifest(tokens, 'health', {
    description:
      'Two bars along a curve that shorten from the outside towards the profile picture.',
    ...boxAndPlace('health'),
    params: [
      { key: 'fill', kind: 'colour', label: 'Bar colour', default: fill, group: 'Bar' },
      { key: 'danger', kind: 'colour', label: 'Low colour', default: danger, group: 'Bar' },
      {
        key: 'dangerAt',
        kind: 'number',
        label: 'Low below',
        default: dangerAt,
        min: 0,
        max: 60,
        step: 1,
        unit: '%',
        group: 'Bar',
      },
      {
        key: 'track',
        kind: 'colour',
        label: 'Track colour',
        default: tokens.palette.track,
        group: 'Bar',
      },
      {
        key: 'thickness',
        kind: 'number',
        label: 'Thickness',
        default: thickness,
        min: 4,
        max: 12,
        step: 1,
        unit: 'px',
        group: 'Bar',
      },
    ],
    vars: {
      shown: 'transition(hp, 200ms, out-quint)',
      colour: 'hp < var(--dangerAt) / 100 ? var(--danger) : var(--fill)',
    },
    root: [
      {
        type: 'group',
        id: 'known',
        visible: READY,
        width: 'box.width',
        height: 'box.height',
        children: [
          bar('track-left', left, 'var(--track)'),
          bar('track-right', right, 'var(--track)'),
          bar('fill-left', left, 'var(--colour)', trim),
          bar('fill-right', right, 'var(--colour)', trim),
        ],
      },
    ],
  });
}
