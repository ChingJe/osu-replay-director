/** Block for two plays: a block of pp for each, the one that leads taller and filled with the accent. */

import type { StyleNode } from '../../../types.ts';
import { onChip } from '../../shared.ts';
import { plateInk, platePalette, setText } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { PairBlocks } from '../variant-token-types.ts';
import { fittedRow, onBaseline } from '../vertical/geometry.ts';
import {
  DIFFICULTY_SHOWN,
  STARS_SHOWN,
  playerName,
  playerPicture,
  songDifficulty,
  songStar,
  songTitle,
} from '../vertical/top-parts.ts';
import { centredLine, cornerPlayer } from './around.ts';
import {
  GAP_TEXT,
  PP_ONLY,
  SCORED,
  SIDES,
  figureText,
  leads,
  lit,
  onLit,
  unitAfter,
} from './compare-vars.ts';
import type { Side } from './compare-vars.ts';
import type { FailedAt, FigureRow, PairDrawing } from './drawing.ts';
import { FAILED, beside, failedLine } from './failed.ts';
import { centredOn, rowOf } from './geometry.ts';
import type { PairBoxes, PairShape } from './geometry.ts';
import {
  EDGE,
  EDGE_WIDTH,
  cap,
  edgeOf,
  modPlates,
  modsRoom,
  ruleAcross,
  SMALLEST,
} from './parts.ts';
import type { ModPlates } from './parts.ts';

const FAILED_SIZE = { horizontal: 36, vertical: 32 } as const;

/** The width the line of a failed play takes from the name in a vertical video, px. */
const FAILED_ROOM = 185;

const BOXES = {
  horizontal: {
    comparison: { x: 654, y: 130, width: 600, height: 934 },
    playerInfo: { x: 16, y: 14, width: 574, height: 120 },
    accuracy: { x: 24, y: 988, width: 600, height: 68 },
    mapInfo: { x: 660, y: 22, width: 600, height: 104 },
  },
  vertical: {
    comparison: { x: 0, y: 898.2, width: 1080, height: 133 },
    // Eight px taller than its row: the framed picture grows on a miss.
    playerInfo: { x: 200, y: 193, width: 680, height: 64 },
    accuracy: { x: 200, y: 249, width: 680, height: 44 },
    mapInfo: { x: 72, y: 131, width: 936, height: 44 },
  },
} as const satisfies PairBoxes;

const SURFACE = 'theme.surface';
const ACCENT = 'theme.accent';
const WEIGHT = 900;

interface Words {
  readonly id: string;
  readonly text: string;
  readonly x?: number | string;
  readonly y: number | string;
  readonly size: number | string;
  readonly weight?: number;
  readonly colour?: string;
  readonly spacing?: number;
}

/** A text in the capitals of the set, as high as they are. */
function words(tokens: SetTokens, { weight, spacing, ...spec }: Words): StyleNode {
  return cap(
    onBaseline(
      setText(tokens, {
        ...spec,
        weight: weight ?? tokens.primaryWeight,
        uppercase: true,
        ...(spacing === undefined ? {} : { letterSpacing: `${spacing}em` }),
      }),
    ),
  );
}

interface Cell {
  readonly id: string;
  readonly fill: string;
  readonly height: number;
  /** The room either side of the words; the words are written at this `x`. */
  readonly pad: number;
  readonly y?: number;
  readonly minWidth?: number;
  readonly visible?: string;
  /** A rule in the accent along its top. */
  readonly rule?: number;
}

/** A block as wide as its words need. */
function cell(spec: Cell, content: readonly StyleNode[]): StyleNode {
  const { id, height, pad, minWidth, visible } = spec;
  const over = (part: string, high: number, fill: string): StyleNode => ({
    type: 'rect',
    id: `${id}-${part}`,
    width: '100%',
    height: high,
    fill,
  });
  return {
    type: 'group',
    id: `${id}-cell`,
    ...(spec.y === undefined ? {} : { y: spec.y }),
    ...(visible === undefined ? {} : { visible }),
    hug: true,
    padding: [0, pad, 0, pad],
    ...(minWidth === undefined ? {} : { minWidth, centerX: true }),
    children: [
      // What the block hugs is as high as this, whatever the words reach.
      { type: 'rect', id: `${id}-strut`, x: pad, width: 0, height },
      over('block', height, spec.fill),
      ...(spec.rule === undefined ? [] : [over('rule', spec.rule, ACCENT)]),
      ...content,
    ],
  };
}

/** Whether the block of `side` is filled with the accent enough to be a colour of its own. */
const filled = (side: Side): string => `var(--${side}Lit) >= 0.5`;

const WIDE = {
  divider: { x: 300, y: 1.5, width: 12, height: 768.5 },
  /** The blocks of pp: `tall` with no lead, more for the leader and less for the other at a whole one. */
  block: { x: { left: 0, right: 312 }, width: 288, tall: 104, gains: 40, gives: 22, rule: 5 },
  figure: { size: 84, unit: 0.42, least: 28, gap: 8, room: 250 },
  gap: { height: 50, over: 6, pad: 15, least: 140, size: 38, rule: 5 },
} as const;

interface FigureAt {
  readonly side: Side;
  readonly size: string;
  readonly unitSize: string;
  readonly baseline: string;
}

function ppWords(tokens: SetTokens, shape: PairBlocks, at: FigureAt): StyleNode[] {
  const { side, size, unitSize, baseline } = at;
  return [
    words(tokens, {
      id: `${side}-pp`,
      text: figureText(side),
      y: baseline,
      size,
      weight: WEIGHT,
      colour: onLit(side, shape.ink, 'theme.text'),
    }),
    {
      ...words(tokens, {
        id: `${side}-unit`,
        text: tokens.units.pp.trim(),
        y: baseline,
        size: unitSize,
        colour: onLit(side, shape.ink, ACCENT),
      }),
      visible: PP_ONLY,
    },
  ].map((node) => onChip(node, filled(side)));
}

function besideEachOther(tokens: SetTokens, shape: PairBlocks): StyleNode[] {
  const { divider, block, figure, gap } = WIDE;
  const { height } = BOXES.horizontal.comparison;
  const blockOf = (side: Side): StyleNode => {
    const tall = `var(--${side}Tall)`;
    const size = `min(${figure.size}, (${tall} - 13.5) / 0.86)`;
    return {
      type: 'group',
      id: `${side}-column`,
      x: block.x[side],
      y: `${height} - ${tall}`,
      children: [
        { type: 'rect', id: `${side}-block`, width: block.width, height: tall, fill: SURFACE },
        {
          type: 'rect',
          id: `${side}-fill`,
          width: block.width,
          height: tall,
          fill: ACCENT,
          opacity: `var(--${side}Lit)`,
        },
        { type: 'rect', id: `${side}-top`, width: block.width, height: block.rule, fill: ACCENT },
        fittedRow({
          id: `${side}-line`,
          fitId: `${side}-fit`,
          width: block.width,
          height: block.tall + block.gains,
          room: figure.room,
          gap: figure.gap,
          align: 'center',
          keeps: '50%',
          children: ppWords(tokens, shape, {
            side,
            size,
            unitSize: `max(${figure.least}, ${figure.unit} * ${size})`,
            // The comma of a score hangs under the line: the figure stands a little higher.
            baseline: `${tall} / 2 + (${SCORED} ? -0.5 : 2.5) + 0.29 * ${size}`,
          }),
        }),
      ],
    };
  };
  const gapOf = (side: Side): StyleNode => ({
    type: 'group',
    id: `${side}-ahead`,
    visible: leads(side),
    x: block.x[side],
    y: `${height - block.tall - gap.height - gap.over} - ${block.gains} * var(--lead)`,
    width: block.width,
    height: gap.height,
    layout: { direction: 'row', gap: 0, ...(side === 'right' ? { align: 'end' } : {}) },
    children: [
      cell(
        {
          id: `${side}-ahead`,
          fill: SURFACE,
          height: gap.height,
          pad: gap.pad,
          minWidth: gap.least,
          rule: gap.rule,
        },
        [
          words(tokens, {
            id: `${side}-gap`,
            text: `${GAP_TEXT}${unitAfter(tokens.units.pp)}`,
            x: gap.pad,
            y: centredOn(gap.height / 2 + 1.5, gap.size),
            size: gap.size,
            colour: ACCENT,
          }),
        ],
      ),
    ],
  });
  return [
    edgeOf('divider', divider),
    { type: 'rect', id: 'divider', ...divider, fill: 'theme.text' },
    ...SIDES.map(blockOf),
    ...SIDES.map(gapOf),
  ];
}

const TALL = {
  width: 1080,
  /** The band between the plays, its two rules included. */
  height: 130,
  rule: 5,
  /** Each row with no lead, and what the leader takes of the other at a whole one. */
  row: 60,
  takes: 10,
  figure: { size: 54, share: 0.8, unit: 0.42, least: 28, gap: 8 },
  gap: { size: 34, lead: 26, room: 680 },
} as const;

function overEachOther(tokens: SetTokens, shape: PairBlocks): StyleNode[] {
  const { width, height, rule, figure, gap } = TALL;
  const rules = { fill: 'theme.text', edge: EDGE };
  const top: Readonly<Record<Side, string>> = {
    left: `${rule}`,
    right: `${rule} + var(--leftTall)`,
  };
  const rowFill = (side: Side): StyleNode => ({
    type: 'rect',
    id: `${side}-fill`,
    y: top[side],
    width,
    height: `var(--${side}Tall)`,
    fill: ACCENT,
    opacity: `var(--${side}Lit)`,
  });
  const lineOf = (side: Side): StyleNode => {
    const middle = `${top[side]} + var(--${side}Tall) / 2`;
    const size = `min(${figure.size}, var(--${side}Tall) * ${figure.share})`;
    const figures = ppWords(tokens, shape, {
      side,
      size,
      unitSize: `max(${figure.least}, ${figure.unit} * ${size})`,
      baseline: `${middle} + 0.355 * ${size}`,
    });
    return fittedRow({
      id: `${side}-line`,
      fitId: `${side}-fit`,
      width,
      height,
      room: gap.room,
      gap: gap.lead,
      align: 'center',
      keeps: '50%',
      children: [
        rowOf(`${side}-figure`, height, figure.gap, figures),
        {
          ...onChip(
            words(tokens, {
              id: `${side}-gap`,
              text: GAP_TEXT,
              y: `${middle} + ${centredOn(0, gap.size)}`,
              size: gap.size,
              colour: onLit(side, shape.ink, ACCENT),
            }),
            filled(side),
          ),
          visible: leads(side),
        },
      ],
    });
  };
  const over = ruleAcross('rule-top', { y: 0, width, height: rule }, rules);
  const under = ruleAcross('rule-bottom', { y: height - rule, width, height: rule }, rules);
  return [
    // The edges lie under the blocks, so that they show on the outer side of each rule alone.
    over.edge,
    under.edge,
    { type: 'rect', id: 'band', width, height, fill: SURFACE },
    ...SIDES.map(rowFill),
    over.rule,
    under.rule,
    ...SIDES.map(lineOf),
  ];
}

/** A profile picture framed by a block with a bar of the accent under it, `side` px square. */
function framed(tokens: SetTokens, y: number, side: number): StyleNode {
  const frame = 6;
  const inner = side - 2 * frame;
  return playerPicture(tokens, {
    x: frame,
    y: y + frame,
    side: inner,
    radius: 0,
    initial: { size: Math.max(SMALLEST, Math.round(inner * 0.55)), weight: WEIGHT },
    edge: 4,
    under: [
      {
        type: 'rect',
        id: 'picture-frame',
        x: -frame,
        y: -frame,
        width: side,
        height: side,
        fill: SURFACE,
      },
      {
        type: 'rect',
        id: 'picture-bar',
        x: -frame,
        y: inner,
        width: side,
        height: frame,
        fill: ACCENT,
      },
    ],
  });
}

const mods = (
  tokens: SetTokens,
  sizes: Pick<ModPlates, 'width' | 'height' | 'size'>,
): ModPlates => {
  const fill = platePalette(tokens).raised;
  const speed = 80;
  return {
    ...sizes,
    gap: 4,
    radius: 0,
    fill,
    speed: {
      lead: 4,
      width: speed,
      plate: { type: 'rect', width: speed, height: sizes.height, fill },
    },
  };
};

function nameCell(
  tokens: SetTokens,
  at: { readonly height: number; readonly pad: number; readonly size: number },
  room: number | string,
): StyleNode {
  const name = playerName(tokens, {
    x: at.pad,
    y: centredOn(at.height / 2, at.size),
    size: at.size,
    weight: tokens.primaryWeight,
    room,
  });
  return cell(
    {
      id: 'name',
      fill: SURFACE,
      height: at.height,
      pad: at.pad,
      visible: 'var(--name) and player.name != null',
    },
    [cap({ ...name, uppercase: true, letterSpacing: '0.06em' })],
  );
}

const CORNER = {
  inset: 8,
  picture: 104,
  gap: 4,
  name: { height: 62, pad: 16, size: 46 },
  mods: { y: 66, width: 56, height: 38, size: 24 },
} as const;

/** The player in a corner: the framed picture, the name on a block, the mods under it. */
function blockCornerPlayer(tokens: SetTokens): StyleNode[] {
  const { inset, picture, gap, name } = CORNER;
  const plates = mods(tokens, CORNER.mods);
  return cornerPlayer({
    inset,
    width: BOXES.horizontal.playerInfo.width,
    picture: { side: picture, gap, node: framed(tokens, 0, picture) },
    texts: ({ left, width, room }) => {
      const line = (id: string, y: number, height: number, child: StyleNode): StyleNode =>
        fittedRow({
          id,
          fitId: `${id}-fit`,
          y,
          width,
          height,
          room: width,
          gap: 0,
          ...(left ? {} : { align: 'end' as const }),
          keeps: '50%',
          children: [child],
        });
      return [
        line('named', 0, name.height, nameCell(tokens, name, room - 2 * name.pad)),
        line('line', CORNER.mods.y, CORNER.mods.height, modPlates(tokens, plates)),
      ];
    },
  });
}

const failedWords = (tokens: SetTokens, at: FailedAt): StyleNode => ({
  ...words(tokens, {
    id: 'failed',
    text: '',
    x: at.x,
    y: centredOn(at.y, at.size),
    size: at.size,
    weight: 800,
    colour: 'theme.judgement.miss',
  }),
  outline: { width: EDGE_WIDTH, colour: EDGE },
});

const LINE = {
  picture: 50,
  gap: 6,
  name: { height: 50, pad: 15, size: 40 },
  mods: { width: 48, height: 40, size: 28 },
} as const;

/** The player in one centred row: the framed picture, the name on a block, the mods. */
function blockLinePlayer(tokens: SetTokens): StyleNode[] {
  const { width, height } = BOXES.vertical.playerInfo;
  const { picture, gap, name } = LINE;
  const plates = mods(tokens, LINE.mods);
  const room = `max(120, ${width - picture - 2 * gap - 2 * name.pad} - (${beside(FAILED_ROOM, modsRoom(plates))}))`;
  return [
    centredLine({ width, height }, gap, [
      // A row is laid out by the widths of its parts: the frame reaches past the picture itself.
      {
        type: 'group',
        id: 'framed',
        visible: 'var(--avatar)',
        y: (height - picture) / 2,
        width: picture,
        height: picture,
        children: [framed(tokens, 0, picture)],
      },
      { ...nameCell(tokens, name, room), y: (height - name.height) / 2 },
      { ...modPlates(tokens, plates), y: (height - LINE.mods.height) / 2, optional: FAILED },
      failedLine(failedWords(tokens, { x: 0, y: height / 2, size: FAILED_SIZE.vertical })),
    ]),
  ];
}

interface Figures {
  readonly y: number;
  readonly height: number;
  readonly size: number;
  /** Either side of the accuracy, the grade, the combo and the misses. */
  readonly pads: readonly [number, number, number, number];
}

const FIGURES: Readonly<Record<PairShape, Figures>> = {
  horizontal: { y: 0, height: 68, size: 36, pads: [13, 11, 14, 16] },
  vertical: { y: 3, height: 38, size: 30, pads: [12, 12, 12, 12] },
};

const FIGURE_GAP = 4;

/** The accuracy on a light block, the grade, the combo and the misses on dark ones. */
function figures(tokens: SetTokens, pair: PairBlocks, shape: PairShape): StyleNode[] {
  const { y, height, size, pads } = FIGURES[shape];
  const baseline = centredOn(height / 2, size);
  const word = (id: string, text: string, more: Partial<Words> = {}): StyleNode =>
    words(tokens, { id, text, y: baseline, size, ...more });
  const block = (
    id: string,
    pad: number,
    content: readonly StyleNode[],
    more: Partial<Cell> & { readonly between?: number } = {},
  ): StyleNode => {
    const { between, ...rest } = more;
    const inside: readonly StyleNode[] =
      between === undefined
        ? content.map((node) => ({ ...node, x: pad }))
        : [{ ...rowOf(`${id}-words`, height, between, content), x: pad }];
    return cell({ id, fill: SURFACE, height, pad, y, ...rest }, inside);
  };
  return [
    block(
      'accurate',
      pads[0],
      [onChip(word('accuracy', '{accuracy.text}%', { colour: plateInk('theme.text', pair.ink) }))],
      { fill: 'theme.text' },
    ),
    block('graded', pads[1], [word('grade', '{grade}', { colour: ACCENT, weight: WEIGHT })], {
      visible: 'grade != null',
    }),
    block(
      'combo',
      pads[2],
      [
        word('combo', '{thousands(combo)}'),
        word('combo-mark', tokens.counters.comboMark, { colour: ACCENT }),
      ],
      { between: 2 },
    ),
    block(
      'missed',
      pads[3],
      [
        word('miss-label', 'Miss', {
          size: Math.max(shape === 'vertical' ? SMALLEST : 0, size * 0.72),
          colour: 'theme.judgement.miss',
          spacing: 0.12,
        }),
        word('misses', '{count.miss}'),
      ],
      { between: 9 },
    ),
  ];
}

const HEAD = {
  stars: { width: 138, star: { x: 28, radius: 16 }, number: 92, size: 38 },
  title: { height: 66, size: 42, floor: 0.68, pad: 16 },
  difficulty: { height: 38, size: 24, floor: 0.7, pad: 12 },
} as const;

/** The star rating on the accent, the title beside it, the difficulty under the title. */
function headSong(tokens: SetTokens, shape: PairBlocks): StyleNode[] {
  const { width } = BOXES.horizontal.mapInfo;
  const { stars, title, difficulty } = HEAD;
  const ink = plateInk(ACCENT, shape.ink);
  // Two figures before the point need a wider block.
  const wider = `19 * max(0, length(beatmap.stars.text ?? '') - 4)`;
  const rated = `${stars.width} + ${wider}`;
  const left = `(${STARS_SHOWN} ? ${rated} : 0)`;
  const rest = `(${width} - ${left})`;
  const centre = `${left} + ${rest} / 2`;
  const block = (id: string, y: number, height: number, fill: string): StyleNode => ({
    type: 'rect',
    id,
    x: left,
    y,
    width: rest,
    height,
    fill,
  });
  const name = songTitle(tokens, {
    x: centre,
    y: centredOn(title.height / 2, title.size),
    align: 'center',
    size: title.size,
    weight: tokens.primaryWeight,
    room: `${rest} - ${2 * title.pad}`,
    floor: title.floor,
  });
  const version = songDifficulty(tokens, {
    x: centre,
    y: centredOn(title.height + difficulty.height / 2, difficulty.size),
    align: 'center',
    size: difficulty.size,
    weight: tokens.primaryWeight,
    colour: 'theme.muted',
    room: `${rest} - ${2 * difficulty.pad}`,
    floor: difficulty.floor,
    bare: true,
  });
  return [
    {
      type: 'group',
      id: 'rating',
      visible: STARS_SHOWN,
      children: [
        { type: 'rect', id: 'stars-block', width: rated, height: title.height, fill: ACCENT },
        songStar(stars.star.x, title.height / 2, stars.star.radius, ink),
        {
          ...onChip(
            words(tokens, {
              id: 'stars',
              text: '{beatmap.stars.text}',
              x: `${stars.number} + ${wider} / 2`,
              y: centredOn(title.height / 2, stars.size),
              size: stars.size,
              colour: ink,
            }),
          ),
          align: 'center',
          maxWidth: `${2 * (stars.width - stars.number)} + ${wider}`,
          shrink: 'both',
        },
      ],
    },
    block('title-block', 0, title.height, SURFACE),
    cap({ ...name, uppercase: true }),
    {
      ...block('difficulty-block', title.height, difficulty.height, platePalette(tokens).raised),
      visible: DIFFICULTY_SHOWN,
    },
    onChip(cap({ ...version, uppercase: true, letterSpacing: '0.12em' })),
  ];
}

const STRIP = {
  stars: { least: 108, pad: 12, size: 32 },
  title: { room: 484, pad: 18, size: 34 },
  difficulty: { room: 228, pad: 16, size: 28 },
} as const;

/** The star rating, the title and the difficulty as three blocks side by side. */
function stripSong(tokens: SetTokens, shape: PairBlocks): StyleNode[] {
  const { width, height } = BOXES.vertical.mapInfo;
  const { stars, title, difficulty } = STRIP;
  const baseline = (size: number): number => centredOn(height / 2 + 1, size);
  const name = songTitle(tokens, {
    x: title.pad,
    y: baseline(title.size),
    size: title.size,
    weight: tokens.primaryWeight,
    room: title.room,
    floor: SMALLEST / title.size,
  });
  const version = songDifficulty(tokens, {
    x: difficulty.pad,
    y: baseline(difficulty.size),
    size: difficulty.size,
    weight: tokens.primaryWeight,
    colour: 'theme.muted',
    room: difficulty.room,
    floor: SMALLEST / difficulty.size,
    bare: true,
  });
  return [
    centredLine({ width, height }, 0, [
      cell(
        {
          id: 'rating',
          fill: ACCENT,
          height,
          pad: stars.pad,
          minWidth: stars.least,
          visible: STARS_SHOWN,
        },
        [
          onChip(
            words(tokens, {
              id: 'stars',
              text: '{beatmap.stars.text}',
              x: stars.pad,
              y: baseline(stars.size),
              size: stars.size,
              colour: plateInk(ACCENT, shape.ink),
            }),
          ),
        ],
      ),
      cell({ id: 'titled', fill: SURFACE, height, pad: title.pad }, [
        cap({ ...name, uppercase: true }),
      ]),
      cell(
        {
          id: 'versioned',
          fill: platePalette(tokens).raised,
          height,
          pad: difficulty.pad,
          visible: DIFFICULTY_SHOWN,
        },
        [onChip(cap({ ...version, uppercase: true, letterSpacing: '0.12em' }))],
      ),
    ]),
  ];
}

const DESCRIPTIONS = {
  horizontal: {
    comparison:
      'A block of pp for each of two plays either side of a line: the block of the play ahead is taller and filled with the accent, the difference on a block over it.',
    playerInfo:
      'The player of one of two plays in a corner: the framed profile picture, the name on a block and the mods under it.',
    accuracy:
      'The accuracy of one of two plays with its grade, the combo and the misses, as blocks side by side.',
    mapInfo:
      'The star rating, the title and the difficulty on blocks, centred between two players.',
  },
  vertical: {
    comparison:
      'The pp of two plays in two rows between two rules: the row of the play ahead is taller and filled with the accent, the difference beside its pp.',
    playerInfo:
      'The player of one of two plays in a centred row: the framed profile picture, the name on a block and the mods.',
    accuracy:
      'The accuracy of one of two plays with its grade, the combo and the misses, as blocks in one centred row.',
    mapInfo: 'The star rating, the title and the difficulty as blocks in one centred row.',
  },
} as const;

export function blockPairDrawing(pair: PairBlocks): PairDrawing {
  return {
    boxes: BOXES,
    failed: {
      line: failedWords,
      size: FAILED_SIZE,
      middle: 952,
      margin: 24,
      pp: 0.6,
      picture: 0.55,
    },
    describes: DESCRIPTIONS,
    platedSong: ['horizontal', 'vertical'],
    platedTexts: ['playerInfo', 'accuracy'],
    vars: (shape) => {
      const { tall, gains, gives } = WIDE.block;
      const { row, takes } = TALL;
      const trails = (side: Side): string => `var(--leader) != 'none' and not (${leads(side)})`;
      const heights =
        shape === 'horizontal'
          ? {
              leftTall: `${tall} + (${leads('left')} ? ${gains} : ${trails('left')} ? -${gives} : 0) * var(--lead)`,
              rightTall: `${tall} + (${leads('right')} ? ${gains} : ${trails('right')} ? -${gives} : 0) * var(--lead)`,
            }
          : {
              leftTall: `${row} + (${leads('left')} ? ${takes} : ${leads('right')} ? -${takes} : 0) * var(--lead)`,
              rightTall: `${2 * row} - var(--leftTall)`,
            };
      return { ...heights, leftLit: lit('left'), rightLit: lit('right') };
    },
    comparison: (tokens, shape) => [
      {
        type: 'group',
        id: 'plays',
        ...(shape === 'vertical' ? { y: EDGE_WIDTH } : {}),
        children:
          shape === 'vertical' ? overEachOther(tokens, pair) : besideEachOther(tokens, pair),
      },
    ],
    player: (tokens, shape) =>
      shape === 'vertical' ? blockLinePlayer(tokens) : blockCornerPlayer(tokens),
    figures: (tokens, shape): FigureRow => ({
      gap: FIGURE_GAP,
      children: figures(tokens, pair, shape),
    }),
    song: (tokens, shape) =>
      shape === 'vertical' ? stripSong(tokens, pair) : headSong(tokens, pair),
  };
}
