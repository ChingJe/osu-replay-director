/** Hairline for two plays: no plates, the pp of the play ahead larger and in the accent. */

import type { StyleNode } from '../../../types.ts';
import { displayFace, setText } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { PairLines } from '../variant-token-types.ts';
import { fittedRow, onBaseline } from '../vertical/geometry.ts';
import {
  DIFFICULTY_SHOWN,
  STARS_SHOWN,
  playerName,
  playerPicture,
  songDifficulty,
  songStar,
  songStars,
  songTitle,
} from '../vertical/top-parts.ts';
import { bySide, centredLine, cornerPlayer } from './around.ts';
import { GAP_TEXT, PP_ONLY, SCORED, SIDES, figureText, leads } from './compare-vars.ts';
import type { Side } from './compare-vars.ts';
import type { FailedAt, FigureRow, PairDrawing } from './drawing.ts';
import { FAILED, beside, failedLine } from './failed.ts';
import { centredOn, rowOf } from './geometry.ts';
import type { PairBoxes, PairShape } from './geometry.ts';
import { edgeOf, modPlates, modsRoom, ruleAcross, SMALLEST } from './parts.ts';
import type { ModPlates } from './parts.ts';

const FAILED_SIZE = { horizontal: 36, vertical: 32 } as const;

/** The width the line of a failed play takes from the name in a vertical video, px. */
const FAILED_ROOM = 170;

const BOXES = {
  horizontal: {
    comparison: { x: 58, y: 148, width: 1804, height: 924 },
    playerInfo: { x: 52, y: 26, width: 592, height: 104 },
    accuracy: { x: 60, y: 1016, width: 600, height: 44 },
    mapInfo: { x: 640, y: 20, width: 640, height: 104 },
  },
  vertical: {
    comparison: { x: 0, y: 890, width: 1080, height: 150 },
    playerInfo: { x: 200, y: 197, width: 680, height: 56 },
    accuracy: { x: 200, y: 249, width: 680, height: 44 },
    mapInfo: { x: 72, y: 131, width: 936, height: 48 },
  },
} as const satisfies PairBoxes;

const INK = 'var(--ink)';
const ACCENT = 'theme.accent';
const RULE = `alpha(${INK}, 0.45)`;

const muted = ({ muted: share }: PairLines): string => `alpha(${INK}, ${share})`;

/** Room for the ends of slanted letters, which lean out of the width they are measured with. */
const slanted = (text: StyleNode): StyleNode => ({ ...text, bleed: 16 });

interface Words {
  readonly id: string;
  readonly text: string;
  readonly x?: number | string;
  readonly y: number | string;
  readonly size: number | string;
  readonly weight: number;
  readonly colour?: string;
}

const words = (tokens: SetTokens, spec: Words): StyleNode => onBaseline(setText(tokens, spec));

/** A small label in spaced capitals. */
const caps = (tokens: SetTokens, spec: Words): StyleNode => ({
  ...words(tokens, spec),
  uppercase: 'theme.uppercase',
  letterSpacing: '0.2em',
});

/** A text in the italic of the set. */
const italic = (tokens: SetTokens, spec: Words): StyleNode =>
  slanted(onBaseline(setText(tokens, { ...spec, font: 'theme.display', ...displayFace(tokens) })));

const colourOf = (side: Side, shape: PairLines): string =>
  `var(--leader) == 'none' ? ${INK} : mix(${INK}, ${leads(side)} ? ${ACCENT} : ${muted(shape)}, min(1, 8 * var(--lead)))`;

function ppWords(
  tokens: SetTokens,
  shape: PairLines,
  side: Side,
  at: { readonly baseline: number | string; readonly unitSize: number },
): StyleNode[] {
  return [
    words(tokens, {
      id: `${side}-pp`,
      text: figureText(side),
      y: at.baseline,
      size: `var(--${side}Size)`,
      weight: tokens.numberWeight,
      colour: colourOf(side, shape),
    }),
    {
      ...caps(tokens, {
        id: `${side}-unit`,
        text: tokens.units.pp,
        y: at.baseline,
        size: at.unitSize,
        weight: tokens.labelWeight,
        colour: muted(shape),
      }),
      visible: PP_ONLY,
    },
  ];
}

const gapWords = (tokens: SetTokens, spec: Omit<Words, 'text' | 'weight' | 'colour'>): StyleNode =>
  italic(tokens, { ...spec, text: GAP_TEXT, weight: 400, colour: ACCENT });

const WIDE = {
  /** The size of a pp with no lead, and what the leader gains and the other loses at a whole one. */
  size: { level: 116, gains: 30, gives: 16 },
  /** The line between the plays, which goes down through the figures and the rule. */
  divider: { x: 900.5, y: 2, width: 3, height: 858 },
  rule: { x: 2, y: 848, width: 1800, height: 1 },
  /** Where each figure ends or starts, and the room it has. */
  figure: {
    ...{ left: 866, right: 938, room: 600, height: 200, baseline: 824, gap: 12, unit: 26 },
    /** How much higher a score stands: its comma hangs under the line. */
    hanging: 12,
  },
  /** The stretch of the rule that is the difference: from the middle, `longest` at a whole lead. */
  reach: { middle: 902, longest: 370, y: 845, height: 6 },
  /** The stroke hangs from the reach: over the rule it would touch the figures. */
  end: { y: 845, width: 3, height: 21 },
  /** The middle of the gap's words stays within these, clear of the accuracy at either side. */
  gap: { y: 916, size: 56, between: [592, 1212] },
} as const;

const AHEAD = "var(--leader) != 'none'";

interface Mark {
  readonly id: string;
  readonly x: number | string;
  readonly y: number;
  readonly width: number | string;
  readonly height: number;
  readonly fill: string;
  readonly visible?: string;
}

/**
 * The difference on the rule: a stretch in the accent from the middle towards the play ahead, as
 * long as its lead, with a stroke at its end; and where that end is.
 */
function differenceBar(): { readonly tip: string; readonly marks: readonly Mark[] } {
  const { reach, end } = WIDE;
  const long = `var(--lead) * ${reach.longest}`;
  const tip = `${reach.middle} + (${leads('left')} ? -1 : 1) * ${long}`;
  const drawn = { fill: ACCENT, visible: AHEAD };
  const bar = {
    id: 'bar',
    x: `${reach.middle} - (${leads('left')} ? ${long} : 0)`,
    y: reach.y,
    width: long,
    height: reach.height,
    ...drawn,
  };
  const stroke = {
    id: 'bar-end',
    x: `${tip} - ${end.width / 2}`,
    y: end.y,
    width: end.width,
    height: end.height,
    ...drawn,
  };
  return { tip, marks: [bar, stroke] };
}

function besideEachOther(tokens: SetTokens, shape: PairLines): StyleNode[] {
  const { divider, rule, figure, gap } = WIDE;
  const top = figure.baseline - 0.8 * figure.height;
  const figureOf = (side: Side): StyleNode =>
    fittedRow({
      id: `${side}-line`,
      fitId: `${side}-fit`,
      x: side === 'left' ? figure.left - figure.room : figure.right,
      y: top,
      width: figure.room,
      height: figure.height,
      room: figure.room,
      gap: figure.gap,
      ...(side === 'left' ? { align: 'end' as const } : {}),
      keeps: '80%',
      children: ppWords(tokens, shape, side, {
        baseline: `${figure.baseline - top} - (${SCORED} ? ${figure.hanging} : 0)`,
        unitSize: figure.unit,
      }),
    });
  const difference = differenceBar();
  const [from, to] = gap.between;
  const marks: readonly Mark[] = [
    { id: 'divider', ...divider, fill: INK },
    { id: 'rule', ...rule, fill: RULE },
    ...difference.marks,
  ];
  return [
    // Every edge under every line, so that none cuts across the one it meets.
    ...marks.map((mark) => {
      const edge = edgeOf(mark.id, mark, shape.edgeColour);
      return mark.visible === undefined ? edge : { ...edge, visible: mark.visible };
    }),
    ...marks.map((mark): StyleNode => ({ type: 'rect', ...mark })),
    ...SIDES.map(figureOf),
    {
      ...gapWords(tokens, {
        id: 'gap',
        x: `max(${from}, min(${to}, ${difference.tip}))`,
        y: gap.y,
        size: gap.size,
      }),
      align: 'center',
      visible: AHEAD,
    },
  ];
}

const TALL = {
  width: 1080,
  height: 150,
  /** The line between the plays, and the middle of it. */
  line: { y: 73.2, height: 3, middle: 74.7 },
  size: { level: 55, gains: 7, gives: 9 },
  /** How far over the line the upper figure stands, and the lower one hangs under it. */
  stands: 21,
  hangs: 14,
  /** The height of a figure over its baseline, as a share of its size. */
  rise: 0.71,
  row: { gap: 16, room: 680, unit: 28, gapSize: 42 },
} as const;

/** One line across the picture: the upper figure stands on it, the lower one hangs from it. */
function overEachOther(tokens: SetTokens, shape: PairLines): StyleNode[] {
  const { width, height, line, stands, hangs, rise, row } = TALL;
  const lineOf = (side: Side): StyleNode => {
    const baseline =
      side === 'left'
        ? line.middle - stands
        : `${line.middle + hangs} + ${rise} * var(--rightSize)`;
    return fittedRow({
      id: `${side}-line`,
      fitId: `${side}-fit`,
      width,
      height,
      room: row.room,
      gap: row.gap,
      align: 'center',
      keeps: side === 'left' ? '36%' : '60%',
      children: [
        ...ppWords(tokens, shape, side, { baseline, unitSize: row.unit }),
        {
          ...gapWords(tokens, { id: `${side}-gap`, y: baseline, size: row.gapSize }),
          visible: leads(side),
        },
      ],
    });
  };
  const across = ruleAcross(
    'line',
    { y: line.y, width, height: line.height },
    { fill: INK, edge: shape.edgeColour },
  );
  return [across.edge, across.rule, ...SIDES.map(lineOf)];
}

const picture = (tokens: SetTokens, y: number, side: number): StyleNode =>
  playerPicture(tokens, {
    x: 0,
    y,
    side,
    radius: 0,
    initial: { size: Math.max(SMALLEST, Math.round(side * 0.55)), weight: tokens.numberWeight },
    edge: 4,
  });

/** The mods in thin frames. */
function mods(
  tokens: SetTokens,
  shape: PairLines,
  sizes: Pick<ModPlates, 'width' | 'height' | 'size' | 'gap'>,
): StyleNode {
  const { width, height } = sizes;
  const frame = (id: string, stroke: number, colour: string): StyleNode => ({
    type: 'rect',
    id,
    width,
    height,
    stroke: { width: stroke, colour, align: 'inside' },
  });
  return modPlates(tokens, {
    ...sizes,
    weight: tokens.labelWeight,
    ink: INK,
    spacing: '0.2em',
    plate: {
      type: 'group',
      children: [
        { ...frame('mod-edge', 2, shape.edgeColour), outlineEdge: { auto: true } },
        frame('mod-line', 1, RULE),
      ],
    },
    speed: { lead: 8, width: 68 },
  });
}

const CORNER = {
  inset: 8,
  picture: 76,
  gap: 20,
  name: { baseline: 42, size: 54 },
  mods: { y: 56, width: 60, height: 30, size: 17, gap: 8 },
} as const;

/** The player in a corner: the picture at the edge of the frame, the name over the mods beside it. */
function lineCornerPlayer(tokens: SetTokens, shape: PairLines): StyleNode[] {
  const { inset, picture: side, gap, name } = CORNER;
  return cornerPlayer({
    inset,
    width: BOXES.horizontal.playerInfo.width,
    picture: { side, gap, node: picture(tokens, 0, side) },
    texts: ({ left, anchor, align, width, room }) => [
      slanted(
        playerName(tokens, {
          x: anchor,
          y: name.baseline,
          ...(align === undefined ? {} : { align }),
          size: name.size,
          weight: 400,
          room,
        }),
      ),
      fittedRow({
        id: 'line',
        fitId: 'line-fit',
        y: CORNER.mods.y,
        width,
        height: CORNER.mods.height,
        room,
        gap: 0,
        ...(left ? {} : { align: 'end' }),
        keeps: '50%',
        children: [mods(tokens, shape, CORNER.mods)],
      }),
    ],
  });
}

const failedWords = (tokens: SetTokens, at: FailedAt): StyleNode =>
  slanted(
    words(tokens, {
      id: 'failed',
      text: '',
      x: at.x,
      y: centredOn(at.y, at.size),
      size: at.size,
      weight: 400,
      colour: ACCENT,
      font: 'theme.display',
      ...displayFace(tokens),
    }),
  );

const LINE = {
  picture: 48,
  gap: 12,
  name: { size: 42 },
  mods: { width: 60, height: 40, size: 28, gap: 6 },
} as const;

/** The player in one centred row, the picture at the outer end of it: mirrored for the other play. */
function lineLinePlayer(tokens: SetTokens, shape: PairLines): StyleNode[] {
  const { width, height } = BOXES.vertical.playerInfo;
  const { picture: side, gap, name } = LINE;
  const plates = LINE.mods;
  const taken = modsRoom({ ...plates, speed: { lead: 8, width: 68 } });
  return bySide((of) => {
    const parts: StyleNode[] = [
      picture(tokens, (height - side) / 2, side),
      slanted(
        playerName(tokens, {
          x: 0,
          y: centredOn(height / 2, name.size),
          size: name.size,
          weight: 400,
          room: `max(120, ${width - side - 2 * gap} - (${beside(FAILED_ROOM, taken)}))`,
        }),
      ),
      { ...mods(tokens, shape, plates), y: (height - plates.height) / 2, optional: FAILED },
      failedLine(failedWords(tokens, { x: 0, y: height / 2, size: FAILED_SIZE.vertical })),
    ];
    return centredLine({ width, height }, gap, of === 'left' ? parts : [...parts].reverse());
  });
}

interface Figures {
  readonly height: number;
  readonly size: number;
}

const FIGURES: Readonly<Record<PairShape, Figures>> = {
  horizontal: { height: 44, size: 30 },
  vertical: { height: 44, size: 29 },
};

/** Between the accuracy, the combo and the misses, and within them, as shares of the size. */
const SPACES = { figures: 0.8, grade: 0.3, count: 0.45 } as const;

function figures(tokens: SetTokens, shape: PairLines, { height, size }: Figures): StyleNode[] {
  const y = centredOn(height / 2, size);
  const word = (id: string, text: string, more: Partial<Words> = {}): StyleNode =>
    words(tokens, { id, text, y, size, weight: tokens.numberWeight, ...more });
  return [
    rowOf('accurate', height, Math.round(size * SPACES.grade), [
      rowOf('percent', height, 0, [
        word('accuracy', '{accuracy.text}'),
        word('percent-mark', '%', { colour: ACCENT }),
      ]),
      { ...word('grade', '{grade}', { weight: 600 }), visible: 'grade != null' },
    ]),
    word('combo', `{thousands(combo)}${tokens.counters.comboMark}`),
    rowOf('missed', height, Math.round(size * SPACES.count), [
      caps(tokens, {
        id: 'miss-label',
        text: 'Miss',
        y,
        size,
        weight: tokens.labelWeight,
        colour: muted(shape),
      }),
      word('misses', '{count.miss}'),
    ]),
  ];
}

const HEAD = {
  title: { baseline: 55.75, size: 50, floor: 0.62, room: 620 },
  line: { baseline: 89.8, size: 22, gap: 12, star: 8 },
} as const;

/** The star, the rating, a dot and the difficulty, in capitals. */
function songLine(
  tokens: SetTokens,
  shape: PairLines,
  at: { readonly baseline: number; readonly size: number; readonly room: number },
): StyleNode[] {
  const { baseline, size, room } = at;
  const colour = muted(shape);
  const radius = size * 0.4;
  const spaced = (node: StyleNode): StyleNode => ({
    ...node,
    uppercase: 'theme.uppercase',
    letterSpacing: '0.2em',
  });
  const version = songDifficulty(tokens, {
    x: 0,
    y: baseline,
    size,
    weight: tokens.labelWeight,
    colour,
    room,
    floor: size < SMALLEST ? 0.8 : SMALLEST / size,
    bare: true,
  });
  return [
    {
      type: 'group',
      id: 'rating',
      visible: STARS_SHOWN,
      hug: true,
      children: [
        songStar(radius, baseline - size * 0.36, radius, colour),
        spaced({
          ...songStars(tokens, { x: radius * 2 + size * 0.4, y: baseline, size }),
          weight: tokens.labelWeight,
          colour,
        }),
      ],
    },
    {
      ...words(tokens, { id: 'dot', text: '·', y: baseline, size, weight: 500, colour }),
      visible: `(${STARS_SHOWN}) and (${DIFFICULTY_SHOWN})`,
    },
    spaced(version),
  ];
}

function headSong(tokens: SetTokens, shape: PairLines): StyleNode[] {
  const { width, height } = BOXES.horizontal.mapInfo;
  const { title, line } = HEAD;
  return [
    slanted(
      songTitle(tokens, {
        x: width / 2,
        y: title.baseline,
        align: 'center',
        size: title.size,
        weight: 400,
        room: title.room,
        floor: title.floor,
      }),
    ),
    fittedRow({
      id: 'line',
      fitId: 'line-fit',
      width,
      height,
      room: title.room,
      gap: line.gap,
      align: 'center',
      keeps: '84%',
      children: songLine(tokens, shape, { baseline: line.baseline, size: line.size, room: 420 }),
    }),
  ];
}

const STRIP = {
  baseline: 30,
  title: { size: 34, room: 440 },
  line: { size: 28, gap: 14, room: 270 },
  gap: 28,
  rule: { y: 42, height: 2 },
} as const;

/** The title and the rating side by side over a rule as wide as the two. */
function stripSong(tokens: SetTokens, shape: PairLines): StyleNode[] {
  const { width, height } = BOXES.vertical.mapInfo;
  const { baseline, title, line, gap, rule } = STRIP;
  const name = slanted(
    songTitle(tokens, {
      x: 0,
      y: baseline,
      size: title.size,
      weight: 400,
      room: title.room,
      floor: SMALLEST / title.size,
    }),
  );
  const over = (id: string, y: number, high: number, fill: string): StyleNode => ({
    type: 'rect',
    id,
    y,
    width: '100%',
    height: high,
    fill,
  });
  return [
    centredLine({ width, height }, 0, [
      {
        type: 'group',
        id: 'headed',
        hug: true,
        height,
        children: [
          { type: 'rect', id: 'strut', width: 0, height },
          {
            ...over('rule-edge', rule.y - 1.5, rule.height + 3, shape.edgeColour),
            outlineEdge: { auto: true },
          },
          over('rule', rule.y, rule.height, INK),
          rowOf('words', height, gap, [
            name,
            rowOf('rated', height, line.gap, songLine(tokens, shape, { baseline, ...line })),
          ]),
        ],
      },
    ]),
  ];
}

const DESCRIPTIONS = {
  horizontal: {
    comparison:
      'The pp of two plays either side of a line, standing on a thin rule: the figure of the play ahead is larger and in the accent, the other smaller and quieter, the difference under the rule.',
    playerInfo:
      'The player of one of two plays in a corner: the profile picture, and the name over the mods in thin frames.',
    accuracy:
      'The accuracy of one of two plays with its grade, the combo and the misses, in one row.',
    mapInfo: 'The title over the star rating and the difficulty, centred between two players.',
  },
  vertical: {
    comparison:
      'The pp of two plays one standing on a line across the picture and one hanging from it: the figure of the play ahead is larger and in the accent, the difference beside it.',
    playerInfo:
      'The player of one of two plays in a centred row: the profile picture at its outer end, the name and the mods.',
    accuracy:
      'The accuracy of one of two plays with its grade, the combo and the misses, in one centred row.',
    mapInfo: 'The title, the star rating and the difficulty in one centred row over a rule.',
  },
} as const;

export function linePairDrawing(shape: PairLines): PairDrawing {
  return {
    boxes: BOXES,
    failed: {
      line: failedWords,
      size: FAILED_SIZE,
      middle: 962,
      margin: 60,
      pp: 0.6,
      picture: 0.55,
    },
    describes: DESCRIPTIONS,
    platedSong: [],
    bareComparison: true,
    mirrored: true,
    vars: (of) => {
      const { level, gains, gives } = of === 'horizontal' ? WIDE.size : TALL.size;
      const size = (side: Side): string =>
        `${level} + (${leads(side)} ? ${gains} : var(--leader) != 'none' ? -${gives} : 0) * var(--lead)`;
      return { leftSize: size('left'), rightSize: size('right') };
    },
    comparison: (tokens, of) =>
      of === 'vertical' ? overEachOther(tokens, shape) : besideEachOther(tokens, shape),
    player: (tokens, of) =>
      of === 'vertical' ? lineLinePlayer(tokens, shape) : lineCornerPlayer(tokens, shape),
    figures: (tokens, of): FigureRow => ({
      gap: Math.round(FIGURES[of].size * SPACES.figures),
      children: figures(tokens, shape, FIGURES[of]),
    }),
    song: (tokens, of) => (of === 'vertical' ? stripSong(tokens, shape) : headSong(tokens, shape)),
  };
}
