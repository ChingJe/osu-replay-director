/** Visor for two plays: corner brackets round each thing, and a scale the difference is read on. */

import type { StyleNode } from '../../../types.ts';
import { modColour } from '../bracket-mods.ts';
import type { SetTokens } from '../token-types.ts';
import type { PairBrackets } from '../variant-token-types.ts';
import { fittedRow } from '../vertical/geometry.ts';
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
import {
  ACCENT,
  COMPARISON_BOXES,
  INK,
  MUTED,
  SPACING,
  bracketComparison,
  marks,
  rect,
  words,
} from './bracket-comparison.ts';
import type { FailedAt, FigureRow, PairDrawing } from './drawing.ts';
import { FAILED, beside, failedLine } from './failed.ts';
import { centredOn, rowOf } from './geometry.ts';
import type { PairBoxes, PairShape } from './geometry.ts';
import { modPlates, modsRoom, SMALLEST } from './parts.ts';
import type { ModPlates } from './parts.ts';

const FAILED_SIZE = { horizontal: 30, vertical: 30 } as const;

/** The width the line of a failed play takes from the name in a vertical video, px. */
const FAILED_ROOM = 245;

const BOXES = {
  horizontal: {
    comparison: COMPARISON_BOXES.horizontal,
    playerInfo: { x: 18, y: 16, width: 620, height: 124 },
    accuracy: { x: 30, y: 1020, width: 600, height: 40 },
    mapInfo: { x: 694, y: 28, width: 532, height: 110 },
  },
  vertical: {
    comparison: COMPARISON_BOXES.vertical,
    playerInfo: { x: 200, y: 199, width: 680, height: 52 },
    accuracy: { x: 200, y: 251, width: 680, height: 42 },
    mapInfo: { x: 72, y: 131, width: 936, height: 46 },
  },
} as const satisfies PairBoxes;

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
    comparison: (tokens, of) => bracketComparison(tokens, shape, of),
    player: (tokens, of) =>
      of === 'vertical' ? markedLinePlayer(tokens, shape) : markedCornerPlayer(tokens, shape),
    figures: (tokens, of): FigureRow => ({
      gap: Math.round(FIGURES[of].size * SPACES.figures),
      children: figures(tokens, FIGURES[of]),
    }),
    song: (tokens, of) => (of === 'vertical' ? stripSong(tokens) : headSong(tokens)),
  };
}
