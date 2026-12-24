import { onChip } from '../shared.ts';
import type { StyleNode, StylePackManifest } from '../../types.ts';
import { READABLE_SHRINK } from '../shared.ts';
import { FIT_SHIFT, FIT_WIDTH } from './fit.ts';
import { boxAndPlace } from './geometry.ts';
import { bracketRow } from './bracket-keys.ts';
import { cutPlate } from '../cut-draw.ts';
import { paperRow } from './paper-keys.ts';
import { baselineDrop, plateInk, setLabel, setManifest, setText, slantedPlate } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { KeysChips } from './keys-token-types.ts';

/**
 * The gap the speed's unit keeps before a count that reaches into its room, px: no more than the
 * room left between them when the count fills its column, so that ordinary counts leave the unit
 * as it was.
 */
const UNIT_GAP = 1;

/** The least space between the speed and the left edge of its block, px. */
const SPEED_EDGE = 4;

/**
 * A place `x` px from the box's left edge in the natural box, as it is in the box that is drawn:
 * everything but the trail keeps its distance from the right edge, so that a narrower box has a
 * shorter trail.
 */
function fromLeft(x: number): string {
  return `${x} + ${FIT_SHIFT}`;
}

/** One block of a key's trail: a rectangle, or a slanted plate when the shape leans. */
function trailBlock(
  tokens: SetTokens,
  spec: {
    readonly id: string;
    readonly visible: string;
    readonly x: string;
    readonly width: string;
    readonly fill: string;
    readonly opacity: string;
  },
): StyleNode {
  const { row: size, trail, shape } = tokens.keys;
  const height = size.height - 2 * trail.inset;
  const common = {
    visible: spec.visible,
    x: spec.x,
    y: trail.inset,
    opacity: spec.opacity,
  };
  if (shape.kind === 'chips') {
    return {
      ...slantedPlate(tokens, {
        id: spec.id,
        side: 'left',
        width: spec.width,
        height,
        fill: spec.fill,
        lean: shape.lean,
      }),
      ...common,
    };
  }
  if (shape.kind === 'cut') {
    return {
      type: 'polygon',
      ...common,
      points: [
        [0, 0],
        [shape.tick, height / 2],
        [0, height],
      ],
      fill: spec.fill,
    };
  }
  return {
    type: 'rect',
    ...common,
    width: spec.width,
    height,
    radius: trail.radius,
    fill: spec.fill,
  };
}

/** The plate under the speed of key `index`: a slanted plate of the surface. */
function speedPlate(tokens: SetTokens, shape: KeysChips, index: number): StyleNode {
  const { x, y, width, height, lean } = shape.speed;
  return {
    ...slantedPlate(tokens, {
      id: `speed-block-${index}`,
      side: 'left',
      width,
      height,
      fill: 'theme.surface',
      lean,
    }),
    x: fromLeft(x),
    y,
  };
}

/**
 * The round button of key `index`: a ring and the key's name, filled and smaller while it is
 * down. The ring is drawn inside the button's box.
 */
function keyButton(tokens: SetTokens, shape: KeysChips, index: number): StyleNode {
  const { x, side, ring, size, heldScale, heldInk } = shape.button;
  const held = `k${index}.pressed`;
  return {
    type: 'group',
    id: `button-${index}`,
    x: fromLeft(x),
    y: (tokens.keys.row.height - side) / 2,
    width: side,
    height: side,
    origin: ['50%', '50%'],
    scale: `${held} ? ${heldScale} : 1`,
    children: [
      {
        type: 'ellipse',
        id: `button-ring-${index}`,
        x: 0,
        y: 0,
        width: side,
        height: side,
        fill: `${held} ? theme.accent : theme.surface`,
        stroke: { width: ring, colour: 'theme.text' },
      },
      onChip(
        setText(tokens, {
          id: `button-label-${index}`,
          text: `{k${index}.label}`,
          x: side / 2,
          y: side / 2,
          align: 'center',
          size,
          weight: 900,
          colour: `${held} ? ${plateInk('theme.accent', heldInk)} : theme.text`,
          shadow: false,
        }),
        held,
      ),
    ],
  };
}

/** The row of key `index` (1 or 2): its trail, its speed, its bar and its count. */
function row(tokens: SetTokens, index: 1 | 2): StyleNode {
  const { row: size, trail, speedRight, bar, count, shape } = tokens.keys;
  if (shape.kind === 'bracket') return bracketRow(tokens, shape, index);
  const plate = (id: string, place: { x: number; width: number }): StyleNode[] =>
    shape.kind !== 'blocks'
      ? []
      : [
          {
            type: 'rect',
            id,
            x: fromLeft(place.x),
            width: place.width,
            height: size.height,
            fill: shape.fill,
          },
        ];
  // Where a press's block ends on the trail (the right edge is now) and where it starts.
  const right = `var(--trailWidth) - (beatmapTime - item.beatmapEnd) * var(--pxPerMs)`;
  const start = `max(0, var(--trailWidth) - (beatmapTime - item.beatmapStart) * var(--pxPerMs))`;
  const left = `max(0, min(${start}, ${right} - ${trail.minimum}))`;
  // The block fades out with its distance from the right edge, by the share the tokens give.
  const fade = `1 - ${trail.fade} * (var(--trailWidth) - (${right})) / var(--trailWidth)`;
  const held = `k${index}.pressed`;
  const middle = size.height / 2;
  // A slanted block narrower than its lean would cross itself: it is gone before that.
  const shortest = shape.kind === 'chips' ? shape.lean : 0;
  const blocks: StyleNode = {
    type: 'repeat',
    id: `blocks-${index}`,
    visible: 'var(--trail)',
    each: 'var(--shown)',
    max: 200,
    item: trailBlock(tokens, {
      id: `block-${index}`,
      visible: `item.key == ${index} and ${right} > ${shortest}`,
      x: left,
      width: `${right} - ${left}`,
      fill: `item.beatmapEnd >= beatmapTime ? theme.accent : ${tokens.palette.spent}`,
      opacity: `clamp(${fade}, 0, 1)`,
    }),
  };
  const y = (index - 1) * (size.height + size.gap);
  if (shape.kind === 'paper') return paperRow(tokens, shape, index, blocks, y, size.height);
  return {
    type: 'group',
    id: `row-${index}`,
    y,
    width: FIT_WIDTH,
    height: size.height,
    children: [
      blocks,
      ...(shape.kind === 'blocks' ? plate(`speed-block-${index}`, shape.speed) : []),
      ...(shape.kind === 'cut'
        ? [
            cutPlate(`speed-block-${index}`, {
              x: fromLeft(shape.plate.x),
              width: shape.plate.width,
              height: size.height,
              cut: shape.plate.cut,
              fill: 'theme.surface',
            }),
          ]
        : []),
      ...(shape.kind === 'chips' ? [speedPlate(tokens, shape, index)] : []),
      setText(tokens, {
        id: `speed-${index}`,
        visible: 'var(--bpm)',
        text: `{round(k${index}.bpm / var(--divisor))}${tokens.units.bpm}`,
        x: fromLeft(shape.kind === 'chips' ? shape.speed.x + shape.speed.width / 2 : speedRight),
        y: shape.kind === 'chips' ? shape.speed.y + shape.speed.height / 2 : middle,
        align: shape.kind === 'chips' ? 'center' : 'right',
        size: tokens.keys.speedSize,
        weight: tokens.keys.speedWeight,
        tabular: true,
        ...(shape.kind === 'blocks'
          ? { maxWidth: speedRight - shape.speed.x - SPEED_EDGE, shrink: 'both' }
          : {}),
      }),
      ...(tokens.keys.speedUnit === null
        ? []
        : [
            {
              ...setLabel(tokens, {
                id: `speed-unit-${index}`,
                visible: 'var(--bpm)',
                text: 'bpm',
                fitsSpacing: true,
                x: fromLeft(tokens.keys.speedUnit.x),
                y: middle + baselineDrop(tokens.keys.speedSize, tokens.ramp.label),
                shrink: 'x',
                minShrink: READABLE_SHRINK,
              }),
              // A count too long for its column reaches into the room before it (see the count):
              // the unit gives way, squeezed in width to end before the count.
              endBefore: { node: `count-${index}`, gap: UNIT_GAP },
            } satisfies StyleNode,
          ]),
      ...(bar === null
        ? shape.kind === 'chips'
          ? [keyButton(tokens, shape, index)]
          : []
        : [
            {
              type: 'rect',
              id: `bar-${index}`,
              x: fromLeft(bar.x),
              // A bar at the row's top has no `y`, as it was written before the bar had a token.
              ...(bar.y === 0 ? {} : { y: bar.y }),
              width: bar.width,
              height: bar.height,
              fill: `${held} ? theme.accent : ${tokens.palette.rest}`,
            } satisfies StyleNode,
          ]),
      ...plate(`count-block-${index}`, count),
      setText(tokens, {
        id: `count-${index}`,
        text: `{k${index}.count}`,
        x: fromLeft(count.x + count.width - count.inset),
        y: middle - count.lift,
        align: 'right',
        size: count.size,
        weight: tokens.numberWeight,
        tabular: true,
        // A long count (five digits) shrinks evenly into its column instead of running into the
        // speed. Where the speed's unit stands before the column, a count that would be squashed
        // there keeps the least readable size and reaches into the unit's room instead.
        maxWidth: count.width - count.inset,
        shrink: 'both',
        ...(tokens.keys.speedUnit === null ? {} : { minShrink: READABLE_SHRINK }),
      }),
      ...(count.labelDrop === null
        ? []
        : [
            setLabel(tokens, {
              id: `label-${index}`,
              text: `{k${index}.label}`,
              x: fromLeft(count.x + count.width - count.inset),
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
  const { trail } = tokens.keys;
  return setManifest(tokens, 'keys', {
    description:
      tokens.keys.shape.kind === 'paper'
        ? 'A row for each key: a trail of its presses and its speed on paper, its count on a second plate.'
        : tokens.keys.shape.kind === 'bracket'
          ? 'A thin line with a tick for each press, the speed of the keys and a bracketed count for each key.'
          : 'A row for each key: a trail of its presses, its speed and its count.',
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
      // The trail has what the box has left of the columns that keep their distance from the
      // right edge.
      trailWidth: `max(1, ${trail.width} + ${FIT_SHIFT})`,
      // A speed in 1/4 notes is half the speed in 1/2 notes.
      divisor: "var(--bpmUnit) == 'quarter' ? 2 : 1",
    },
    root: [row(tokens, 1), row(tokens, 2)],
  });
}
