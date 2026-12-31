/** Facet for two plays: plates with cut corners round a cut stone that says who is ahead. */

import type { StyleNode } from '../../../types.ts';
import { cutEdge, cutPlate } from '../../cut-draw.ts';
import { setText } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { PairGems } from '../variant-token-types.ts';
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
import { centredLine, cornerPlayer, onSide } from './around.ts';
import type { FailedAt, FigureRow, PairDrawing } from './drawing.ts';
import {
  COMPARISON_BOXES,
  INK,
  MUTED,
  SURFACE,
  WEIGHT,
  gemComparison,
  gemVars,
  words,
} from './gem-comparison.ts';
import { huggingPlate } from './gem-plates.ts';
import { FAILED, beside, failedLine } from './failed.ts';
import { centredOn, rowOf } from './geometry.ts';
import type { PairBoxes, PairShape } from './geometry.ts';
import { EDGE, EDGE_WIDTH, modPlates, modsRoom, SMALLEST } from './parts.ts';

const FAILED_SIZE = { horizontal: 32, vertical: 30 } as const;

/** The width the line of a failed play takes from the name in a vertical video, px. */
const FAILED_ROOM = 175;

const BOXES = {
  horizontal: {
    comparison: COMPARISON_BOXES.horizontal,
    playerInfo: { x: 18, y: 16, width: 620, height: 120 },
    accuracy: { x: 24, y: 984, width: 420, height: 66 },
    mapInfo: { x: 600, y: 22, width: 720, height: 64 },
  },
  vertical: {
    comparison: COMPARISON_BOXES.vertical,
    playerInfo: { x: 200, y: 199, width: 680, height: 52 },
    accuracy: { x: 200, y: 251, width: 680, height: 40 },
    mapInfo: { x: 72, y: 131, width: 936, height: 44 },
  },
} as const satisfies PairBoxes;

const ACCENT = 'theme.accent';

interface Picture {
  readonly side: number;
  readonly cut: number;
  // At least half the plate's cut, or a corner of the picture sticks out of the plate.
  readonly inset: number;
  /** The cut of the picture's own corners. */
  readonly inner: number;
  readonly initial: number;
}

/** The picture of a player on a plate, its corners cut as the plate's are. */
function framedPicture(
  tokens: SetTokens,
  shape: PairGems,
  at: { y: number },
  spec: Picture,
): StyleNode {
  const { side, cut, inset, inner, initial } = spec;
  const picture = side - 2 * inset;
  const corner = (id: string, points: number[][]): StyleNode => ({
    type: 'polygon',
    id,
    points,
    fill: SURFACE,
  });
  return {
    type: 'group',
    id: 'framed',
    visible: 'var(--avatar)',
    y: at.y,
    width: side,
    height: side,
    children: [
      cutPlate('frame', {
        width: side,
        height: side,
        cut,
        fill: SURFACE,
        line: shape.outline,
      }),
      cutEdge('frame-mark', { cut }),
      playerPicture(tokens, {
        x: inset,
        y: inset,
        side: picture,
        radius: 0,
        initial: { size: initial, weight: WEIGHT },
        edge: 4,
        over: [
          corner('corner-upper', [
            [0, 0],
            [inner, 0],
            [0, inner],
          ]),
          corner('corner-lower', [
            [picture, picture],
            [picture - inner, picture],
            [picture, picture - inner],
          ]),
        ],
      }),
    ],
  };
}

interface ModSizes {
  readonly width: number;
  readonly height: number;
  readonly size: number;
  readonly gap: number;
  /** Of the plate of a speed. */
  readonly speed: number;
}

function mods(tokens: SetTokens, shape: PairGems, sizes: ModSizes): StyleNode {
  const { width, height, size, gap, speed } = sizes;
  const plate = (id: string, wide: number): StyleNode =>
    cutPlate(id, { width: wide, height, cut: 9, fill: shape.raised, line: shape.outline });
  return modPlates(tokens, {
    width,
    height,
    size,
    gap,
    weight: WEIGHT,
    ink: INK,
    plate: plate('mod-plate', width),
    filled: true,
    speed: { lead: gap, width: speed, plate: plate('mod-speed-plate', speed) },
  });
}

interface NamePlate {
  readonly height: number;
  readonly cut: number;
  readonly pad: number;
  readonly size: number;
  /** Of the name. */
  readonly room: number | string;
}

const namePlate = (
  tokens: SetTokens,
  shape: PairGems,
  spec: NamePlate & { mirrored?: boolean; y?: number },
): StyleNode =>
  huggingPlate('name-plate', {
    height: spec.height,
    cut: spec.cut,
    pad: spec.pad,
    fill: SURFACE,
    line: shape.outline,
    mark: true,
    mirrored: spec.mirrored ?? false,
    ...(spec.y === undefined ? {} : { y: spec.y }),
    visible: 'var(--name) and player.name != null',
    children: [
      playerName(tokens, {
        x: 0,
        y: centredOn(spec.height / 2, spec.size),
        size: spec.size,
        weight: WEIGHT,
        room: spec.room,
      }),
    ],
  });

const CORNER = {
  inset: 6,
  gap: 10,
  picture: { side: 108, cut: 18, inset: 9, inner: 12, initial: 48 },
  name: { height: 64, cut: 14, pad: 8, size: 40, most: 380 },
  mods: { y: 72, width: 62, height: 36, size: 22, gap: 5, speed: 80 },
} as const;

/** The player in a corner: the picture at the edge of the frame, the name over the mods beside it. */
function platedCornerPlayer(tokens: SetTokens, shape: PairGems): StyleNode[] {
  const { inset, picture, gap, name } = CORNER;
  return cornerPlayer({
    inset,
    width: BOXES.horizontal.playerInfo.width,
    picture: { side: picture.side, gap, node: framedPicture(tokens, shape, { y: 0 }, picture) },
    texts: ({ left, width, room }) => {
      const row = (id: string, y: number, height: number, child: StyleNode): StyleNode =>
        fittedRow({
          id,
          fitId: `${id}-fit`,
          y,
          width,
          height,
          room,
          gap: 0,
          ...(left ? {} : { align: 'end' }),
          keeps: '50%',
          children: [child],
        });
      const textRoom = Math.min(name.most, room) - 2 * (name.cut + name.pad);
      return [
        row(
          'named',
          0,
          name.height,
          namePlate(tokens, shape, { ...name, room: textRoom, mirrored: !left }),
        ),
        row('moded', CORNER.mods.y, CORNER.mods.height, mods(tokens, shape, CORNER.mods)),
      ];
    },
  });
}

const failedWords = (tokens: SetTokens, at: FailedAt): StyleNode => ({
  ...onBaseline(
    setText(tokens, {
      id: 'failed',
      text: '',
      x: at.x,
      y: centredOn(at.y, at.size),
      size: at.size,
      weight: 700,
      colour: 'theme.judgement.miss',
    }),
  ),
  outline: { width: EDGE_WIDTH, colour: EDGE },
});

const LINE = {
  gap: 10,
  picture: { side: 50, cut: 14, inset: 7, inner: 10, initial: SMALLEST },
  name: { height: 46, cut: 9, pad: 15, size: 36, least: 120 },
  mods: { width: 56, height: 38, size: 28, gap: 5, speed: 86 },
} as const;

/** The player in one centred row. */
function platedLinePlayer(tokens: SetTokens, shape: PairGems): StyleNode[] {
  const { width, height } = BOXES.vertical.playerInfo;
  const { picture, gap, name } = LINE;
  const plates = LINE.mods;
  const taken = modsRoom({ ...plates, speed: { lead: plates.gap, width: plates.speed } });
  const room = `max(${name.least}, ${width - picture.side - 2 * gap} - (${beside(FAILED_ROOM, taken)})) - ${2 * (name.cut + name.pad)}`;
  return [
    centredLine({ width, height }, gap, [
      framedPicture(tokens, shape, { y: (height - picture.side) / 2 }, picture),
      namePlate(tokens, shape, { ...name, room, y: (height - name.height) / 2 }),
      { ...mods(tokens, shape, plates), y: (height - plates.height) / 2, optional: FAILED },
      failedLine(failedWords(tokens, { x: 0, y: height / 2, size: FAILED_SIZE.vertical })),
    ]),
  ];
}

interface Figures {
  readonly height: number;
  readonly cut: number;
  readonly pad: number;
  readonly size: number;
  /** Down the line of the style. */
  readonly y: number;
}

const FIGURES: Readonly<Record<PairShape, Figures>> = {
  horizontal: { height: 66, cut: 12, pad: 6, size: 30, y: 0 },
  vertical: { height: 38, cut: 11, pad: 7, size: 29, y: 1 },
};

/** Between the accuracy, the combo and the misses, and within them, as shares of the size. */
const SPACES = { figures: 0.85, grade: 0.35, count: 0.3 } as const;

function figures(tokens: SetTokens, shape: PairGems, of: PairShape): StyleNode {
  const { height, cut, pad, size, y } = FIGURES[of];
  const baseline = centredOn(height / 2, size);
  const word = (id: string, text: string, colour = INK): StyleNode =>
    words(tokens, { id, text, y: baseline, size, colour });
  return huggingPlate('box', {
    height,
    cut,
    pad,
    y,
    fill: SURFACE,
    line: shape.outline,
    mark: true,
    mirrored: of === 'vertical' ? false : onSide('right'),
    children: [
      rowOf('counts', height, Math.round(size * SPACES.figures), [
        rowOf('accurate', height, Math.round(size * SPACES.grade), [
          word('accuracy', '{accuracy.text}%'),
          { ...word('grade', '{grade}', 'grade.colour'), visible: 'grade != null' },
        ]),
        word('combo', `{thousands(combo)}${tokens.counters.comboMark}`),
        rowOf('missed', height, Math.round(size * SPACES.count), [
          {
            ...word('miss-label', 'Miss', 'theme.judgement.miss'),
            uppercase: 'theme.uppercase',
            letterSpacing: '0.1em',
          },
          word('misses', '{count.miss}'),
        ]),
      ]),
    ],
  });
}

interface Song {
  readonly title: { readonly size: number; readonly room: number; readonly floor: number };
  readonly meta: { readonly size: number; readonly difficulty: number };
}

const SONG: Readonly<Record<PairShape, Song>> = {
  horizontal: {
    title: { size: 36, room: 440, floor: 0.74 },
    meta: { size: 24, difficulty: 300 },
  },
  vertical: {
    title: { size: 32, room: 360, floor: SMALLEST / 32 },
    meta: { size: SMALLEST, difficulty: 300 },
  },
};

const SONG_PLATE = { cut: 14, pad: 20, hugPad: 40, gap: { title: 26, meta: 18 } } as const;

/** The title, then the star rating and the difficulty. */
function songWords(tokens: SetTokens, of: PairShape): StyleNode[] {
  const { height } = BOXES[of].mapInfo;
  const { title, meta } = SONG[of];
  const baseline = centredOn(height / 2, meta.size);
  const radius = meta.size * 0.42;
  return [
    songTitle(tokens, {
      x: 0,
      y: centredOn(height / 2, title.size),
      size: title.size,
      weight: WEIGHT,
      room: title.room,
      floor: title.floor,
    }),
    rowOf('meta', height, SONG_PLATE.gap.meta, [
      {
        type: 'group',
        id: 'rating',
        visible: STARS_SHOWN,
        hug: true,
        children: [
          songStar(radius, baseline - meta.size * 0.36, radius, ACCENT),
          {
            ...songStars(tokens, {
              x: radius * 2 + 6,
              y: baseline,
              size: meta.size,
              colour: INK,
            }),
            weight: WEIGHT,
          },
        ],
      },
      {
        ...songDifficulty(tokens, {
          x: 0,
          y: baseline,
          size: meta.size,
          weight: 600,
          colour: MUTED,
          room: meta.difficulty,
          floor: Math.min(1, SMALLEST / meta.size),
          bare: true,
        }),
        visible: DIFFICULTY_SHOWN,
        uppercase: 'theme.uppercase',
        letterSpacing: '0.1em',
      },
    ]),
  ];
}

/** The song on one plate: of a set width between two players, as wide as its words over them. */
function platedSong(tokens: SetTokens, shape: PairGems, of: PairShape): StyleNode[] {
  const { width, height } = BOXES[of].mapInfo;
  const { cut, pad, hugPad, gap } = SONG_PLATE;
  const look = { fill: SURFACE, line: shape.outline };
  if (of === 'vertical') {
    const said = rowOf('said', height, gap.title, songWords(tokens, of));
    return [
      centredLine({ width, height }, 0, [
        huggingPlate('plate', { height, cut, pad: hugPad, mark: true, children: [said], ...look }),
      ]),
    ];
  }
  return [
    cutPlate('plate', { width, height, cut, ...look }),
    cutEdge('plate-mark', { cut }),
    fittedRow({
      id: 'line',
      fitId: 'line-fit',
      width,
      height,
      room: width - 2 * pad,
      gap: gap.title,
      align: 'center',
      keeps: '50%',
      children: songWords(tokens, of),
    }),
  ];
}

const DESCRIPTIONS = {
  horizontal: {
    comparison:
      'A cut stone under the line between two plays, its two halves holding their pp: the half of the play ahead is lit, faceted and grows outwards, and carries the difference.',
    playerInfo:
      'The player of one of two plays in a corner: the profile picture, the name and the mods on cut plates.',
    accuracy:
      'The accuracy of one of two plays with its grade, the combo and the misses, on one cut plate.',
    mapInfo: 'The title, the star rating and the difficulty on one cut plate, between two players.',
  },
  vertical: {
    comparison:
      'A cut stone on the line between two plays, the pp of one in its upper half and of the other in its lower: the half of the play ahead is lit, faceted and widens, and carries the difference.',
    playerInfo:
      'The player of one of two plays in a centred row: the profile picture, the name and the mods on cut plates.',
    accuracy:
      'The accuracy of one of two plays with its grade, the combo and the misses, on one centred cut plate.',
    mapInfo: 'The title, the star rating and the difficulty on one centred cut plate.',
  },
} as const;

export function gemPairDrawing(shape: PairGems): PairDrawing {
  return {
    boxes: BOXES,
    failed: {
      line: failedWords,
      size: FAILED_SIZE,
      middle: 948,
      margin: 24,
      pp: 0.55,
      picture: 0.55,
    },
    describes: DESCRIPTIONS,
    platedSong: [],
    vars: gemVars,
    comparison: (tokens, of) => gemComparison(tokens, shape, of),
    player: (tokens, of) =>
      of === 'vertical' ? platedLinePlayer(tokens, shape) : platedCornerPlayer(tokens, shape),
    figures: (tokens, of): FigureRow => ({ gap: 0, children: [figures(tokens, shape, of)] }),
    song: (tokens, of) => platedSong(tokens, shape, of),
  };
}
