/** Visor for two plays: corner brackets round each thing, and a scale the difference is read on. */

import type { StyleNode } from '../../../types.ts';
import { cornerMarks } from '../../shared.ts';
import { modColour } from '../bracket-mods.ts';
import { setText } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { PairBrackets } from '../variant-token-types.ts';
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
import { centredLine, cornerPlayer } from './around.ts';
import { GAP_TEXT, PP_ONLY, SIDES, figureText, leads, unitAfter } from './compare-vars.ts';
import type { Side } from './compare-vars.ts';
import type { FailedAt, FigureRow, PairDrawing } from './drawing.ts';
import { FAILED, beside, failedLine } from './failed.ts';
import { centredOn, rowOf } from './geometry.ts';
import type { PairBoxes, PairShape } from './geometry.ts';
import { EDGE_WIDTH, modPlates, modsRoom, SMALLEST } from './parts.ts';
import type { ModPlates } from './parts.ts';

const FAILED_SIZE = { horizontal: 30, vertical: 30 } as const;

/** The width the line of a failed play takes from the name in a vertical video, px. */
const FAILED_ROOM = 245;

const BOXES = {
  horizontal: {
    comparison: { x: 24, y: 148, width: 1872, height: 864 },
    playerInfo: { x: 18, y: 16, width: 620, height: 124 },
    accuracy: { x: 30, y: 1020, width: 600, height: 40 },
    mapInfo: { x: 694, y: 28, width: 532, height: 110 },
  },
  vertical: {
    comparison: { x: 0, y: 668, width: 1080, height: 592 },
    playerInfo: { x: 200, y: 199, width: 680, height: 52 },
    accuracy: { x: 200, y: 251, width: 680, height: 42 },
    mapInfo: { x: 72, y: 131, width: 936, height: 46 },
  },
} as const satisfies PairBoxes;

const INK = 'theme.text';
const MUTED = 'theme.muted';
const ACCENT = 'theme.accent';
/** Between the letters, `em`: of names, and of everything else. */
const SPACING = { name: '0.1em', text: '0.06em' } as const;

interface Words {
  readonly id: string;
  readonly text: string;
  readonly x?: number | string;
  readonly y: number | string;
  readonly size: number;
  readonly weight?: number;
  readonly colour?: string;
}

/** A writing in spaced capitals. */
const words = (tokens: SetTokens, spec: Words): StyleNode => ({
  ...onBaseline(setText(tokens, { weight: tokens.numberWeight, ...spec })),
  uppercase: 'theme.uppercase',
  letterSpacing: SPACING.text,
});

/** A group of its own `width` by `height` with a mark at each of the `sides` it is given. */
const marks = (
  id: string,
  at: { x?: number; y?: number; width: number; height: number },
  mark: { length: number; stroke: number; colour: string },
  sides: 'left' | 'right' | 'both' = 'both',
): StyleNode => ({
  type: 'group',
  id,
  ...at,
  children: cornerMarks({ width: at.width, height: at.height, ...mark }, id).filter(
    (node) =>
      sides === 'both' ||
      String(node.id).endsWith(`-${sides}-h`) ||
      String(node.id).endsWith(`-${sides}-v`),
  ),
});

const rect = (
  id: string,
  x: number | string,
  y: number | string,
  width: number | string,
  height: number | string,
  fill: string,
): StyleNode => ({ type: 'rect', id, x, y, width, height, fill });

/** A round number of px, so that a place keeps the two decimals it is written with. */
const px = (value: number): number => Math.round(value * 100) / 100;

/** -1 to 1: how far towards the left or upper play, or the other one, the difference stands. */
const swingOf = (share: string): string => `(${leads('left')} ? -1 : 1) * ${share}`;

const SWING = swingOf('var(--lead)');

export interface Scale {
  /** How far the leader leads, 0 to 1, where it is not the whole of it yet. */
  readonly share?: string;
  readonly id: string;
  /** Zero, px of the box. */
  readonly x: number;
  readonly y: number;
  /** From zero to an end. */
  readonly reach: number;
  /** Which way the ticks and the pointer stand: up from a level scale, rightwards of a standing one. */
  readonly towards: 'up' | 'rightwards';
  readonly pointer: { readonly near: number; readonly far: number; readonly half: number };
  readonly ticks: string;
}

const TICKS = { each: 20, every: 5, zero: 26, major: 17, minor: 9 } as const;

/** Zero in the middle of a ruled scale, and a hollow pointer that stands at the difference. */
export function scale(spec: Scale): StyleNode[] {
  const { id, x, y, reach, towards, pointer, share = 'var(--lead)' } = spec;
  const level = towards === 'up';
  const across = (from: number, length: number, at: number, thick: number) =>
    level
      ? { x: px(x + at - thick / 2), y: px(y - from - length), width: thick, height: length }
      : {
          x: px(x + from),
          y: px(y + at - thick / 2),
          width: length,
          height: thick,
        };
  const tick = (index: number): StyleNode => {
    const length = index === 0 ? TICKS.zero : index % TICKS.every === 0 ? TICKS.major : TICKS.minor;
    return {
      type: 'rect',
      id: `${id}-tick-${index + TICKS.each}`,
      ...across(0, length, (index * reach) / TICKS.each, 2),
      fill: index === 0 ? INK : spec.ticks,
    };
  };
  const along = (part: string) => `${reach} * ${part}`;
  const lead = `var(--leader) == 'none' ? 0 : ${swingOf(share)}`;
  const bar = level
    ? rect(`${id}-reach`, `${x} + min(0, ${along(`(${lead})`)})`, y - 3, along(share), 6, ACCENT)
    : rect(`${id}-reach`, x - 3, `${y} + min(0, ${along(`(${lead})`)})`, 6, along(share), ACCENT);
  const { near, far, half } = pointer;
  const points: readonly (readonly [number, number])[] = level
    ? [
        [0, -near],
        [-half, -far],
        [half, -far],
      ]
    : [
        [near, 0],
        [far, -half],
        [far, half],
      ];
  return [
    rect(
      `${id}-rule`,
      level ? x - reach : x - 1,
      level ? y - 1 : y - reach,
      level ? 2 * reach : 2,
      level ? 2 : 2 * reach,
      spec.ticks,
    ),
    ...Array.from({ length: 2 * TICKS.each + 1 }, (_, i) => tick(i - TICKS.each)),
    bar,
    {
      type: 'polygon',
      id: `${id}-pointer`,
      x: level ? `${x} + ${along(`(${lead})`)}` : x,
      y: level ? y : `${y} + ${along(`(${lead})`)}`,
      points,
      stroke: { width: 3, colour: `var(--leader) == 'none' ? ${INK} : ${ACCENT}` },
    },
  ];
}

interface Figure {
  readonly size: number;
  readonly unit: number;
  readonly room: number;
  readonly gap: number;
}

/** The pp of a side and its unit, in the accent for the play ahead. */
function ppRow(
  tokens: SetTokens,
  side: Side,
  figure: Figure,
  at: { x: number; middle: number; align?: 'center' | 'end' },
): StyleNode {
  const height = Math.round(figure.size * 1.25);
  const baseline = centredOn(height / 2, figure.size);
  const word = (id: string, text: string, size: number, colour: string): StyleNode => ({
    ...words(tokens, { id, text, y: baseline, size, colour }),
    letterSpacing: '0em',
  });
  return fittedRow({
    id: `${side}-line`,
    fitId: `${side}-fit`,
    x: at.x,
    y: px(at.middle - height / 2),
    width: figure.room,
    height,
    room: figure.room,
    gap: figure.gap,
    ...(at.align === undefined ? {} : { align: at.align }),
    keeps: '50%',
    children: [
      word(`${side}-pp`, figureText(side), figure.size, `${leads(side)} ? ${ACCENT} : ${INK}`),
      { ...word(`${side}-unit`, tokens.units.pp, figure.unit, MUTED), visible: PP_ONLY },
    ],
  });
}

const gapWords = (
  tokens: SetTokens,
  spec: { x: number | string; y: number; size: number },
): StyleNode => ({
  ...words(tokens, {
    id: 'gap',
    text: `${GAP_TEXT}${unitAfter(` ${tokens.units.pp}`)}`,
    x: spec.x,
    y: centredOn(spec.y, spec.size),
    size: spec.size,
    colour: ACCENT,
  }),
  align: 'center',
  visible: "var(--leader) != 'none'",
});

const WIDE = {
  /** A playfield's brackets, px of the frame. */
  frame: { x: [30, 978], y: 154, width: 912, height: 684, length: 44, stroke: 3 },
  divider: { x: 960, width: 4, tick: { from: 164, every: 30, count: 23, length: 16 } },
  scale: { x: 960, y: 990, reach: 540, pointer: { near: 30, far: 58, half: 17 } },
  figure: { size: 84, unit: 30, room: 360, gap: 10, x: { left: 30, right: 1530 }, middle: 948 },
  gap: { y: 890, size: 44, between: [570, 1350] },
} as const;

function besideEachOther(tokens: SetTokens, shape: PairBrackets): StyleNode[] {
  const { x: left, y: top } = BOXES.horizontal.comparison;
  const { frame, divider, figure, gap } = WIDE;
  const dim = `alpha(${ACCENT}, ${shape.dim})`;
  const mark = { length: frame.length, stroke: frame.stroke, colour: ACCENT };
  const centre = divider.x - left;
  const [from, to] = gap.between;
  return [
    ...SIDES.map((side, i) =>
      marks(
        `${side}-frame`,
        {
          x: px(frame.x[i]! - left - frame.stroke / 2),
          y: px(frame.y - top - frame.stroke / 2),
          width: frame.width + frame.stroke,
          height: frame.height + frame.stroke,
        },
        mark,
      ),
    ),
    rect('divider', centre - divider.width / 2, frame.y - top, divider.width, frame.height, ACCENT),
    ...Array.from({ length: divider.tick.count }, (_, i) =>
      rect(
        `divider-tick-${i}`,
        centre - divider.tick.length / 2,
        px(divider.tick.from + i * divider.tick.every - top - 1.5),
        divider.tick.length,
        3,
        ACCENT,
      ),
    ),
    ...scale({
      ...WIDE.scale,
      id: 'scale',
      x: WIDE.scale.x - left,
      y: WIDE.scale.y - top,
      towards: 'up',
      ticks: dim,
    }),
    ...SIDES.map((side) =>
      ppRow(tokens, side, figure, {
        x: figure.x[side] - left,
        middle: figure.middle - top,
        ...(side === 'right' ? { align: 'end' as const } : {}),
      }),
    ),
    gapWords(tokens, {
      x: `max(${from - left}, min(${to - left}, ${centre} + ${WIDE.scale.reach} * ${SWING}))`,
      y: gap.y - top,
      size: gap.size,
    }),
  ];
}

const TALL = {
  /** Between the playfields, px of the frame. */
  middle: 964.7,
  line: { height: 4, ends: [390, 690], tick: { every: 30, from: 20, length: 12, width: 3 } },
  gap: { width: 272, height: 38, length: 12, stroke: 3, size: 34 },
  /** Left of the playfields, clear of what a platform cuts off the side of the picture. */
  scale: { x: 98, reach: 280, pointer: { near: 14, far: 32, half: 11 } },
  figure: { size: 46, unit: 28, room: 236, gap: 10, middle: { left: -48, right: 43 } },
} as const;

/** A ruled line across the picture that is zero, and a scale left of the playfields. */
function overEachOther(tokens: SetTokens, shape: PairBrackets): StyleNode[] {
  const { width, y: top } = BOXES.vertical.comparison;
  const { line, gap, figure } = TALL;
  const middle = px(TALL.middle - top);
  const { every, from, length } = line.tick;
  const half = (id: string, start: number, end: number): StyleNode[] => [
    // Over and under it alone: the line runs to the sides of the picture.
    {
      ...rect(
        `${id}-edge`,
        start,
        px(middle - line.height / 2 - EDGE_WIDTH),
        end - start,
        line.height + 2 * EDGE_WIDTH,
        shape.edgeColour,
      ),
      outlineEdge: { auto: true },
    },
    rect(id, start, px(middle - line.height / 2), end - start, line.height, ACCENT),
    ...Array.from({ length: Math.ceil((end - start - from - 10) / every) }, (_, i) =>
      rect(
        `${id}-tick-${i}`,
        start + from + i * every - line.tick.width / 2,
        px(middle - line.height / 2 - length),
        line.tick.width,
        length,
        ACCENT,
      ),
    ),
  ];
  return [
    ...half('line-before', 0, line.ends[0]),
    ...half('line-after', line.ends[1], width),
    marks(
      'gap-frame',
      {
        x: (width - gap.width) / 2,
        y: px(middle - gap.height / 2),
        width: gap.width,
        height: gap.height,
      },
      { length: gap.length, stroke: gap.stroke, colour: ACCENT },
    ),
    gapWords(tokens, { x: width / 2, y: middle, size: gap.size }),
    ...scale({ ...TALL.scale, id: 'scale', y: middle, towards: 'rightwards', ticks: MUTED }),
    ...SIDES.map((side) =>
      ppRow(tokens, side, figure, {
        x: (width - figure.room) / 2,
        middle: middle + figure.middle[side],
        align: 'center',
      }),
    ),
  ];
}

interface Picture {
  readonly side: number;
  /** Of the picture inside its marks. */
  readonly inside: number;
  readonly initial: number;
  readonly length: number;
}

/** The picture of a player inside four marks. */
function framedPicture(tokens: SetTokens, at: { y: number }, spec: Picture): StyleNode {
  const { side, inside, initial, length } = spec;
  return {
    type: 'group',
    id: 'framed',
    y: at.y,
    width: side,
    height: side,
    children: [
      playerPicture(tokens, {
        x: inside,
        y: inside,
        side: side - 2 * inside,
        radius: 0,
        initial: { size: initial, weight: tokens.numberWeight },
        edge: 4,
      }),
      marks('face', { width: side, height: side }, { length, stroke: 3, colour: ACCENT }),
    ],
  };
}

type ModSizes = Pick<ModPlates, 'width' | 'height' | 'size' | 'gap'> & {
  /** Of the plate of a speed; it stands `gap` px after its mod. */
  readonly speed: number;
};

/** The mods on dim plates, four marks round each. */
function mods(tokens: SetTokens, shape: PairBrackets, sizes: ModSizes): StyleNode {
  const colour = modColour(shape.classes, 'item.acronym');
  const plate = (id: string, mark: string, width: number): StyleNode => ({
    type: 'group',
    id,
    children: [
      rect(`${id}-bed`, 0, 0, width, sizes.height, `alpha(theme.surfaceSolid, ${shape.bed})`),
      marks(mark, { width, height: sizes.height }, { length: 9, stroke: 2, colour }),
    ],
  });
  const { width, height, size, gap, speed } = sizes;
  return modPlates(tokens, {
    width,
    height,
    size,
    gap,
    weight: tokens.numberWeight,
    ink: colour,
    spacing: SPACING.text,
    plate: plate('mod-plate', 'tag', sizes.width),
    speed: { lead: gap, width: speed, plate: plate('mod-speed-plate', 'pace', speed) },
  });
}

const CORNER = {
  inset: 12,
  picture: { side: 100, inside: 7, initial: 46, length: 24 },
  gap: 18,
  name: { middle: 26, size: 44, room: 440 },
  mods: { y: 64, width: 62, height: 32, size: 22, gap: 8, speed: 80 },
} as const;

/** The player in a corner: the picture at the edge of the frame, the name over the mods beside it. */
function markedCornerPlayer(tokens: SetTokens, shape: PairBrackets): StyleNode[] {
  const { inset, picture, gap, name } = CORNER;
  return cornerPlayer({
    inset,
    width: BOXES.horizontal.playerInfo.width,
    picture: { side: picture.side, gap, node: framedPicture(tokens, { y: 0 }, picture) },
    texts: ({ left, anchor, align, width, room }) => [
      {
        ...playerName(tokens, {
          x: anchor,
          y: centredOn(name.middle, name.size),
          ...(align === undefined ? {} : { align }),
          size: name.size,
          weight: tokens.numberWeight,
          room: Math.min(name.room, room),
        }),
        uppercase: 'theme.uppercase',
        letterSpacing: SPACING.name,
      },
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
  words(tokens, {
    id: 'failed',
    text: '',
    x: at.x,
    y: centredOn(at.y, at.size),
    size: at.size,
    colour: 'theme.judgement.miss',
  });

const LINE = {
  picture: { side: 48, inside: 5, initial: SMALLEST, length: 13 },
  gap: 10,
  name: { size: 36 },
  mods: { width: 46, height: 36, size: 28, gap: 4, speed: 86 },
} as const;

/** The player in one centred row. */
function markedLinePlayer(tokens: SetTokens, shape: PairBrackets): StyleNode[] {
  const { width, height } = BOXES.vertical.playerInfo;
  const { picture, gap, name } = LINE;
  const plates = LINE.mods;
  const taken = modsRoom({ ...plates, speed: { lead: plates.gap, width: plates.speed } });
  return [
    centredLine({ width, height }, gap, [
      framedPicture(tokens, { y: (height - picture.side) / 2 }, picture),
      {
        ...playerName(tokens, {
          x: 0,
          y: centredOn(height / 2, name.size),
          size: name.size,
          weight: tokens.numberWeight,
          room: `max(120, ${width - picture.side - 2 * gap} - (${beside(FAILED_ROOM, taken)}))`,
        }),
        uppercase: 'theme.uppercase',
        letterSpacing: SPACING.name,
      },
      { ...mods(tokens, shape, plates), y: (height - plates.height) / 2, optional: FAILED },
      failedLine(failedWords(tokens, { x: 0, y: height / 2, size: FAILED_SIZE.vertical })),
    ]),
  ];
}

interface Figures {
  readonly height: number;
  readonly size: number;
}

const FIGURES: Readonly<Record<PairShape, Figures>> = {
  horizontal: { height: 40, size: 28 },
  vertical: { height: 42, size: 29 },
};

/** Between the accuracy, the combo and the misses, and within them, as shares of the size. */
const SPACES = { figures: 0.7, grade: 0.35, count: 0.35, mark: 2 } as const;

function figures(tokens: SetTokens, { height, size }: Figures): StyleNode[] {
  const y = centredOn(height / 2, size);
  const word = (id: string, text: string, colour = INK): StyleNode =>
    words(tokens, { id, text, y, size, colour });
  return [
    rowOf('accurate', height, Math.round(size * SPACES.grade), [
      word('accuracy', '{accuracy.text}%'),
      { ...word('grade', '{grade}', ACCENT), visible: 'grade != null' },
    ]),
    rowOf('comboed', height, SPACES.mark, [
      word('combo', '{thousands(combo)}'),
      { ...word('combo-mark', tokens.counters.comboMark, MUTED), uppercase: false },
    ]),
    rowOf('missed', height, Math.round(size * SPACES.count), [
      word('miss-label', 'Miss', 'theme.judgement.miss'),
      word('misses', '{count.miss}'),
    ]),
  ];
}

const HEAD = {
  frame: { x: 6, y: 6, width: 520, height: 98, length: 18, stroke: 3 },
  title: { middle: 40, size: 38, floor: 0.74, room: 490 },
  line: { middle: 80, size: 24, gap: 24, room: 470 },
} as const;

/** The star, the rating and the difficulty. */
function songLine(
  tokens: SetTokens,
  at: { baseline: number; size: number; gap: number; room: number },
): StyleNode[] {
  const { baseline, size, gap, room } = at;
  const radius = size * 0.42;
  const spaced = (node: StyleNode): StyleNode => ({
    ...node,
    uppercase: 'theme.uppercase',
    letterSpacing: SPACING.text,
  });
  return [
    {
      type: 'group',
      id: 'rating',
      visible: STARS_SHOWN,
      hug: true,
      children: [
        songStar(radius, baseline - size * 0.36, radius, MUTED),
        spaced({
          ...songStars(tokens, { x: radius * 2 + size * 0.4, y: baseline, size }),
          weight: tokens.numberWeight,
          colour: MUTED,
        }),
      ],
    },
    {
      ...spaced(
        songDifficulty(tokens, {
          x: 0,
          y: baseline,
          size,
          weight: tokens.numberWeight,
          colour: MUTED,
          room: room - gap,
          floor: size < SMALLEST ? 0.8 : SMALLEST / size,
          bare: true,
        }),
      ),
      visible: DIFFICULTY_SHOWN,
    },
  ];
}

function headSong(tokens: SetTokens): StyleNode[] {
  const { width, height } = BOXES.horizontal.mapInfo;
  const { frame, title, line } = HEAD;
  return [
    marks(
      'frame',
      { x: frame.x, y: frame.y, width: frame.width, height: frame.height },
      { length: frame.length, stroke: frame.stroke, colour: ACCENT },
    ),
    {
      ...songTitle(tokens, {
        x: width / 2,
        y: centredOn(title.middle, title.size),
        align: 'center',
        size: title.size,
        weight: tokens.numberWeight,
        room: title.room,
        floor: title.floor,
      }),
      uppercase: 'theme.uppercase',
      letterSpacing: SPACING.text,
    },
    fittedRow({
      id: 'line',
      fitId: 'line-fit',
      width,
      height,
      room: line.room,
      gap: line.gap,
      align: 'center',
      keeps: '80%',
      children: songLine(tokens, {
        baseline: centredOn(line.middle, line.size),
        size: line.size,
        gap: line.gap,
        room: line.room,
      }),
    }),
  ];
}

const STRIP = {
  height: 42,
  inset: 2,
  length: 14,
  stroke: 3,
  padding: 10,
  title: { size: 32, room: 440 },
  line: { size: 28, gap: 16, room: 300 },
  gap: 24,
} as const;

/** The title and the rating side by side between two marks. */
function stripSong(tokens: SetTokens): StyleNode[] {
  const { width, height } = BOXES.vertical.mapInfo;
  const { title, line, gap, padding, inset } = STRIP;
  const baseline = centredOn(STRIP.height / 2, title.size);
  const side = (of: 'left' | 'right'): StyleNode =>
    marks(
      `frame-${of}`,
      { width: STRIP.length, height: STRIP.height },
      { length: STRIP.length, stroke: STRIP.stroke, colour: ACCENT },
      of,
    );
  return [
    centredLine({ width, height }, 0, [
      {
        ...rowOf('headed', STRIP.height, padding, [
          side('left'),
          rowOf('words', STRIP.height, gap, [
            {
              ...songTitle(tokens, {
                x: 0,
                y: baseline,
                size: title.size,
                weight: tokens.numberWeight,
                room: title.room,
                floor: SMALLEST / title.size,
              }),
              uppercase: 'theme.uppercase',
              letterSpacing: SPACING.text,
            },
            rowOf(
              'rated',
              STRIP.height,
              line.gap,
              songLine(tokens, { baseline, size: line.size, gap: line.gap, room: line.room }),
            ),
          ]),
          side('right'),
        ]),
        y: inset,
      },
    ]),
  ];
}

const DESCRIPTIONS = {
  horizontal: {
    comparison:
      'A scale between the pp of two plays, a hollow pointer standing as far towards the play ahead as it leads, the difference over it; brackets round each playfield and a ruled line between them.',
    playerInfo:
      'The player of one of two plays in a corner: the profile picture in brackets, and the name over the mods.',
    accuracy:
      'The accuracy of one of two plays with its grade, the combo and the misses, in one row.',
    mapInfo: 'The title over the star rating and the difficulty in brackets, between two players.',
  },
  vertical: {
    comparison:
      'The pp of two plays one over the other on a ruled line, the difference between them in brackets, and a scale left of the playfields whose pointer moves towards the play ahead.',
    playerInfo:
      'The player of one of two plays in a centred row: the profile picture in brackets, the name and the mods.',
    accuracy:
      'The accuracy of one of two plays with its grade, the combo and the misses, in one centred row.',
    mapInfo: 'The title, the star rating and the difficulty in one centred row between two marks.',
  },
} as const;

export function bracketPairDrawing(shape: PairBrackets): PairDrawing {
  return {
    boxes: BOXES,
    failed: {
      line: failedWords,
      size: FAILED_SIZE,
      middle: 866,
      margin: 30,
      pp: 0.55,
      picture: 0.55,
    },
    describes: DESCRIPTIONS,
    platedSong: [],
    bareComparison: true,
    comparison: (tokens, of) =>
      of === 'vertical' ? overEachOther(tokens, shape) : besideEachOther(tokens, shape),
    player: (tokens, of) =>
      of === 'vertical' ? markedLinePlayer(tokens, shape) : markedCornerPlayer(tokens, shape),
    figures: (tokens, of): FigureRow => ({
      gap: Math.round(FIGURES[of].size * SPACES.figures),
      children: figures(tokens, FIGURES[of]),
    }),
    song: (tokens, of) => (of === 'vertical' ? stripSong(tokens) : headSong(tokens)),
  };
}
