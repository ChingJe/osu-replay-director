/**
 * Arcade for two plays: leaning slabs with hard shadows, round pictures, and between the plays a
 * ring of notches that lights towards the leader.
 */

import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { plateInk, setText, slantedPlate } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { PairSlants } from '../variant-token-types.ts';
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
import type { FailedAt, FigureRow, PairDrawing } from './drawing.ts';
import { FAILED, beside, failedLine } from './failed.ts';
import { centredOn, rowOf } from './geometry.ts';
import type { PairBoxes, PairShape } from './geometry.ts';
import { EDGE, cap, modPlates, modsRoom, SMALLEST } from './parts.ts';
import type { ModPlates } from './parts.ts';
import { slantComparison, slantVars } from './slant-comparison.ts';
import {
  ACCENT,
  SHADOW,
  SURFACE,
  WEIGHT,
  flat,
  onSlab,
  slab,
  slabShadow,
  slabbed,
  UNSEEN,
} from './slant-slabs.ts';

const FAILED_SIZE = { horizontal: 34, vertical: 30 } as const;

/** The width the line of a failed play takes from the name in a vertical video, px. */
const FAILED_ROOM = 185;

const BOXES = {
  horizontal: {
    comparison: { x: 506, y: 146, width: 908, height: 934 },
    playerInfo: { x: 10, y: 6, width: 648, height: 148 },
    accuracy: { x: 34, y: 1002, width: 470, height: 44 },
    mapInfo: { x: 660, y: 18, width: 600, height: 116 },
  },
  vertical: {
    comparison: { x: 0, y: 892, width: 1080, height: 150 },
    playerInfo: { x: 200, y: 195, width: 680, height: 62 },
    accuracy: { x: 200, y: 249, width: 680, height: 44 },
    mapInfo: { x: 72, y: 131, width: 936, height: 52 },
  },
} as const satisfies PairBoxes;

interface Picture {
  /** With its ring. */
  readonly side: number;
  readonly initial: number;
}

/** The picture of a player in a ring of the accent. */
function roundPicture(tokens: SetTokens, at: { y: number }, { side, initial }: Picture): StyleNode {
  const rim = side >= 100 ? 5 : 4;
  const inner = side - 2 * rim;
  return {
    type: 'group',
    id: 'ringed',
    y: at.y,
    width: side,
    height: side,
    children: [
      playerPicture(tokens, {
        x: rim,
        y: rim,
        side: inner,
        radius: inner / 2,
        initial: { size: initial, weight: WEIGHT },
        edge: 4,
        over: [
          {
            type: 'ellipse',
            id: 'picture-ring',
            x: -rim,
            y: -rim,
            width: side,
            height: side,
            stroke: { width: 6, colour: ACCENT, align: 'inside' },
          },
        ],
      }),
    ],
  };
}

/** The mods on small leaning slabs. */
function mods(
  tokens: SetTokens,
  sizes: Pick<ModPlates, 'width' | 'height' | 'size' | 'gap'> & { readonly lean: number },
): StyleNode {
  const { lean, ...size } = sizes;
  const plate = (id: string, width: number): StyleNode =>
    slantedPlate(tokens, { id, side: 'left', width, height: size.height, lean, fill: SURFACE });
  return modPlates(tokens, {
    ...size,
    weight: WEIGHT,
    ink: 'theme.text',
    plate: plate('mod-plate', size.width),
    speed: { lead: 0, width: 80, plate: plate('mod-speed-plate', 80) },
  });
}

const CORNER = {
  inset: 16,
  picture: { side: 120, initial: 58 },
  gap: 16,
  /** `top` and the mods' `y` are down from the top of the picture. */
  name: { top: 8, size: 42, pad: 26, height: 62, lean: 16, room: 480 },
  mods: { y: 80, width: 64, height: 36, size: 23, gap: 4, lean: 7, off: 6 },
} as const;

/** The player in a corner: the picture at the edge of the frame, the name over the mods beside it. */
function slantCornerPlayer(tokens: SetTokens): StyleNode[] {
  const { inset, picture, gap, name, mods: chips } = CORNER;
  const plate = { ...name, fill: SURFACE };
  return cornerPlayer({
    inset,
    width: BOXES.horizontal.playerInfo.width,
    picture: { side: picture.side, gap, node: roundPicture(tokens, { y: 0 }, picture) },
    texts: ({ left, anchor, align, width, room }) => {
      const inward = left ? name.pad : `${anchor} - ${name.pad}`;
      const { top } = name;
      const text = cap(
        playerName(tokens, {
          x: inward,
          y: centredOn(top + name.height / 2, name.size),
          ...(align === undefined ? {} : { align }),
          size: name.size,
          weight: WEIGHT,
          room: Math.min(name.room, room) - 2 * name.pad,
        }),
      );
      return [
        slabShadow(text, plate, {
          x: left ? name.pad + SHADOW : `${anchor} - ${name.pad - SHADOW}`,
          y: centredOn(top + name.height / 2, name.size) + SHADOW,
        }),
        onSlab(text, plate),
        fittedRow({
          id: 'line',
          fitId: 'line-fit',
          x: left ? chips.off : -chips.off,
          y: chips.y,
          width,
          height: chips.height,
          room,
          gap: 0,
          ...(left ? {} : { align: 'end' }),
          keeps: '50%',
          children: [mods(tokens, chips)],
        }),
      ];
    },
  });
}

/** The room the dark edge round the ends of a row takes, px. */
const EDGED = 2;

/** As wide as the edge of the line under the figures of a horizontal video. */
const EDGE_WIDTH = 3;

const failedWords = (tokens: SetTokens, at: FailedAt): StyleNode => ({
  ...onBaseline(
    setText(tokens, {
      id: 'failed',
      text: '',
      x: at.x,
      y: centredOn(at.y, at.size),
      size: at.size,
      weight: WEIGHT,
      colour: 'theme.judgement.miss',
    }),
  ),
  // The only writing of the player that lies on the picture; the others stand on slabs.
  outline: { width: EDGE_WIDTH, colour: EDGE },
});

const LINE = {
  picture: { side: 50, initial: SMALLEST },
  gap: 12,
  name: { size: 36, pad: 23, height: 46, lean: 6 },
  mods: { width: 52, height: 36, size: 28, gap: 4, lean: 3 },
  centre: 30,
} as const;

/** The player in one centred row. */
function slantLinePlayer(tokens: SetTokens): StyleNode[] {
  const { width, height } = BOXES.vertical.playerInfo;
  const { picture, gap, name, centre } = LINE;
  const chips = LINE.mods;
  const taken = modsRoom({ ...chips, speed: { lead: 0, width: 80 } });
  const plate = { ...name, fill: SURFACE };
  const top = centre - name.height / 2;
  const room = `max(120, ${width - 2 * EDGED - picture.side - 2 * gap - 2 * name.pad} - (${beside(FAILED_ROOM, taken)}))`;
  const text = cap(
    playerName(tokens, {
      x: name.pad,
      y: centredOn(name.height / 2, name.size),
      size: name.size,
      weight: WEIGHT,
      room,
    }),
  );
  const named: StyleNode = {
    type: 'group',
    id: 'named',
    y: top,
    hug: true,
    height: name.height,
    padding: [0, name.pad, 0, name.pad],
    children: [
      slabShadow(text, plate, {
        x: name.pad + SHADOW,
        y: centredOn(name.height / 2, name.size) + SHADOW,
      }),
      onSlab(text, plate),
    ],
  };
  const row = centredLine({ width: width - 2 * EDGED, height }, gap, [
    roundPicture(tokens, { y: centre - picture.side / 2 }, picture),
    named,
    { ...mods(tokens, chips), y: centre - chips.height / 2, optional: FAILED },
    failedLine(failedWords(tokens, { x: 0, y: centre, size: FAILED_SIZE.vertical })),
  ]);
  return [{ ...row, x: EDGED }];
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
const SPACES = { figures: 0.8, grade: 0.3, count: 0.25, mark: 2 } as const;

const GRADE_COLOUR =
  "grade == 'SSH' or grade == 'SS' or grade == 'SH' or grade == 'S' ? theme.accent : grade == 'A' ? theme.judgement.ok : theme.text";

function figures(tokens: SetTokens, { height, size }: Figures): StyleNode[] {
  const y = centredOn(height / 2, size);
  const word = (id: string, text: string, colour: string = 'theme.text'): StyleNode =>
    onBaseline(setText(tokens, { id, text, y, size, weight: WEIGHT, colour }));
  return [
    rowOf('accurate', height, Math.round(size * SPACES.grade), [
      word('accuracy', '{accuracy.text}%'),
      { ...word('grade', '{grade}', GRADE_COLOUR), visible: 'grade != null' },
    ]),
    rowOf('combo-part', height, SPACES.mark, [
      word('combo', '{thousands(combo)}'),
      word('combo-mark', tokens.counters.comboMark, ACCENT),
    ]),
    rowOf('missed', height, Math.round(size * SPACES.count), [
      word('miss-label', 'Miss', 'theme.judgement.miss'),
      word('misses', '{count.miss}'),
    ]),
  ];
}

/** A part of the song as wide as its words, on a slab, or the shadows of the three parts. */
interface SongRow {
  readonly shadow: boolean;
  readonly height: number;
  readonly lean: number;
  /** Of the star rating, px. */
  readonly stars: number;
}

const painted = (node: StyleNode, row: SongRow): StyleNode => {
  if (!row.shadow) return node;
  const children = node.children as readonly StyleNode[] | undefined;
  return {
    ...node,
    ...(node.id === undefined ? {} : { id: `${String(node.id)}-shadow` }),
    ...(children === undefined ? {} : { children: children.map((child) => painted(child, row)) }),
  };
};

/** The stars on the accent: a slab that meets the slabs beside it along their slant. */
function rating(tokens: SetTokens, shape: PairSlants, row: SongRow, from: number): StyleNode {
  const { height, lean } = row;
  const ink = row.shadow ? EDGE : plateInk(ACCENT, shape.ink);
  const radius = 11;
  return {
    type: 'group',
    id: 'rating',
    visible: STARS_SHOWN,
    width: 128 - lean - from,
    height,
    children: [
      {
        type: 'polygon',
        id: 'rating-slab',
        x: -from,
        points: [
          [lean, 0],
          [128, 0],
          [128 - lean, height],
          [0, height],
        ],
        fill: row.shadow ? EDGE : ACCENT,
      },
      songStar(31 - from, height / 2, radius, ink),
      onChip(
        flat({
          ...cap(
            songStars(tokens, {
              x: 77 - from,
              y: centredOn(height / 2, row.stars),
              size: row.stars,
            }),
          ),
          align: 'center',
          colour: row.shadow ? UNSEEN : ink,
        }),
      ),
    ],
  };
}

interface Song {
  readonly title: { readonly size: number; readonly pad: number; readonly room: number };
  readonly difficulty: {
    readonly size: number;
    readonly pad: number;
    readonly room: number;
    readonly colour: string;
  };
}

function difficultyPart(tokens: SetTokens, song: Song['difficulty'], row: SongRow): StyleNode {
  const { size, pad, room, colour } = song;
  const text = cap(
    songDifficulty(tokens, {
      x: pad,
      y: centredOn(row.height / 2, size),
      size,
      weight: 800,
      colour: row.shadow ? UNSEEN : colour,
      room,
      floor: SMALLEST / Math.max(size, SMALLEST),
      bare: true,
    }),
  );
  const plate = { pad, height: row.height, lean: row.lean, fill: row.shadow ? EDGE : SURFACE };
  return { ...slabbed('versioned', text, plate), visible: DIFFICULTY_SHOWN };
}

const HEAD = {
  title: { x: 30, y: 4, width: 540, height: 58, lean: 20, size: 38 },
  second: { y: 66, height: 42, lean: 14 },
  difficulty: { size: 28, pad: 23, room: 320, colour: 'theme.text' },
} as const;

function headSong(tokens: SetTokens, shape: PairSlants): StyleNode[] {
  const { width } = BOXES.horizontal.mapInfo;
  const { title, second, difficulty } = HEAD;
  const text = cap(
    songTitle(tokens, {
      x: title.x + title.width / 2,
      y: centredOn(title.y + title.height / 2, title.size),
      align: 'center',
      size: title.size,
      weight: WEIGHT,
      room: title.width - 56,
      floor: 0.6,
    }),
  );
  const secondRow = (shadow: boolean): StyleNode => {
    const row = { shadow, height: second.height, lean: second.lean, stars: 27 };
    const at = shadow ? SHADOW : 0;
    return painted(
      fittedRow({
        id: 'line',
        fitId: 'line-fit',
        x: at,
        y: second.y + at,
        width,
        height: second.height,
        room: title.width - 40,
        gap: 0,
        align: 'center',
        keeps: '50%',
        children: [rating(tokens, shape, row, 0), difficultyPart(tokens, difficulty, row)],
      }),
      row,
    );
  };
  return [
    ...slab(tokens, 'title-slab', title, {
      lean: title.lean,
      fill: SURFACE,
      shadow: EDGE,
    }),
    text,
    secondRow(true),
    secondRow(false),
  ];
}

const STRIP = {
  height: 46,
  lean: 14,
  title: { size: 34, pad: 30, room: 440 },
  difficulty: { size: 28, pad: 28, room: 230, colour: 'theme.muted' },
} as const;

/** The title, the stars and the difficulty on one slab. */
function stripSong(tokens: SetTokens, shape: PairSlants): StyleNode[] {
  const { width } = BOXES.vertical.mapInfo;
  const { height, lean, title, difficulty } = STRIP;
  const strip = (shadow: boolean): StyleNode => {
    const row = { shadow, height, lean, stars: SMALLEST };
    const at = shadow ? SHADOW : 0;
    const text = cap(
      songTitle(tokens, {
        x: title.pad,
        y: centredOn(height / 2, title.size),
        size: title.size,
        weight: WEIGHT,
        room: title.room,
        floor: SMALLEST / title.size,
      }),
    );
    const plate = { pad: title.pad, height, lean, fill: shadow ? EDGE : SURFACE };
    return painted(
      fittedRow({
        id: 'strip',
        fitId: 'strip-fit',
        x: at,
        y: at,
        width,
        height,
        room: width - 2 * SHADOW,
        gap: 0,
        align: 'center',
        keeps: '50%',
        children: [
          slabbed('titled', shadow ? { ...text, colour: UNSEEN } : text, plate),
          rating(tokens, shape, row, lean),
          difficultyPart(tokens, difficulty, row),
        ],
      }),
      row,
    );
  };
  return [strip(true), strip(false)];
}

const DESCRIPTIONS = {
  horizontal: {
    comparison:
      'The pp of two plays on a leaning slab each, the leader’s filled with the accent, a ring of notches between them that lights towards the leader, round the difference.',
    playerInfo:
      'The player of one of two plays in a corner: the picture in a ring, and the name on a slab over the mods beside it.',
    accuracy:
      'The accuracy of one of two plays with its grade, the combo and the misses, in one row.',
    mapInfo:
      'The title on a slab over the star rating and the difficulty, centred between two players.',
  },
  vertical: {
    comparison:
      'The pp of two plays on a slab above and one below a line across the picture, the leader’s filled with the accent and carrying the difference, notches lighting beside it.',
    playerInfo:
      'The player of one of two plays in a centred row: the picture in a ring, the name and the mods.',
    accuracy:
      'The accuracy of one of two plays with its grade, the combo and the misses, in one centred row.',
    mapInfo: 'The title, the star rating and the difficulty on one centred slab.',
  },
} as const;

export function slantPairDrawing(shape: PairSlants): PairDrawing {
  return {
    boxes: BOXES,
    failed: {
      line: failedWords,
      size: FAILED_SIZE,
      middle: 974,
      margin: 34,
      pp: 0.6,
      picture: 0.55,
    },
    describes: DESCRIPTIONS,
    platedSong: ['horizontal', 'vertical'],
    platedTexts: ['playerInfo'],
    vars: slantVars,
    comparison: (tokens, of) => slantComparison(tokens, shape, of),
    player: (tokens, of) =>
      of === 'vertical' ? slantLinePlayer(tokens) : slantCornerPlayer(tokens),
    figures: (tokens, of): FigureRow => ({
      gap: Math.round(FIGURES[of].size * SPACES.figures),
      children: figures(tokens, FIGURES[of]),
    }),
    song: (tokens, of) => (of === 'vertical' ? stripSong(tokens, shape) : headSong(tokens, shape)),
  };
}
