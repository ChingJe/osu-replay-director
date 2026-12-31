/** Arc for two plays: a bar for each, the difference between them, and figures on rounded plates. */

import type { StyleNode } from '../../../types.ts';
import { edged } from '../../edge-draw.ts';
import { platePalette, setText } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { PairPlain } from '../variant-token-types.ts';
import { fittedRow, onBaseline } from '../vertical/geometry.ts';
import {
  STARS_SHOWN,
  playerName,
  playerPicture,
  songDifficulty,
  songStar,
  songStars,
  songTitle,
} from '../vertical/top-parts.ts';
import { centredLine, cornerPlayer } from './around.ts';
import { GAP_TEXT, barLength, leads, ppText } from './compare-vars.ts';
import type { Side } from './compare-vars.ts';
import type { FailedAt, FigureRow, PairDrawing } from './drawing.ts';
import { FAILED, beside, failedLine } from './failed.ts';
import { centredOn, rowOf } from './geometry.ts';
import type { PairBoxes, PairShape } from './geometry.ts';
import { EDGE, cap, edgeOf, modPlates, modsRoom } from './parts.ts';
import type { ModPlates, Rect } from './parts.ts';

const FAILED_SIZE = { horizontal: 30, vertical: 30 } as const;

/** The width the line of a failed play takes from the name in a vertical video, px. */
const FAILED_ROOM = 180;

/** The opacity of the mods of a play that failed. */
const MODS_FAILED = 0.55;

const BOXES = {
  horizontal: {
    comparison: { x: 38, y: 154, width: 1844, height: 892 },
    playerInfo: { x: 28, y: 18, width: 602, height: 116 },
    accuracy: { x: 36, y: 968, width: 476, height: 44 },
    mapInfo: { x: 680, y: 26, width: 560, height: 92 },
  },
  vertical: {
    comparison: { x: 198, y: 889.7, width: 684, height: 150 },
    playerInfo: { x: 200, y: 197, width: 680, height: 56 },
    accuracy: { x: 200, y: 249, width: 680, height: 44 },
    mapInfo: { x: 72, y: 131, width: 936, height: 44 },
  },
} as const satisfies PairBoxes;

/** How much of its bar the play behind has lost at a whole lead. */
const LOST = 0.6;

/** The room for the edge round what reaches the sides of the box. */
const INSET = 2;

/** The bar of a side: its bed, and what it has kept, from the edge `from` or out of the middle. */
function bar(
  side: Side,
  at: Rect,
  { bed, bar: colour }: PairPlain,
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

function besideEachOther(tokens: SetTokens, pair: PairPlain): StyleNode[] {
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

function overEachOther(tokens: SetTokens, pair: PairPlain): StyleNode[] {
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

const arcMods = (
  tokens: SetTokens,
  pair: PairPlain,
  sizes: Pick<ModPlates, 'width' | 'height' | 'size'>,
): ModPlates => ({
  ...sizes,
  gap: 5,
  radius: pair.modRadius,
  fill: platePalette(tokens).raised,
  speed: { lead: 6, width: 80 },
});

const CORNER = {
  /** What a picture that shakes needs round it. */
  inset: 8,
  picture: 100,
  gap: 16,
  name: { middle: 24, size: 46 },
  mods: { y: 54, width: 56, height: 42, size: 23 },
} as const;

/** The player in a corner: the picture at the edge of the frame, the name over the mods beside it. */
function arcCornerPlayer(tokens: SetTokens, pair: PairPlain): StyleNode[] {
  const { inset, picture, gap, name, mods } = CORNER;
  return cornerPlayer({
    inset,
    width: BOXES.horizontal.playerInfo.width,
    picture: {
      side: picture,
      gap,
      node: playerPicture(tokens, {
        x: 0,
        y: 0,
        side: picture,
        radius: pair.plateRadius,
        initial: { size: 54, weight: 900 },
        edge: 5,
      }),
    },
    texts: ({ left, anchor, align, width, room }) => [
      playerName(tokens, {
        x: anchor,
        y: centredOn(name.middle, name.size),
        ...(align === undefined ? {} : { align }),
        size: name.size,
        weight: 700,
        room,
      }),
      fittedRow({
        id: 'line',
        fitId: 'line-fit',
        y: mods.y,
        width,
        height: picture - mods.y,
        room,
        gap: 0,
        ...(left ? {} : { align: 'end' }),
        keeps: '50%',
        children: [dimmedMods(modPlates(tokens, arcMods(tokens, pair, mods)))],
      }),
    ],
  });
}

const failedWords = (tokens: SetTokens, at: FailedAt): StyleNode =>
  onBaseline(
    setText(tokens, {
      id: 'failed',
      text: '',
      x: at.x,
      y: centredOn(at.y, at.size),
      size: at.size,
      weight: 700,
      colour: 'theme.judgement.miss',
    }),
  );

/** The mods of a play that failed, drawn dim like its picture. */
const dimmedMods = (node: StyleNode): StyleNode => ({
  ...node,
  opacity: `${FAILED} ? ${MODS_FAILED} : 1`,
});

const LINE = {
  picture: 48,
  gap: 12,
  name: { size: 40 },
  mods: { width: 54, height: 36, size: 28 },
} as const;

/** The player in one centred row: the picture, the name, the mods. */
function arcLinePlayer(tokens: SetTokens, pair: PairPlain): StyleNode[] {
  const { width, height } = BOXES.vertical.playerInfo;
  const { picture, gap, name, mods } = LINE;
  const middle = height / 2;
  const plates = arcMods(tokens, pair, mods);
  return [
    centredLine({ width, height }, gap, [
      playerPicture(tokens, {
        x: 0,
        y: middle - picture / 2,
        side: picture,
        radius: pair.plateRadius,
        initial: { size: 30, weight: 900 },
        edge: 4,
      }),
      playerName(tokens, {
        x: 0,
        y: centredOn(middle, name.size),
        size: name.size,
        weight: 700,
        room: `max(120, ${width - picture - 2 * gap} - (${beside(FAILED_ROOM, modsRoom(plates))}))`,
      }),
      { ...dimmedMods(modPlates(tokens, plates)), y: middle - mods.height / 2, optional: FAILED },
      failedLine(failedWords(tokens, { x: 0, y: middle, size: FAILED_SIZE.vertical })),
    ]),
  ];
}

const FIGURES = { size: 30, words: 21, grade: 9, count: 7.5 } as const;

function figures(tokens: SetTokens, height: number): StyleNode[] {
  const { size, grade, count } = FIGURES;
  const text = (id: string, value: string, colour?: string, visible?: string): StyleNode =>
    onBaseline(
      setText(tokens, {
        id,
        text: value,
        y: centredOn(height / 2, size),
        size,
        weight: tokens.numberWeight,
        ...(colour === undefined ? {} : { colour }),
        ...(visible === undefined ? {} : { visible }),
      }),
    );
  return [
    rowOf('accurate', height, grade, [
      text('accuracy', '{accuracy.text}%'),
      text('grade', '{grade}', 'grade.colour', 'grade != null'),
    ]),
    text('combo', `{thousands(combo)}${tokens.counters.comboMark}`),
    rowOf('missed', height, count, [
      text('miss-label', 'Miss', 'theme.judgement.miss'),
      text('misses', '{count.miss}'),
    ]),
  ];
}

/** The star and the rating beside it, both centred on `middle`. */
function rating(tokens: SetTokens, height: number, middle: number, size: number): StyleNode {
  const radius = size * 0.44;
  return {
    ...rowOf('rating', height, 0, [
      {
        type: 'group',
        id: 'rated',
        hug: true,
        children: [
          songStar(radius, middle, radius, 'theme.accent'),
          cap(songStars(tokens, { x: size * 1.05, y: centredOn(middle, size), size })),
        ],
      },
    ]),
    visible: STARS_SHOWN,
  };
}

const HEAD = {
  title: { middle: 30, size: 40 },
  line: { middle: 70.8, size: 26.4, gap: 22, stars: 100 },
} as const;

function headSong(tokens: SetTokens): StyleNode[] {
  const { width, height } = BOXES.horizontal.mapInfo;
  const { title, line } = HEAD;
  return [
    songTitle(tokens, {
      x: width / 2,
      y: centredOn(title.middle, title.size),
      align: 'center',
      size: title.size,
      weight: 800,
      room: width,
      floor: 0.68,
    }),
    fittedRow({
      id: 'line',
      fitId: 'line-fit',
      width,
      height,
      room: width,
      gap: line.gap,
      align: 'center',
      keeps: '77%',
      children: [
        songDifficulty(tokens, {
          x: 0,
          y: centredOn(line.middle, line.size),
          size: line.size,
          weight: 700,
          colour: 'theme.muted',
          room: width - line.gap - line.stars,
          floor: 0.8,
        }),
        rating(tokens, height, line.middle, line.size),
      ],
    }),
  ];
}

const STRIP = {
  padding: 22,
  gap: 16,
  title: { middle: 19, size: 32, room: 528 },
  /** Of the difficulty and the stars. */
  small: { middle: 20, size: 28 },
  difficulty: 240,
} as const;

function stripSong(tokens: SetTokens, pair: PairPlain): StyleNode[] {
  const { width, height } = BOXES.vertical.mapInfo;
  const { padding, gap, title, small, difficulty } = STRIP;
  return [
    {
      type: 'group',
      id: 'strip',
      width,
      height,
      layout: { direction: 'row', gap: 0, align: 'center' },
      children: [
        {
          type: 'group',
          id: 'plate',
          hug: true,
          height,
          padding: [0, padding, 0, padding],
          children: [
            {
              type: 'rect',
              id: 'surface',
              width: '100%',
              height: '100%',
              radius: pair.plateRadius,
              fill: 'theme.surface',
            },
            { type: 'rect', id: 'strut', width: 0, height },
            rowOf('words', height, gap, [
              cap(
                songTitle(tokens, {
                  y: centredOn(title.middle, title.size),
                  size: title.size,
                  weight: 800,
                  room: title.room,
                  floor: small.size / title.size,
                }),
              ),
              cap(
                songDifficulty(tokens, {
                  x: 0,
                  y: centredOn(small.middle, small.size),
                  size: small.size,
                  weight: 700,
                  colour: 'theme.muted',
                  room: difficulty,
                  floor: 1,
                }),
              ),
              rating(tokens, height, small.middle, small.size),
            ]),
          ],
        },
      ],
    },
  ];
}

const DESCRIPTIONS = {
  horizontal: {
    comparison:
      'The pp of two plays side by side on plates, a line between the plays, and a bar for each: the bar of the play behind is shorter by the difference, written between them.',
    playerInfo:
      'The player of one of two plays in a corner: the profile picture, and the name over the mods.',
    accuracy:
      'The accuracy of one of two plays with its grade, the combo and the misses, in one row.',
    mapInfo: 'The title over the difficulty and the star rating, centred between two players.',
  },
  vertical: {
    comparison:
      'The pp of two plays one over the other, with a bar for each between them: the bar of the play behind is shorter at both ends, and the difference stands beside the pp of the one that leads.',
    playerInfo:
      'The player of one of two plays in a centred row: the profile picture, the name and the mods.',
    accuracy:
      'The accuracy of one of two plays with its grade, the combo and the misses, in one centred row.',
    mapInfo: 'The title, the difficulty and the star rating in one centred row on a plate.',
  },
} as const;

export function plainDrawing(pair: PairPlain): PairDrawing {
  return {
    boxes: BOXES,
    failed: {
      line: failedWords,
      size: FAILED_SIZE,
      middle: 1038,
      margin: 36,
      pp: 0.6,
      picture: 0.55,
    },
    describes: DESCRIPTIONS,
    platedSong: ['vertical'],
    comparison: (tokens, shape) => [
      {
        type: 'group',
        id: 'plays',
        x: INSET,
        y: INSET,
        children:
          shape === 'vertical' ? overEachOther(tokens, pair) : besideEachOther(tokens, pair),
      },
    ],
    player: (tokens, shape) =>
      shape === 'vertical' ? arcLinePlayer(tokens, pair) : arcCornerPlayer(tokens, pair),
    figures: (tokens, shape): FigureRow => ({
      gap: FIGURES.words,
      children: figures(tokens, BOXES[shape].accuracy.height),
    }),
    song: (tokens, shape: PairShape) =>
      shape === 'vertical' ? stripSong(tokens, pair) : headSong(tokens),
  };
}
