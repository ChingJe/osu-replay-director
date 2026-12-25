import type { StyleNode, StylePackManifest, StyleParam } from '../../types.ts';
import { READY, cubicPoints } from '../shared.ts';
import { boxAndPlace } from './geometry.ts';
import { sharedPlace } from './vertical/geometry.ts';
import { paperPlate } from './paper.ts';
import { hexBars, hexVars } from './hex-health.ts';
import { edgeRoom } from '../line-edges.ts';
import { scaleBars } from './scale-health.ts';
import { inkText, setManifest } from './tokens.ts';
import type { SetVariant } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type {
  HealthChips,
  HealthCurve,
  HealthFrame,
  HealthPaperFrame,
} from './health-token-types.ts';

/**
 * The left bar's centre line from its outer end to the middle: a straight run, a smooth step
 * down (a cubic curve) and a short straight run to the gap. The right bar is its mirror image.
 */
function leftLine(line: HealthCurve['line']): [number, number][] {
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
 * The bars of the curved shape: two tracks (in `track`) with a fill on each that shortens from
 * the outside.
 */
function curveBars(shape: HealthCurve, track: string): StyleNode[] {
  const left = leftLine(shape.line);
  const right = mirrored(left, boxAndPlace('health').box.width);
  const trim = '1 - clamp(var(--shown), 0, 1)';
  return [
    bar('track-left', left, track),
    bar('track-right', right, track),
    bar('fill-left', left, 'var(--colour)', trim),
    bar('fill-right', right, 'var(--colour)', trim),
  ];
}

/**
 * The bars of the framed shape: a frame (the track's colour) on either side of the gap in the
 * middle, and in each a fill that stands at the inner end and shortens from the outer one.
 */
function frameBars(shape: HealthFrame | HealthPaperFrame, track: string): StyleNode[] {
  const { y, height, edge, inset } = shape;
  const frame = (id: string, x: string): StyleNode =>
    shape.kind === 'frame'
      ? { type: 'rect', id, x, y, width: 'var(--frameWidth)', height, fill: track }
      : paperPlate(shape, id, {
          x,
          y,
          width: 'var(--paperWidth)',
          height,
          fill: track,
          off: shape.off,
        });
  const fill = (id: string, x: string): StyleNode => ({
    type: 'rect',
    id,
    x,
    y: y + inset.y,
    width: 'var(--fillWidth) * var(--level)',
    height: height - 2 * inset.y,
    fill: 'var(--colour)',
  });
  const rightFrame = `box.width - ${edge} - var(--frameWidth)`;
  return [
    frame('track-left', `${edge}`),
    frame('track-right', rightFrame),
    fill('fill-left', `${edge + inset.x} + var(--fillWidth) * (1 - var(--level))`),
    fill('fill-right', `${rightFrame} + ${inset.x}`),
  ];
}

/**
 * The bars of the chip shape: a row of chips (a repeat) either side of the gap, each lit while
 * its place from the middle is below the health. A chip is as wide as the room leaves, with the
 * overlap the tokens give.
 */
function chipBars(shape: HealthChips, track: string): StyleNode[] {
  const { y, height, lean, overlap } = shape;
  const width = 'var(--chipPitch) + ' + overlap;
  const polygon = (x: string): StyleNode => ({
    type: 'polygon',
    x,
    y,
    points: [
      [lean, 0],
      [width, 0],
      [`${width} - ${lean}`, height],
      [0, height],
    ],
    fill: 'index < var(--lit) ? var(--colour) : ' + track,
  });
  const row = (id: string, x: string): StyleNode => ({
    type: 'repeat',
    id,
    count: 'var(--chips)',
    max: 40,
    item: polygon(x),
  });
  return [
    // The left row counts outwards from the middle: chip 0 stands against the gap.
    row('chips-left', 'var(--innerLeft) - (index + 1) * var(--chipPitch) - ' + overlap),
    row('chips-right', 'var(--innerRight) + index * var(--chipPitch)'),
  ];
}

/**
 * The health as two bars at the top, from the outer ends towards the middle where the player's
 * picture is; the health shortens each from its outer end, and a low health turns it to the
 * warning colour. The bars run along a curve or stand in frames, as the set's tokens say.
 */
export function healthSet(tokens: SetTokens, variant?: SetVariant): StylePackManifest {
  const { fill, danger, dangerAt, trackAlpha, shape } = tokens.health;
  const room = edgeRoom(variant?.edge);
  // A set with an ink draws the bar in it, and has no separate option for the bar's colour.
  const bar = fill === 'ink' ? inkText(tokens) : 'var(--fill)';
  // The track is the colour option, or the ink in a set that draws it in the ink, at its alpha.
  const trackInk = tokens.palette.track === 'ink';
  const trackBase = trackInk ? inkText(tokens) : 'var(--track)';
  const track = trackAlpha === 1 ? trackBase : `alpha(${trackBase}, ${trackAlpha})`;
  const options: StyleParam[] =
    shape.kind === 'curve'
      ? [
          {
            key: 'thickness',
            kind: 'number',
            label: 'Thickness',
            default: shape.thickness,
            min: 4,
            max: 12,
            step: 1,
            unit: 'px',
            group: 'Bar',
          },
        ]
      : [
          ...(shape.kind === 'chips'
            ? [
                {
                  key: 'chips',
                  kind: 'number',
                  label: 'Chips on a side',
                  default: shape.count,
                  min: 8,
                  max: 40,
                  step: 1,
                  group: 'Bar',
                } satisfies StyleParam,
              ]
            : []),
          {
            key: 'gap',
            kind: 'number',
            label: 'Gap in the middle',
            default: shape.gap,
            min: 60,
            max: 300,
            step: 2,
            unit: 'px',
            group: 'Bar',
          },
        ];
  const trackOption: StyleParam[] = trackInk
    ? []
    : [
        {
          key: 'track',
          kind: 'colour',
          label: 'Track colour',
          default: tokens.palette.track,
          group: 'Bar',
        },
      ];
  const fillOption: StyleParam[] =
    fill === 'ink'
      ? []
      : [{ key: 'fill', kind: 'colour', label: 'Bar colour', default: fill, group: 'Bar' }];
  return setManifest(
    tokens,
    'health',
    {
      description:
        shape.kind === 'curve'
          ? 'Two bars along a curve that shorten from the outside towards the profile picture.'
          : shape.kind === 'hex'
            ? 'Two pointed bars that shorten from the outside towards the profile picture, with a light line through the fill.'
            : shape.kind === 'scale'
              ? 'A scale of ticks each side of the profile picture with the health as a band along it.'
              : shape.kind === 'frame'
                ? 'Two bars in frames that shorten from the outside towards the profile picture.'
                : shape.kind === 'paperFrame'
                  ? 'Two paper bars with the second ink slipped beside them; the fill shortens from the outside towards the profile picture.'
                  : 'Two rows of slanted chips that go dark from the outside towards the profile picture.',
      ...sharedPlace('health', variant),
      params: [
        ...fillOption,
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
        ...trackOption,
        ...options,
      ],
      vars: {
        shown: 'transition(hp, 200ms, out-quint)',
        colour: `hp < var(--dangerAt) / 100 ? var(--danger) : ${bar}`,
        ...(shape.kind === 'chips'
          ? {
              innerLeft: 'box.width / 2 - var(--gap) / 2',
              innerRight: 'box.width / 2 + var(--gap) / 2',
              // The chips share what lies between the gap and the box's edge, less the overlap of the outermost.
              chipPitch: `(var(--innerLeft) - ${shape.edge} - ${shape.overlap}) / var(--chips)`,
              lit: 'round(clamp(var(--shown), 0, 1) * var(--chips))',
            }
          : {}),
        ...(shape.kind === 'hex' ? hexVars(shape) : {}),
        ...(shape.kind === 'scale'
          ? {
              level: 'clamp(var(--shown), 0, 1)',
              frameWidth: `box.width / 2 - var(--gap) / 2 - ${room}`,
              fillWidth: 'var(--frameWidth)',
            }
          : {}),
        ...(shape.kind === 'frame' || shape.kind === 'paperFrame'
          ? {
              level: 'clamp(var(--shown), 0, 1)',
              // Each frame runs from the box's edge to the gap, the fill inside it.
              frameWidth: `box.width / 2 - var(--gap) / 2 - ${shape.edge}`,
              ...(shape.kind === 'frame'
                ? { fillWidth: `var(--frameWidth) - ${2 * shape.inset.x}` }
                : {
                    paperWidth: `var(--frameWidth) - ${shape.off}`,
                    fillWidth: `var(--paperWidth) - ${2 * shape.inset.x}`,
                  }),
            }
          : {}),
      },
      root: [
        {
          type: 'group',
          id: 'known',
          visible: READY,
          width: 'box.width',
          height: 'box.height',
          children:
            shape.kind === 'curve'
              ? curveBars(shape, track)
              : shape.kind === 'frame' || shape.kind === 'paperFrame'
                ? frameBars(shape, track)
                : shape.kind === 'scale'
                  ? scaleBars(shape, track, room)
                  : shape.kind === 'hex'
                    ? hexBars(shape, track)
                    : chipBars(shape, track),
        },
      ],
    },
    variant,
  );
}
