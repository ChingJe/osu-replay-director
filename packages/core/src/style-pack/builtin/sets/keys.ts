import type { StyleNode, StylePackManifest } from '../../types.ts';
import { boxAndPlace } from './geometry.ts';
import { setLabel, setManifest, setText } from './tokens.ts';
import type { SetTokens } from './tokens.ts';

/** A row's height and the gap between the two rows. */
const ROW = { height: 48, gap: 8 } as const;
/** The trail's width, its blocks' inset from the row's top and bottom, and the smallest block. */
const TRAIL = { width: 200, inset: 9, minimum: 10 } as const;
/** Where the speed text ends, and where the key bar and the count column start. */
const BPM_RIGHT = 266;
const BAR = { x: 272, width: 5 } as const;
const COUNT = { x: 282, width: 38 } as const;
/** The colour of a block of the trail that has been let go, and of a key bar at rest. */
const BLOCK = '#3a4048';
const BAR_REST = '#2c3036';

/** Where a press's block ends on the trail (the right edge is now) and where it starts. */
const RIGHT = `${TRAIL.width} - (beatmapTime - item.beatmapEnd) * var(--pxPerMs)`;
const START = `max(0, ${TRAIL.width} - (beatmapTime - item.beatmapStart) * var(--pxPerMs))`;
const LEFT = `max(0, min(${START}, ${RIGHT} - ${TRAIL.minimum}))`;
/** The block fades out with its distance from the right edge, down to a quarter. */
const FADE = `1 - 0.75 * (${TRAIL.width} - (${RIGHT})) / ${TRAIL.width}`;

/** The row of key `index` (1 or 2): its trail, its speed, its bar and its count. */
function row(tokens: SetTokens, index: 1 | 2): StyleNode {
  const held = `k${index}.pressed`;
  const middle = ROW.height / 2;
  return {
    type: 'group',
    id: `row-${index}`,
    y: (index - 1) * (ROW.height + ROW.gap),
    width: 'box.width',
    height: ROW.height,
    children: [
      {
        type: 'repeat',
        id: `blocks-${index}`,
        visible: 'var(--trail)',
        each: 'var(--shown)',
        max: 200,
        item: {
          type: 'rect',
          visible: `item.key == ${index} and ${RIGHT} > 0`,
          x: LEFT,
          y: TRAIL.inset,
          width: `${RIGHT} - ${LEFT}`,
          height: ROW.height - 2 * TRAIL.inset,
          radius: 2,
          fill: `item.beatmapEnd >= beatmapTime ? theme.accent : ${BLOCK}`,
          opacity: `clamp(${FADE}, 0, 1)`,
        },
      },
      setText(tokens, {
        id: `speed-${index}`,
        visible: 'var(--bpm)',
        text: `{round(k${index}.bpm / var(--divisor))}bpm`,
        x: BPM_RIGHT,
        y: middle,
        align: 'right',
        size: 17,
        weight: 600,
        tabular: true,
      }),
      {
        type: 'rect',
        id: `bar-${index}`,
        x: BAR.x,
        width: BAR.width,
        height: ROW.height,
        fill: `${held} ? theme.accent : ${BAR_REST}`,
      },
      setText(tokens, {
        id: `count-${index}`,
        text: `{k${index}.count}`,
        x: COUNT.x + COUNT.width,
        y: middle - 8,
        align: 'right',
        size: 14,
        weight: 700,
        tabular: true,
      }),
      setLabel(tokens, {
        id: `label-${index}`,
        text: `{k${index}.label}`,
        x: COUNT.x + COUNT.width,
        y: middle + 10,
        align: 'right',
        size: tokens.ramp.label,
        weight: 600,
      }),
    ],
  };
}

/**
 * Two rows, one for each key: a trail of blocks that drift left as they age, how fast the key is
 * pressed, a bar that lights while the key is down and the key's press count.
 */
export function keysSet(tokens: SetTokens): StylePackManifest {
  return setManifest(tokens, 'keys', {
    description: 'A row for each key: a trail of its presses, its speed and its count.',
    ...boxAndPlace('keys'),
    params: [
      { key: 'trail', kind: 'boolean', label: 'Trail', default: true },
      {
        key: 'speed',
        kind: 'number',
        label: 'Trail speed',
        default: 600,
        min: 100,
        max: 1500,
        step: 10,
        unit: 'px/s',
        enabledIf: 'var(--trail)',
      },
      { key: 'bpm', kind: 'boolean', label: 'Key speed', default: true },
      {
        key: 'bpmUnit',
        kind: 'enum',
        label: 'Speed in',
        default: 'half',
        enabledIf: 'var(--bpm)',
        choices: [
          { value: 'half', label: '1/2 notes' },
          { value: 'quarter', label: '1/4 notes' },
        ],
      },
    ],
    vars: {
      shown: 'slice(keys.presses, -200)',
      // The trail drifts over beatmap time and its speed is in pixels per real second.
      pxPerMs: 'var(--speed) / 1000 / rate',
      // A speed in 1/4 notes is half the speed in 1/2 notes.
      divisor: "var(--bpmUnit) == 'quarter' ? 2 : 1",
    },
    root: [row(tokens, 1), row(tokens, 2)],
  });
}
