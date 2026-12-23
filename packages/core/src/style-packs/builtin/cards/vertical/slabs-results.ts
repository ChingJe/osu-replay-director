import type { StyleNode } from '../../../types.ts';
import { ACCENT, inkOn } from '../expr.ts';
import { avatar, modChips, placed } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import { KIND_COLOUR } from '../parts/judgements.ts';
import type { VerticalCardDrawing } from './drawing.ts';
import {
  DANGER,
  FAILED,
  accuracyText,
  besidePlace,
  creditLine,
  failedTexts,
  figure,
  figureName,
  finalTag,
  gradeDisc,
  gradeLetter,
  judgementCells,
  judgementText,
  placeTexts,
  playerTexts,
  ppLine,
  rise,
  songText,
} from './results-parts.ts';
import { slab } from './slab.ts';

const LEFT = 120;
const WIDTH = 840;
const CENTRE = LEFT + WIDTH / 2;
const SURFACE = 'theme.surfaceSolid';
const SHADOW = '#000000';
const RADIUS = 178;
const RING = 26;
const CENTRE_Y = 486;

function grade(context: PartContext): StyleNode[] {
  const outer = RADIUS + RING;
  const side = 2 * outer;
  return [
    placed(
      'grade-circle',
      { x: CENTRE - outer, y: CENTRE_Y - outer, width: side, height: side },
      [
        {
          type: 'ellipse',
          id: 'grade-shadow',
          x: 10,
          y: 10,
          width: side,
          height: side,
          fill: SHADOW,
        },
        {
          type: 'ellipse',
          id: 'grade-ring',
          width: side,
          height: side,
          fill: `${FAILED} ? ${DANGER} : ${ACCENT}`,
        },
        gradeDisc(RING, RADIUS),
      ],
      { motion: context.motions.pop(1.8, { delay: 100, duration: 500 }) },
    ),
    {
      ...gradeLetter(context, { x: CENTRE, y: CENTRE_Y, size: 300, ssSize: 230 }),
      rotate: -6,
      shadow: { x: 10, y: 10, blur: 0, colour: SHADOW },
    },
  ];
}

function song(context: PartContext): StyleNode {
  const line = { x: CENTRE, align: 'center', room: WIDTH - 90 } as const;
  return placed(
    'song',
    { x: 0, y: 0 },
    [
      { ...slab('song-slab', { width: WIDTH, height: 124, lean: 30 }, SURFACE), x: LEFT, y: 778 },
      songText(context, 'title', {
        ...line,
        y: 838,
        size: 64,
        weight: 900,
        colour: 'theme.text',
        font: 'display',
      }),
      songText(context, 'version', { ...line, y: 888, size: 38, weight: 800, colour: ACCENT }),
    ],
    { motion: rise(context, 500) },
  );
}

/** The pp across the card, the largest number of it. */
function ppSlab(context: PartContext): StyleNode {
  const size = { width: WIDTH - 10, height: 158, lean: 40 } as const;
  return placed(
    'pp-plate',
    { x: LEFT, y: 912 },
    [
      { ...slab('pp-shadow', size, SHADOW), x: 10, y: 10 },
      { ...slab('pp-fill', size, ACCENT), visible: `not (${FAILED})` },
      { ...slab('failed-fill', size, DANGER), visible: FAILED },
      ppLine(context, {
        close: true,
        width: size.width,
        height: size.height,
        align: 'center',
        y: 130,
        size: 144,
        unitSize: 72,
        gap: 8,
        room: 660,
        numberRoom: 540,
        weight: 900,
        colour: inkOn(ACCENT),
      }),
      ...failedTexts(context, {
        x: size.width / 2,
        align: 'center',
        y: 98,
        size: 92,
        weight: 900,
        timeY: 142,
        timeSize: 38,
        room: 660,
        colour: inkOn(DANGER),
      }),
    ],
    { motion: context.motions.from(-160, 0, { delay: 600, duration: 380 }) },
  );
}

/** A dark slab with the edge of the accent at its left. */
function darkSlab(id: string, size: Parameters<typeof slab>[1]): StyleNode[] {
  const edge = 14;
  return [
    slab(`${id}-fill`, size, SURFACE),
    slab(`${id}-edge`, { ...size, width: size.lean + edge }, ACCENT),
  ];
}

const FIGURES = { height: 104, lean: 26 } as const;

function accuracyAndCombo(context: PartContext): StyleNode {
  const { height, lean } = FIGURES;
  const half = (WIDTH + lean) / 2 - 5;
  const y = 80;
  return placed(
    'accuracy-combo',
    { x: LEFT, y: 1094, width: WIDTH, height },
    [
      ...darkSlab('accuracy', { width: half, height, lean }),
      accuracyText(context, {
        x: half / 2 + 8,
        y,
        align: 'center',
        size: 80,
        weight: 900,
        colour: 'theme.text',
        room: half - 2 * lean - 40,
      }),
      placed('combo-part', { x: WIDTH - half, y: 0, width: half, height }, [
        ...darkSlab('combo', { width: half, height, lean }),
        figureName(context, 'combo', { x: 58, y: 66, size: 32, colour: 'theme.muted', flat: true }),
        figure(context, 'combo', {
          x: half - lean - 16,
          y,
          align: 'right',
          size: 74,
          weight: 900,
          colour: 'theme.text',
          room: 204,
        }),
      ]),
    ],
    { motion: context.motions.from(160, 0, { delay: 700, duration: 380 }) },
  );
}

function score(context: PartContext): StyleNode {
  const size = { width: WIDTH, height: 78, lean: 20 } as const;
  return placed(
    'score-row',
    { x: LEFT, y: 1208 },
    [
      ...darkSlab('score', size),
      figureName(context, 'score', { x: 58, y: 50, size: 32, colour: 'theme.muted', flat: true }),
      figure(context, 'score', {
        x: WIDTH - 40,
        y: 59,
        align: 'right',
        size: 60,
        weight: 900,
        colour: 'theme.text',
        room: 520,
      }),
    ],
    { motion: context.motions.from(-160, 0, { delay: 800, duration: 380 }) },
  );
}

function judgements(context: PartContext): StyleNode {
  const cell = 222;
  const step = 206;
  const height = 126;
  const lean = 22;
  const head = 10;
  const top = (lean * head) / height;
  return judgementCells(
    { x: LEFT, y: 1296, width: WIDTH, height, cell, step },
    rise(context, 900),
    [
      slab('counts-plate', { width: cell, height, lean }, SURFACE),
      {
        ...slab('counts-head', { width: cell - lean + top, height: head, lean: top }, KIND_COLOUR),
        x: lean - top,
      },
      judgementText(context, 'name', {
        x: cell / 2 + 6,
        y: 48,
        align: 'center',
        size: 34,
        weight: 900,
        colour: KIND_COLOUR,
        flat: true,
      }),
      judgementText(context, 'count', {
        x: cell / 2 - 4,
        y: 109,
        align: 'center',
        size: 66,
        weight: 900,
        colour: 'theme.text',
        font: 'numbers',
        room: cell - 2 * lean - 14,
      }),
    ],
  );
}

function player(context: PartContext): StyleNode {
  const picture = 104;
  const nameX = picture + 34;
  const placeRoom = 270;
  const from = picture / 2;
  const right = WIDTH - 44;
  return placed(
    'player-row',
    { x: LEFT + 6, y: 1440 },
    [
      {
        ...slab('player-slab', { width: WIDTH - 6 - from, height: 110, lean: 24 }, SURFACE),
        x: from,
      },
      placed(
        'player-picture',
        { x: 0, y: 0, width: picture, height: picture },
        avatar(context, 'result-avatar', picture, { kind: 'none' }),
      ),
      ...playerTexts(context, {
        x: nameX,
        y: 46,
        secondY: 92,
        size: 50,
        secondSize: 34,
        room: besidePlace(right - nameX, placeRoom + 20),
      }),
      ...placeTexts(context, {
        x: right,
        align: 'right',
        y: 58,
        labelY: 96,
        size: 74,
        labelSize: 30,
        room: placeRoom,
      }),
    ],
    { motion: rise(context, 1000) },
  );
}

export const SLABS_RESULTS: VerticalCardDrawing = {
  describes:
    'The grade in a thick ring over the pp on a wide leaning slab, the accuracy, the combo, the score and the judgements on slabs under it, and the player.',
  nodes: (context) => [
    finalTag(context, {
      x: LEFT,
      y: 212,
      width: WIDTH,
      height: 50,
      size: 34,
      fill: 'theme.text',
      ink: inkOn('theme.text'),
    }),
    ...grade(context),
    placed(
      'grade-mods',
      { x: CENTRE - 300, y: 712, width: 600, height: 56 },
      modChips(context, { id: 'result-mods', size: 40, width: 600, align: 'center' }),
      { visible: 'var(--showMods)', motion: rise(context, 450) },
    ),
    song(context),
    ppSlab(context),
    accuracyAndCombo(context),
    score(context),
    judgements(context),
    player(context),
    creditLine(context, { x: CENTRE, y: 1586, align: 'center', colour: 'theme.muted' }),
  ],
};
