/** The chips of the rank chase (`rank-chase.ts`) as each look but the plain one draws them. */

import type { StyleNode } from '../../types.ts';
import type {
  ChaseBlocks,
  ChaseBracket,
  ChaseCut,
  ChaseLines,
  ChasePaper,
  ChaseSlabs,
} from './chase-token-types.ts';
import { arrow, chipContent, chipPlate, chipText, nearOf } from './rank-chase-parts.ts';
import type { Side } from './rank-chase-parts.ts';
import { inkText, plateInk, platePalette } from './tokens.ts';
import type { SetTokens } from './token-types.ts';

/** How high an arrow is for its width. */
const RATIO = 0.75;

/** The top of a chip's plate, from the chip's middle line. */
const PLATE_TOP = '-var(--chipPlate) / 2';

/** The name of a node of the chip of `side`. */
const idOf = (side: Side, name: string): string => `chip-${name}${side.suffix}`;

export function blocksChip(tokens: SetTokens, shape: ChaseBlocks, side: Side): StyleNode[] {
  const near = nearOf(side);
  const { onLight } = platePalette(tokens);
  return [
    chipContent(side, {
      right: shape.padding,
      gap: shape.padding,
      children: [
        {
          type: 'group',
          id: idOf(side, 'arrow-cell'),
          y: shape.drop,
          width: shape.arrow.cell,
          children: [
            {
              type: 'rect',
              id: idOf(side, 'arrow-block'),
              y: PLATE_TOP,
              width: shape.arrow.cell,
              height: 'var(--chipPlate)',
              fill: `${side.above} ? theme.accent : ${shape.belowFill}`,
            },
            {
              ...arrow(side, { half: shape.arrow.half, ratio: RATIO, fill: onLight }),
              x: shape.arrow.x,
            },
          ],
        },
        {
          ...chipText(shape, side, {
            id: 'chip-gap',
            colour: `${near} ? ${onLight} : theme.text`,
          }),
          y: shape.drop,
          plate: {
            fill: `${near} ? theme.text : ${shape.farFill}`,
            padding: [shape.padding, 0],
            height: 'var(--chipPlate)',
          },
        },
      ],
    }),
  ];
}

export function linesChip(tokens: SetTokens, shape: ChaseLines, side: Side): StyleNode[] {
  const near = nearOf(side);
  const { rule, gap } = shape;
  const colour = `${near} ? theme.accent : ${inkText(tokens)}`;
  return [
    chipContent(side, {
      right: shape.right,
      gap,
      room: rule.width + 110,
      children: [
        {
          type: 'group',
          id: idOf(side, 'rule-slot'),
          width: rule.width + rule.gap - gap,
          children: [
            {
              type: 'rect',
              id: idOf(side, 'rule'),
              y: -rule.height / 2,
              width: rule.width,
              height: rule.height,
              fill: `${near} ? theme.accent : ${rule.colour}`,
            },
          ],
        },
        arrow(side, {
          half: shape.arrow.half,
          ratio: RATIO,
          stroke: { width: shape.arrow.stroke, colour, cap: 'butt', join: 'miter' },
          open: true,
        }),
        chipText(shape, side, { id: 'chip-gap', colour }),
      ],
    }),
  ];
}

export function slabsChip(shape: ChaseSlabs, side: Side): StyleNode[] {
  const near = nearOf(side);
  const onText = plateInk('theme.text', shape.ink);
  return [
    chipPlate(shape, side, {
      id: 'chip-plate',
      right: 0,
      padding: shape.padding,
      plate: { fill: `${near} ? theme.text : ${shape.farFill}`, slant: shape.lean },
    }),
    chipContent(side, {
      right: shape.right,
      gap: shape.gap,
      children: [
        arrow(side, {
          half: shape.arrow.half,
          ratio: RATIO,
          fill: `${near} ? ${onText} : ${side.above} ? theme.accent : theme.text`,
        }),
        {
          ...chipText(shape, side, { id: 'chip-gap', colour: `${near} ? ${onText} : theme.text` }),
          y: shape.drop,
        },
      ],
    }),
  ];
}

export function paperChip(shape: ChasePaper, side: Side): StyleNode[] {
  const near = nearOf(side);
  const { off, padding, secondInk } = shape;
  const slip = (id: string, fill: string, by: number): StyleNode => ({
    ...chipPlate(shape, side, { id, right: off, padding, plate: { fill } }),
    translate: [by, by],
  });
  return [
    slip('chip-ink', secondInk, off),
    slip('chip-plate', `${near} ? theme.text : theme.surface`, -off),
    chipContent(side, {
      right: shape.right,
      gap: shape.gap,
      children: [
        {
          ...arrow(side, {
            half: shape.arrow.half,
            ratio: RATIO,
            fill: `${side.above} ? theme.accent : ${near} ? theme.surface : ${secondInk}`,
          }),
          translate: [-off, -off],
        },
        {
          ...chipText(shape, side, {
            id: 'chip-gap',
            colour: `${near} ? theme.surface : theme.text`,
          }),
          y: shape.drop,
          translate: [-off, -off],
        },
      ],
    }),
  ];
}

export function bracketChip(shape: ChaseBracket, side: Side): StyleNode[] {
  const near = nearOf(side);
  const { cell, edge } = shape;
  const colour = `${near} ? ${edge} : ${side.above} ? theme.accent : theme.muted`;
  const outline = { width: 1, colour: `${near} ? theme.accent : ${edge}` };
  const y = `${near} ? ${-shape.rise.near} : ${-shape.rise.far}`;
  return [
    chipPlate(shape, side, {
      id: 'chip-plate',
      right: shape.right - cell.right,
      padding: cell.left,
      plate: { fill: `${near} ? theme.accent : alpha(theme.accent, 0)` },
    }),
    chipContent(side, {
      right: shape.right,
      gap: shape.gap,
      children: [
        {
          ...arrow(side, {
            half: shape.arrow.half,
            ratio: RATIO,
            fill: colour,
            stroke: { ...outline, join: 'miter' },
          }),
          y,
        },
        { ...chipText(shape, side, { id: 'chip-gap', colour }), y, outline },
      ],
    }),
  ];
}

/**
 * Not `cutChip`: the body of that one is as high as its text's line, which is more than the room
 * between two rows. The parts overlap by a pixel, as a gap of 0 shows a seam where they meet.
 */
export function cutChipOf(shape: ChaseCut, side: Side): StyleNode[] {
  const near = nearOf(side);
  const { cut, drop, padding, far } = shape;
  const overlap = 1;
  const height = 'var(--chipPlate)';
  const top = `${drop} - ${height} / 2`;
  const fill = `${near} ? ${shape.near.fill} : ${far.fill}`;
  const corner = (name: string): StyleNode => ({
    type: 'polygon',
    id: idOf(side, name),
    y: top,
    width: cut,
    height,
    points: [
      [0, cut],
      [cut, 0],
      [cut, height],
      [0, height],
    ],
    fill,
  });
  return [
    chipContent(side, {
      right: 0,
      gap: -overlap,
      children: [
        corner('corner-left'),
        {
          type: 'group',
          id: idOf(side, 'arrow-cell'),
          y: drop,
          width: shape.arrow.cell,
          children: [
            {
              type: 'rect',
              id: idOf(side, 'arrow-part'),
              y: PLATE_TOP,
              width: shape.arrow.cell,
              height,
              fill,
            },
            {
              ...arrow(side, {
                half: shape.arrow.half,
                ratio: RATIO,
                fill: `${near} ? ${shape.near.ink} : ${side.above} ? ${far.aboveArrow} : theme.muted`,
              }),
              x: shape.arrow.x,
            },
          ],
        },
        {
          ...chipText(shape, side, {
            id: 'chip-gap',
            colour: `${near} ? ${shape.near.ink} : theme.text`,
          }),
          y: drop,
          plate: { fill, padding: [padding, 0], height },
        },
        {
          type: 'group',
          id: idOf(side, 'end'),
          width: padding + overlap,
          children: [],
        },
        { ...corner('corner-right'), rotate: 180, origin: ['50%', '50%'] },
      ],
    }),
  ];
}
