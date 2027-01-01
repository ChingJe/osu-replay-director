/**
 * Riso for two plays: paper with an ink slipped behind it, a colour for each play, and between
 * them the two inks printed over each other, the leader's running further.
 */

import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import type { SetTokens } from '../token-types.ts';
import type { PairSheets } from '../variant-token-types.ts';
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
import { centredLine, cornerPlayer, onSide } from './around.ts';
import { leads } from './compare-vars.ts';
import type { FailedAt, FigureRow, PairDrawing } from './drawing.ts';
import { FAILED, beside, failedLine } from './failed.ts';
import { centredOn, rowOf } from './geometry.ts';
import type { PairBoxes, PairShape } from './geometry.ts';
import { cap, modPlates, modsRoom, SMALLEST } from './parts.ts';
import type { ModPlates } from './parts.ts';
import {
  ACCENT,
  PAPER,
  INK,
  QUIET,
  WEIGHT,
  ownInk,
  otherInk,
  fill,
  words,
  chip,
} from './sheet-paper.ts';
import type { Words } from './sheet-paper.ts';
import { sheetComparison } from './sheet-comparison.ts';

const FAILED_SIZE = { horizontal: 32, vertical: 30 } as const;

/** The width the line of a failed play takes from the name in a vertical video, px. */
const FAILED_ROOM = 185;

const BOXES = {
  horizontal: {
    comparison: { x: 12, y: 144, width: 1896, height: 930 },
    playerInfo: { x: 14, y: 4, width: 660, height: 152 },
    accuracy: { x: 26, y: 964, width: 600, height: 66 },
    mapInfo: { x: 682, y: 16, width: 556, height: 120 },
  },
  vertical: {
    comparison: { x: 0, y: 899, width: 1080, height: 140 },
    playerInfo: { x: 200, y: 196, width: 680, height: 65 },
    accuracy: { x: 200, y: 250, width: 680, height: 46 },
    mapInfo: { x: 72, y: 131, width: 936, height: 52 },
  },
} as const satisfies PairBoxes;

interface Picture {
  /** With its frame of paper. */
  readonly side: number;
  /** How far the ink stands to the outer side, and down. */
  readonly slip: number;
  readonly drop: number;
  readonly initial: number;
}

/** A picture in a frame of paper with the ink of the side behind it, all of which shakes. */
function picture(
  tokens: SetTokens,
  shape: PairSheets,
  at: { readonly x: number; readonly y: number },
  { side, slip, drop, initial }: Picture,
): StyleNode {
  const rim = 6;
  const inner = side - 2 * rim;
  const whole = { width: side, height: side };
  return {
    type: 'group',
    id: 'pictured',
    y: at.y,
    width: side,
    height: side,
    children: [
      playerPicture(tokens, {
        x: at.x + rim,
        y: rim,
        side: inner,
        radius: 0,
        initial: { size: initial, weight: WEIGHT },
        edge: 4,
        standIn: { fill: ownInk(shape), ink: `${onSide('left')} ? ${INK} : ${PAPER}` },
        under: [
          {
            type: 'rect',
            id: 'picture-ink',
            x: `${onSide('left')} ? -${rim + slip} : ${slip - rim}`,
            y: drop - rim,
            ...whole,
            fill: ownInk(shape),
          },
          fill('picture-paper', { x: -rim, y: -rim, ...whole }, PAPER),
        ],
      }),
    ],
  };
}

/** The mods on small pieces of paper. */
function mods(
  tokens: SetTokens,
  sizes: Pick<ModPlates, 'width' | 'height' | 'size' | 'gap'>,
): StyleNode {
  const { height } = sizes;
  const plate = (id: string, width: number): StyleNode => fill(id, { width, height }, PAPER);
  return modPlates(tokens, {
    ...sizes,
    weight: WEIGHT,
    ink: INK,
    plate: plate('mod-plate', sizes.width),
    speed: { lead: 6, width: 80, plate: plate('mod-speed-plate', 80) },
  });
}

const CORNER = {
  inset: 18,
  picture: { side: 108, slip: 8, drop: 8, initial: 52 },
  gap: 20,
  name: { y: 2, size: 42, height: 62, pad: 12, off: 6, drop: 6, room: 430 },
  mods: { y: 74, width: 52, height: 34, size: 22, gap: 6 },
} as const;

/** The player in a corner: the picture at the edge of the frame, the name over the mods beside it. */
function sheetCornerPlayer(tokens: SetTokens, shape: PairSheets): StyleNode[] {
  const { inset, picture: sizes, gap, name, mods: chips } = CORNER;
  return cornerPlayer({
    inset,
    width: BOXES.horizontal.playerInfo.width,
    picture: { side: sizes.side, gap, node: picture(tokens, shape, { x: 0, y: 0 }, sizes) },
    texts: ({ left, width, room }) => {
      const end = left ? {} : ({ align: 'end' } as const);
      const text = playerName(tokens, {
        x: name.pad,
        y: centredOn(name.height / 2, name.size),
        size: name.size,
        weight: WEIGHT,
        room: `min(${name.room}, ${room}) - ${2 * name.pad}`,
      });
      return [
        {
          type: 'group',
          id: 'named',
          y: name.y,
          width,
          height: name.height,
          layout: { direction: 'row', gap: 0, ...end },
          children: [chip('name-chip', { ...name, ink: ownInk(shape) }, [text])],
        },
        fittedRow({
          id: 'line',
          fitId: 'line-fit',
          y: chips.y,
          width,
          height: chips.height,
          room,
          gap: 0,
          ...end,
          keeps: '50%',
          children: [mods(tokens, chips)],
        }),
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
    weight: WEIGHT,
    colour: PAPER,
  }),
  // The paper colour on the picture itself takes the dark ink round it.
  outline: { width: 3, colour: '#141210' },
});

const LINE = {
  picture: { side: 48, slip: 8, drop: 4, initial: SMALLEST },
  gap: 14,
  name: { size: 36, height: 46, pad: 12, off: 6, drop: 3, room: 300 },
  mods: { width: 52, height: 36, size: 28, gap: 3 },
  /** The middle of the row, and the room the ink takes beside its ends, px. */
  centre: 28,
  slipped: 8,
} as const;

/** The player in one centred row. */
function sheetLinePlayer(tokens: SetTokens, shape: PairSheets): StyleNode[] {
  const { width, height } = BOXES.vertical.playerInfo;
  const { picture: sizes, gap, name, centre, slipped } = LINE;
  const chips = LINE.mods;
  const taken = modsRoom({ ...chips, speed: { lead: 6, width: 80 } });
  const room = width - 2 * slipped - sizes.side - 2 * gap - 2 * name.pad;
  const text = playerName(tokens, {
    x: name.pad,
    y: centredOn(name.height / 2, name.size),
    size: name.size,
    weight: WEIGHT,
    room: `max(120, ${room} - (${beside(FAILED_ROOM, taken)}))`,
  });
  const row = centredLine({ width: width - 2 * slipped, height }, gap, [
    picture(tokens, shape, { x: 0, y: centre - sizes.side / 2 }, sizes),
    { ...chip('name-chip', { ...name, ink: ownInk(shape) }, [text]), y: centre - name.height / 2 },
    { ...mods(tokens, chips), y: centre - chips.height / 2, optional: FAILED },
    failedLine(failedWords(tokens, { x: 0, y: centre, size: FAILED_SIZE.vertical })),
  ]);
  return [{ ...row, x: slipped }];
}

interface Figures {
  readonly height: number;
  readonly size: number;
  readonly pad: number;
  readonly drop: number;
  /** Down the box, px. */
  readonly y: number;
}

const FIGURES: Readonly<Record<PairShape, Figures>> = {
  horizontal: { height: 58, size: 28, pad: 14, drop: 6, y: 0 },
  vertical: { height: 38, size: 29, pad: 12, drop: 3, y: 2 },
};

/** Between the accuracy, the combo and the misses, and within them, as shares of the size. */
const SPACES = { figures: 0.8, part: 0.3 } as const;
/** How far the other ink is printed beside the grade, px. */
const REGISTER = 2;

function figures(tokens: SetTokens, shape: PairSheets, spec: Figures): StyleNode {
  const { height, size, pad, drop } = spec;
  const y = centredOn(height / 2, size);
  const word = (id: string, text: string, more: Partial<Words> = {}): StyleNode =>
    words(tokens, { id, text, y, size, weight: 800, colour: INK, ...more });
  // One text with its second print as the shadow: an outline then rings the two of them once.
  const grade: StyleNode = {
    ...word('grade', '{grade}', { weight: WEIGHT }),
    shadow: { x: REGISTER, y: REGISTER, blur: 0, colour: otherInk(shape) },
    shadowIsPrint: true,
    bleed: REGISTER,
    visible: 'grade != null',
  };
  const part = Math.round(size * SPACES.part);
  const row = rowOf('figures', height, Math.round(size * SPACES.figures), [
    rowOf('accurate', height, part, [word('accuracy', '{accuracy.text}%'), grade]),
    word('combo', `{thousands(combo)}${tokens.counters.comboMark}`),
    rowOf('missed', height, part, [
      word('miss-label', 'MISS', { colour: QUIET }),
      word('misses', '{count.miss}'),
    ]),
  ]);
  const paper = chip('figured', { height, pad, off: OFF, drop, ink: ownInk(shape) }, [
    { ...row, x: pad },
  ]);
  return { ...paper, y: spec.y };
}

/** What the ink of the strip of figures takes beside its paper, px. */
const OFF = 6;
const room = (id: string): StyleNode => ({ type: 'rect', id, width: OFF, height: 0 });

const HEAD = {
  paper: { x: 8, y: 4, width: 540, height: 108 },
  title: { y: 38, size: 42 },
  line: { y: 66, height: 36, gap: 18 },
  stars: { width: 100, star: 20, radius: 11, x: 38, size: 28 },
  difficulty: { size: 32, room: 390 },
} as const;

/** The stars on the accent. */
function rating(
  tokens: SetTokens,
  at: { readonly width: number; readonly height: number; readonly pad: number },
): StyleNode {
  const { width, height, pad } = at;
  const { star, radius, x, size } = HEAD.stars;
  // Two figures before the point need a wider plate.
  const wide = `${width} + 19 * max(0, length(beatmap.stars.text ?? '') - 4)`;
  return {
    type: 'group',
    id: 'rating',
    visible: STARS_SHOWN,
    width: wide,
    height,
    children: [
      fill('rating-plate', { width: wide, height }, ACCENT),
      songStar(star - pad, height / 2, radius, INK),
      onChip({
        ...songStars(tokens, { x: x - pad, y: centredOn(height / 2, size), size }),
        colour: INK,
        maxWidth: `${wide} - ${x - pad + 2}`,
        shrink: 'both',
      }),
    ],
  };
}

const difficultyName = (
  tokens: SetTokens,
  shape: PairSheets,
  at: { readonly y: number; readonly room: number },
): StyleNode => ({
  ...songDifficulty(tokens, {
    x: 0,
    y: at.y,
    size: HEAD.difficulty.size,
    weight: tokens.labelWeight,
    colour: shape.secondInk,
    room: at.room,
    floor: SMALLEST / HEAD.difficulty.size,
    bare: true,
  }),
  uppercase: 'theme.uppercase',
  letterSpacing: '0.14em',
  visible: DIFFICULTY_SHOWN,
});

function headSong(tokens: SetTokens, shape: PairSheets): StyleNode[] {
  const { width } = BOXES.horizontal.mapInfo;
  const { paper, title, line, stars, difficulty } = HEAD;
  const layer = (id: string, dx: number, dy: number, colour: string): StyleNode =>
    fill(id, { ...paper, x: paper.x + dx, y: paper.y + dy }, colour);
  return [
    layer('accent-layer', -8, -4, ACCENT),
    layer('second-layer', 8, 8, shape.secondInk),
    layer('paper-layer', 0, 0, PAPER),
    cap(
      songTitle(tokens, {
        x: paper.x + paper.width / 2,
        y: centredOn(title.y, title.size),
        align: 'center',
        size: title.size,
        weight: WEIGHT,
        room: paper.width - 30,
        floor: 0.6,
      }),
    ),
    fittedRow({
      id: 'line',
      fitId: 'line-fit',
      y: line.y,
      width,
      height: line.height,
      room: paper.width - 30,
      gap: line.gap,
      align: 'center',
      keeps: '50%',
      children: [
        rating(tokens, { width: stars.width, height: line.height, pad: 0 }),
        difficultyName(tokens, shape, {
          y: centredOn(line.height / 2, difficulty.size),
          room: difficulty.room,
        }),
      ],
    }),
  ];
}

const STRIP = {
  y: 1,
  height: 46,
  pad: 18,
  title: { size: 34, room: 440 },
  stars: { width: 104, height: 36 },
  difficulty: { room: 250 },
  room: 920,
} as const;

/** The title, the stars and the difficulty on one ticket, the two inks slipped behind it. */
function stripSong(tokens: SetTokens, shape: PairSheets): StyleNode[] {
  const { width, height: box } = BOXES.vertical.mapInfo;
  const { height, pad, title, stars, difficulty, room, y } = STRIP;
  const layer = (id: string, dx: number, dy: number, colour: string): StyleNode => ({
    type: 'rect',
    id,
    x: dx,
    y: dy,
    width: '100%',
    height,
    fill: colour,
  });
  const name = cap(
    songTitle(tokens, {
      x: 0,
      y: centredOn(height / 2, title.size),
      size: title.size,
      weight: WEIGHT,
      room: title.room,
      floor: SMALLEST / title.size,
    }),
  );
  const ticketed: StyleNode = {
    type: 'group',
    id: 'headed',
    y,
    hug: true,
    height,
    padding: [0, pad, 0, pad],
    children: [
      { type: 'rect', id: 'strut', x: pad, width: 0, height },
      layer('accent-layer', -6, -1, ACCENT),
      layer('second-layer', 6, 4, shape.secondInk),
      layer('paper-layer', 0, 0, PAPER),
      {
        ...rowOf('words', height, pad, [
          name,
          { ...rating(tokens, { ...stars, pad: 0 }), y: (height - stars.height) / 2 },
          difficultyName(tokens, shape, {
            y: centredOn(height / 2, HEAD.difficulty.size),
            room: difficulty.room,
          }),
        ]),
        x: pad,
      },
    ],
  };
  return [
    fittedRow({
      id: 'line',
      fitId: 'line-fit',
      width,
      height: box,
      room,
      gap: 0,
      align: 'center',
      keeps: '0%',
      children: [ticketed],
    }),
  ];
}

const DESCRIPTIONS = {
  horizontal: {
    comparison:
      'A frame of paper round each of two plays, an ink behind each, the two inks printed over each other with the difference and the leader’s running further, and each pp on a ticket.',
    playerInfo:
      'The player of one of two plays in a corner: the picture in a frame of paper, and the name over the mods beside it, in the ink of the play.',
    accuracy:
      'The accuracy of one of two plays with its grade, the combo and the misses, on one strip of paper.',
    mapInfo: 'The title over the star rating and the difficulty, on a ticket between two players.',
  },
  vertical: {
    comparison:
      'A strip of paper across the picture, two inks printed along it, the leader’s longer, and each pp on a ticket above and below, the leader’s with the difference.',
    playerInfo:
      'The player of one of two plays in a centred row: the picture in a frame of paper, the name and the mods.',
    accuracy:
      'The accuracy of one of two plays with its grade, the combo and the misses, on one centred strip of paper.',
    mapInfo: 'The title, the star rating and the difficulty on one centred ticket.',
  },
} as const;

export function sheetPairDrawing(shape: PairSheets): PairDrawing {
  return {
    boxes: BOXES,
    failed: {
      line: failedWords,
      size: FAILED_SIZE,
      middle: 928,
      margin: 32,
      pp: 0.6,
      picture: 0.6,
    },
    describes: DESCRIPTIONS,
    platedSong: ['horizontal', 'vertical'],
    platedTexts: ['playerInfo', 'accuracy'],
    sidedVertical: true,
    vars: () => ({
      leftRun: `${leads('left')} ? var(--lead) : 0`,
      rightRun: `${leads('right')} ? var(--lead) : 0`,
    }),
    comparison: (tokens, of) => sheetComparison(tokens, shape, of),
    player: (tokens, of) =>
      of === 'vertical' ? sheetLinePlayer(tokens, shape) : sheetCornerPlayer(tokens, shape),
    figures: (tokens, of): FigureRow => ({
      gap: 0,
      children: [room('room-before'), figures(tokens, shape, FIGURES[of]), room('room-after')],
    }),
    song: (tokens, of) => (of === 'vertical' ? stripSong(tokens, shape) : headSong(tokens, shape)),
  };
}
