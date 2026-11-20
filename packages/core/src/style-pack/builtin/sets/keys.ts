import type { StyleNode, StylePackManifest } from '../../types.ts';
import { boxAndPlace } from './geometry.ts';
import { baselineDrop, setLabel, setManifest, setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';

/** The row of key `index` (1 or 2): its trail, its speed, its bar and its count. */
function row(tokens: SetTokens, index: 1 | 2): StyleNode {
  const { row: size, trail, speedRight, bar, count, shape } = tokens.keys;
  const plate = (id: string, place: { x: number; width: number }): StyleNode[] =>
    shape.kind === 'plain'
      ? []
      : [
          {
            type: 'rect',
            id,
            x: place.x,
            width: place.width,
            height: size.height,
            fill: shape.fill,
          },
        ];
  // Where a press's block ends on the trail (the right edge is now) and where it starts.
  const right = `${trail.width} - (beatmapTime - item.beatmapEnd) * var(--pxPerMs)`;
  const start = `max(0, ${trail.width} - (beatmapTime - item.beatmapStart) * var(--pxPerMs))`;
  const left = `max(0, min(${start}, ${right} - ${trail.minimum}))`;
  // The block fades out with its distance from the right edge, by the share the tokens give.
  const fade = `1 - ${trail.fade} * (${trail.width} - (${right})) / ${trail.width}`;
  const held = `k${index}.pressed`;
  const middle = size.height / 2;
  return {
    type: 'group',
    id: `row-${index}`,
    y: (index - 1) * (size.height + size.gap),
    width: 'box.width',
    height: size.height,
    children: [
      {
        type: 'repeat',
        id: `blocks-${index}`,
        visible: 'var(--trail)',
        each: 'var(--shown)',
        max: 200,
        item: {
          type: 'rect',
          visible: `item.key == ${index} and ${right} > 0`,
          x: left,
          y: trail.inset,
          width: `${right} - ${left}`,
          height: size.height - 2 * trail.inset,
          radius: trail.radius,
          fill: `item.beatmapEnd >= beatmapTime ? theme.accent : ${tokens.palette.spent}`,
          opacity: `clamp(${fade}, 0, 1)`,
        },
      },
      ...(shape.kind === 'plain' ? [] : plate(`speed-block-${index}`, shape.speed)),
      setText(tokens, {
        id: `speed-${index}`,
        visible: 'var(--bpm)',
        text: `{round(k${index}.bpm / var(--divisor))}${tokens.units.bpm}`,
        x: speedRight,
        y: middle,
        align: 'right',
        size: tokens.keys.speedSize,
        weight: tokens.keys.speedWeight,
        tabular: true,
      }),
      ...(tokens.keys.speedUnit === null
        ? []
        : [
            setLabel(tokens, {
              id: `speed-unit-${index}`,
              visible: 'var(--bpm)',
              text: 'bpm',
              x: tokens.keys.speedUnit.x,
              y: middle + baselineDrop(tokens.keys.speedSize, tokens.ramp.label),
            }),
          ]),
      {
        type: 'rect',
        id: `bar-${index}`,
        x: bar.x,
        // A bar at the row's top has no `y`, as it was written before the bar had a token.
        ...(bar.y === 0 ? {} : { y: bar.y }),
        width: bar.width,
        height: bar.height,
        fill: `${held} ? theme.accent : ${tokens.palette.rest}`,
      },
      ...plate(`count-block-${index}`, count),
      setText(tokens, {
        id: `count-${index}`,
        text: `{k${index}.count}`,
        x: count.x + count.width - count.inset,
        y: middle - count.lift,
        align: 'right',
        size: count.size,
        weight: tokens.numberWeight,
        tabular: true,
        // A long count (five digits) is squeezed into its column instead of running into the speed.
        ...(count.fit ? { maxWidth: count.width - count.inset } : {}),
      }),
      ...(count.labelDrop === null
        ? []
        : [
            setLabel(tokens, {
              id: `label-${index}`,
              text: `{k${index}.label}`,
              x: count.x + count.width - count.inset,
              y: middle + count.labelDrop,
              align: 'right',
              size: tokens.ramp.label,
              weight: 600,
            }),
          ]),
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
