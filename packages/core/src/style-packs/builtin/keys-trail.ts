import type { StyleNode } from '../types.ts';
import {
  STANDALONE_FIT_SPACING,
  builtinManifest,
  cornerMarks,
  fitSpacingIn,
  plateNodes,
} from './shared.ts';

/** The layout in pixels: the box, the gap between the lanes, the key's label box, the bars' inset. */
const BOX = { width: 360, height: 96 } as const;
const GAP = 8;
const LABEL = { width: 64, gap: 6 } as const;
const BAR_INSET = 6;

/** The lane's height and its track's width follow the box the element is given. */
const LANE_HEIGHT = 'var(--laneHeight)';
const TRACK_WIDTH = 'var(--trackWidth)';
const LABEL_X = `${TRACK_WIDTH} + ${LABEL.gap}`;

/**
 * Where the bar of a press ends on the lane (the right edge is now), its start, and its left.
 * Distances are taken in beatmap time, so that `pxPerMs` (which already holds the rate) is the
 * only factor between a time and a pixel.
 */
const RIGHT = `${TRACK_WIDTH} - (beatmapTime - item.beatmapEnd) * var(--pxPerMs)`;
const START = `max(0, ${TRACK_WIDTH} - (beatmapTime - item.beatmapStart) * var(--pxPerMs))`;
/** A press leaves a bar of at least 2 px, so that a tap of no length still shows. */
const LEFT = `max(0, min(${START}, ${RIGHT} - 2))`;
/**
 * How much of the bar's colour is left: it fades with its distance from the right edge. The
 * factors multiply in this order (the fade as a fraction, then the distance as a fraction of the
 * lane); a bar's colour depends on it to the last step.
 */
const OPACITY = `clamp(1 - (var(--fade) / 100) * ((${TRACK_WIDTH} - (${RIGHT})) / ${TRACK_WIDTH}), 0, 1)`;

/** The lane of key `index` (1 or 2): its track and bars, its label box with the key's name. */
function lane(index: 1 | 2): StyleNode {
  const colour = `var(--k${index})`;
  const held = `k${index}.pressed`;
  const middle = `${LANE_HEIGHT} / 2`;
  const centre = `${LABEL_X} + ${LABEL.width / 2}`;
  return {
    type: 'group',
    id: `lane-${index}`,
    y: `${index - 1} * (${LANE_HEIGHT} + ${GAP})`,
    width: 'box.width',
    height: LANE_HEIGHT,
    children: [
      ...plateNodes(undefined, { width: TRACK_WIDTH, height: LANE_HEIGHT }, `track-${index}`),
      {
        type: 'repeat',
        id: `bars-${index}`,
        each: 'var(--shown)',
        max: 200,
        item: {
          type: 'rect',
          visible: `item.key == ${index} and ${RIGHT} > 0 and ${OPACITY} > 0`,
          x: LEFT,
          y: BAR_INSET,
          width: `${RIGHT} - ${LEFT}`,
          height: `${LANE_HEIGHT} - ${2 * BAR_INSET}`,
          fill: colour,
          opacity: OPACITY,
        },
      },
      ...plateNodes(
        undefined,
        { x: LABEL_X, width: LABEL.width, height: LANE_HEIGHT },
        `label-plate-${index}`,
      ),
      {
        type: 'group',
        id: `held-${index}`,
        visible: held,
        x: LABEL_X,
        width: LABEL.width,
        height: LANE_HEIGHT,
        children: [
          {
            type: 'rect',
            id: `frame-${index}`,
            width: LABEL.width,
            height: LANE_HEIGHT,
            radius: 3.5,
            stroke: { width: 1, colour },
          },
          ...cornerMarks(
            { width: LABEL.width, height: LANE_HEIGHT, length: 9, stroke: 2, colour },
            `corner-${index}`,
          ),
        ],
      },
      {
        type: 'text',
        id: `label-${index}`,
        text: `{k${index}.label}`,
        x: centre,
        y: `var(--counts) ? ${middle} - 7 : ${middle}`,
        align: 'center',
        valign: 'middle',
        font: 'theme.numbers',
        size: 18,
        weight: 600,
        // White text, tinted: the key's colour while held.
        colour: '#ffffff',
        tint: `${held} ? ${colour} : theme.text`,
      },
      {
        type: 'text',
        id: `count-${index}`,
        visible: 'var(--counts)',
        text: `{k${index}.count}`,
        x: centre,
        y: `${middle} + 10`,
        align: 'center',
        valign: 'middle',
        font: 'theme.body',
        size: 12,
        weight: 600,
        letterSpacing: 'theme.letterSpacing * 12',
        fitSpacing: fitSpacingIn(STANDALONE_FIT_SPACING),
        colour: 'theme.muted',
      },
    ],
  };
}

/** A lane for each key along which every press leaves a bar, drifting left and fading. */
export const KEYS_TRAIL = builtinManifest({
  styleId: 'keys.trail',
  type: 'keys',
  name: 'Trail',
  description: 'A lane for each key along which every press leaves a bar as long as it was held.',
  box: BOX,
  place: { x: 1540, y: 400 },
  params: [
    {
      key: 'speed',
      kind: 'number',
      label: 'Scroll speed',
      default: 600,
      min: 100,
      max: 1500,
      step: 10,
      unit: 'px/s',
    },
    { key: 'k1', kind: 'colour', label: 'First key colour', default: 'accent' },
    { key: 'k2', kind: 'colour', label: 'Second key colour', default: 'muted' },
    {
      key: 'fade',
      kind: 'number',
      label: 'Fade out',
      default: 60,
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
    },
    { key: 'counts', kind: 'boolean', label: 'Show counts', default: true },
  ],
  vars: {
    // The most a lane can draw: the newest of the presses the list holds.
    shown: 'slice(keys.presses, -200)',
    laneHeight: `(box.height - ${GAP}) / 2`,
    trackWidth: `box.width - ${LABEL.width} - ${LABEL.gap}`,
    // The speed is in pixels per real second and the bars drift over beatmap time, so the rate
    // divides it, in this order.
    pxPerMs: 'var(--speed) / 1000 / rate',
  },
  root: [lane(1), lane(2)],
});
