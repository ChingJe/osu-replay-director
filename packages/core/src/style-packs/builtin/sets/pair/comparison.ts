import type { StyleNode, StylePackManifest } from '../../../types.ts';
import { edged } from '../../edge-draw.ts';
import { onChip } from '../../shared.ts';
import { setManifest, setText } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { PairTokens } from '../variant-token-types.ts';
import { VERTICAL, fittedRow, onBaseline } from '../vertical/geometry.ts';
import { COMPARE_VARS, GAP_TEXT, barLength, leads, ppText } from './compare-vars.ts';
import type { Side } from './compare-vars.ts';
import { centredOn, pairPlace, rowOf } from './geometry.ts';
import type { PairShape } from './geometry.ts';

/** How much of its bar the play behind has lost at a whole lead. */
const LOST = 0.6;

const EDGE = '#000000';
/** How wide it is round a bar, and the room for it round what reaches the sides of the box. */
const BAR_EDGE = 1.5;
const INSET = 2;

interface Bar {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A dark line round `bar`, which has the picture under it. */
const edgeOf = (id: string, { x, y, width, height }: Bar): StyleNode => ({
  type: 'rect',
  id: `${id}-edge`,
  x: x - BAR_EDGE,
  y: y - BAR_EDGE,
  width: width + 2 * BAR_EDGE,
  height: height + 2 * BAR_EDGE,
  stroke: { width: BAR_EDGE, colour: EDGE },
  outlineEdge: { auto: true },
});

/** The bar of a side: its bed, and what it has kept, from the edge `from` or out of the middle. */
function bar(
  side: Side,
  at: Bar,
  { bed, bar: colour }: PairTokens,
  from: 'left' | 'right' | 'middle',
): StyleNode[] {
  const { x, y, width, height } = at;
  const length = barLength(side, width, LOST);
  const start = {
    left: `${x}`,
    right: `${x + width} - ${length}`,
    middle: `${x + width / 2} - ${length} / 2`,
  };
  return [
    edgeOf(`${side}-bar`, at),
    { type: 'rect', id: `${side}-bed`, x, y, width, height, fill: bed },
    {
      type: 'rect',
      id: `${side}-bar`,
      x: from === 'left' ? x : start[from],
      y,
      width: length,
      height,
      fill: `${leads(side)} ? theme.accent : ${colour}`,
    },
  ];
}

const figure = (
  tokens: SetTokens,
  side: Side,
  at: { readonly middle: number; readonly size: number; readonly unitSize: number },
): StyleNode[] => {
  const y = centredOn(at.middle, at.size);
  return [
    onBaseline(
      setText(tokens, {
        id: `${side}-pp`,
        text: ppText(side),
        y,
        size: at.size,
        weight: tokens.primaryWeight,
      }),
    ),
    onBaseline(
      setText(tokens, {
        id: `${side}-unit`,
        text: tokens.units.pp,
        y,
        size: at.unitSize,
        weight: tokens.numberWeight,
        colour: 'theme.muted',
      }),
    ),
  ];
};

const gapText = (
  tokens: SetTokens,
  spec: Pick<Parameters<typeof setText>[1], 'id' | 'text' | 'y' | 'size' | 'x' | 'maxWidth'>,
): StyleNode =>
  onBaseline(
    setText(tokens, {
      ...spec,
      ...(spec.x === undefined ? {} : { align: 'center', shrink: 'both' }),
      weight: 800,
      colour: 'theme.accent',
    }),
  );

const WIDE = {
  divider: { x: 917, y: 0, width: 6, height: 708 },
  bars: { left: { x: 0 }, right: { x: 1040 }, y: 741, width: 800, height: 14 },
  gap: { x: 920, middle: 748, size: 44, width: 224 },
  plates: { left: { x: 480 }, right: { x: 1040 }, y: 778, width: 320, height: 110, padding: 20 },
  figure: { middle: 58, size: 76, unitSize: 32 },
} as const;

function besideEachOther(tokens: SetTokens, pair: PairTokens): StyleNode[] {
  const { divider, bars, gap, plates } = WIDE;
  const barOf = (side: Side): StyleNode[] => {
    const at = { x: bars[side].x, y: bars.y, width: bars.width, height: bars.height };
    return bar(side, at, pair, side === 'left' ? 'right' : 'left');
  };
  const plateOf = (side: Side): StyleNode => ({
    type: 'group',
    id: `${side}-plate`,
    x: plates[side].x,
    y: plates.y,
    children: [
      {
        type: 'rect',
        id: `${side}-surface`,
        width: plates.width,
        height: plates.height,
        radius: pair.plateRadius,
        fill: 'theme.surface',
      },
      onChip(
        fittedRow({
          id: `${side}-line`,
          fitId: `${side}-fit`,
          width: plates.width,
          height: plates.height,
          room: plates.width - 2 * plates.padding,
          gap: 8,
          align: 'center',
          keeps: '50%',
          children: figure(tokens, side, WIDE.figure),
        }),
      ),
    ],
  });
  return [
    edgeOf('divider', divider),
    { type: 'rect', id: 'divider', ...divider, fill: pair.bar },
    ...barOf('left'),
    ...barOf('right'),
    ...edged(
      {
        ...gapText(tokens, {
          id: 'gap',
          text: `${GAP_TEXT} ${tokens.units.pp}`,
          x: gap.x,
          y: centredOn(gap.middle, gap.size),
          size: gap.size,
          maxWidth: gap.width,
        }),
        visible: "var(--leader) != 'none'",
      },
      EDGE,
    ),
    plateOf('left'),
    plateOf('right'),
  ];
}

const TALL = {
  width: 680,
  height: 146,
  bars: { left: { y: 59 }, right: { y: 75 }, height: 12 },
  figures: { left: 30, right: 116, size: 52, unitSize: 28 },
  gap: { size: 38, lead: 18, lower: 4 },
} as const;

function overEachOther(tokens: SetTokens, pair: PairTokens): StyleNode[] {
  const { width, height } = TALL;
  const { bars, figures, gap } = TALL;
  const lineOf = (side: Side): StyleNode => {
    const middle = figures[side];
    const { size, unitSize } = figures;
    return fittedRow({
      id: `${side}-line`,
      fitId: `${side}-fit`,
      width,
      height,
      room: width,
      gap: gap.lead,
      align: 'center',
      keeps: `${Math.round((middle / height) * 100)}%`,
      children: [
        rowOf(`${side}-figure`, height, 8, figure(tokens, side, { middle, size, unitSize })),
        {
          ...gapText(tokens, {
            id: `${side}-gap`,
            text: GAP_TEXT,
            y: centredOn(middle + gap.lower, gap.size),
            size: gap.size,
          }),
          visible: leads(side),
        },
      ].flatMap((node) => edged(node, EDGE)),
    });
  };
  const barOf = (side: Side): StyleNode[] =>
    bar(side, { x: 0, y: bars[side].y, width, height: bars.height }, pair, 'middle');
  return [lineOf('left'), ...barOf('left'), ...barOf('right'), lineOf('right')];
}

const DESCRIPTIONS: Readonly<Record<PairShape, string>> = {
  horizontal:
    'The pp of two plays side by side on plates, a line between the plays, and a bar for each: the bar of the play behind is shorter by the difference, written between them.',
  vertical:
    'The pp of two plays one over the other, with a bar for each between them: the bar of the play behind is shorter at both ends, and the difference stands beside the pp of the one that leads.',
};

export function comparisonStyle(
  tokens: SetTokens,
  pair: PairTokens,
  shape: PairShape,
): StylePackManifest {
  const vertical = shape === 'vertical';
  const drawing = {
    type: 'group',
    id: 'plays',
    x: INSET,
    y: INSET,
    children: vertical ? overEachOther(tokens, pair) : besideEachOther(tokens, pair),
  } as const;
  const spec = {
    description: DESCRIPTIONS[shape],
    ...pairPlace('comparison', shape),
    vars: { ...COMPARE_VARS },
    root: [drawing],
  };
  return setManifest(tokens, 'comparison', spec, vertical ? VERTICAL : undefined);
}
