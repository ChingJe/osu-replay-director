import type { StyleNode } from '../../../types.ts';
import { ACCENT, inkOn } from '../expr.ts';
import { avatar, modChips, placed } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import { KIND_COLOUR } from '../parts/judgements.ts';
import type { VerticalCardDrawing } from './drawing.ts';
import {
  DANGER,
  FAILED,
  RANKED,
  accuracyText,
  besidePlace,
  creditLine,
  failedTexts,
  figure,
  figureName,
  finalTag,
  gradeLetter,
  gradePicture,
  judgementCells,
  judgementText,
  placeTexts,
  playerTexts,
  ppLine,
  rise,
  songText,
} from './results-parts.ts';

const LEFT = 120;
const WIDTH = 840;
const GAP = 8;
const SURFACE = 'theme.surfaceSolid';
const LIGHT = 'theme.text';

/** The square of the grade: its frame, and the bar in the accent under it. */
const GRADE = { y: 278, side: 460, frame: 18, bar: 20 } as const;
const BESIDE = { x: GRADE.side + GAP, width: WIDTH - GRADE.side - GAP } as const;

const fill = (id: string, width: number, height: number, colour: string): StyleNode => ({
  type: 'rect',
  id,
  width,
  height,
  fill: colour,
});

function grade(context: PartContext): StyleNode[] {
  const { side, frame, bar, y } = GRADE;
  const inner = side - 2 * frame;
  return [
    placed(
      'grade-square',
      { x: LEFT, y, width: side, height: side + bar },
      [
        fill('grade-frame', side, side, SURFACE),
        placed(
          'grade-inside',
          { x: frame, y: frame, width: inner, height: inner },
          gradePicture({ width: inner, height: inner }),
        ),
        {
          ...fill('grade-bar', side, bar, `${FAILED} ? ${DANGER} : ${ACCENT}`),
          y: side,
          ...context.motions.wipe(side, { delay: 200, duration: 600 }),
        },
      ],
      { motion: context.motions.from(-60, 0, { delay: 100, duration: 400 }) },
    ),
    gradeLetter(context, {
      x: LEFT + side / 2,
      y: y + side / 2,
      size: 380,
      ssSize: 300,
    }),
  ];
}

function ppBlock(context: PartContext): StyleNode {
  const { x, width } = BESIDE;
  const height = 250;
  return placed(
    'pp-plate',
    { x: LEFT + x, y: GRADE.y },
    [
      { ...fill('pp-fill', width, height, ACCENT), visible: `not (${FAILED})` },
      { ...fill('failed-fill', width, height, DANGER), visible: FAILED },
      ppLine(context, {
        close: true,
        width,
        height,
        align: 'center',
        y: 177,
        size: 152,
        unitSize: 60,
        gap: 6,
        room: width - 40,
        numberRoom: 260,
        weight: 800,
        colour: inkOn(ACCENT),
      }),
      ...failedTexts(context, {
        x: width / 2,
        align: 'center',
        y: 144,
        size: 104,
        weight: 900,
        timeY: 200,
        timeSize: 42,
        room: width - 40,
        colour: inkOn(DANGER),
      }),
    ],
    { motion: context.motions.from(60, 0, { delay: 250, duration: 400 }) },
  );
}

function accuracyBlock(context: PartContext): StyleNode {
  const { x, width } = BESIDE;
  const y = GRADE.y + 250 + GAP;
  const height = GRADE.y + GRADE.side + GRADE.bar - y;
  return placed(
    'accuracy-plate',
    { x: LEFT + x, y },
    [
      fill('accuracy-fill', width, height, LIGHT),
      accuracyText(context, {
        x: width / 2,
        y: 146,
        align: 'center',
        size: 108,
        weight: 800,
        colour: inkOn(LIGHT),
        flat: true,
        room: width - 40,
      }),
    ],
    { motion: context.motions.from(60, 0, { delay: 350, duration: 400 }) },
  );
}

function song(context: PartContext): StyleNode {
  const height = 164;
  const mods = 330;
  const room = WIDTH - 56;
  return placed(
    'song',
    { x: LEFT, y: 766 },
    [
      fill('song-plate', WIDTH, height, SURFACE),
      songText(context, 'title', {
        x: 28,
        y: 72,
        size: 62,
        weight: 800,
        colour: 'theme.text',
        font: 'display',
        flat: true,
        room,
      }),
      songText(context, 'version', {
        x: 28,
        y: 132,
        size: 42,
        weight: 700,
        colour: ACCENT,
        flat: true,
        room: `${room} - (var(--showMods) ? ${mods + 20} : 0)`,
      }),
      placed(
        'grade-mods',
        { x: WIDTH - 28 - mods, y: 90, width: mods, height: 56 },
        modChips(context, { id: 'result-mods', size: 40, width: mods, align: 'end' }),
        { visible: 'var(--showMods)' },
      ),
    ],
    { motion: rise(context, 500) },
  );
}

function comboAndScore(context: PartContext): StyleNode {
  const height = 150;
  const combo = 320;
  const score = WIDTH - combo - GAP;
  const block = (id: 'combo' | 'score', x: number, width: number): StyleNode =>
    placed(`${id}-block`, { x, y: 0, width, height }, [
      fill(`${id}-plate`, width, height, SURFACE),
      figureName(context, id, { x: 24, y: 44, size: 30, colour: 'theme.muted', flat: true }),
      figure(context, id, {
        x: 24,
        y: 122,
        align: 'left',
        size: 82,
        weight: 800,
        colour: 'theme.text',
        flat: true,
        room: width - 58,
      }),
    ]);
  return placed(
    'combo-score',
    { x: LEFT, y: 938, width: WIDTH, height },
    [block('combo', 0, combo), block('score', combo + GAP, score)],
    { motion: rise(context, 600) },
  );
}

function judgements(context: PartContext): StyleNode {
  const cell = 204;
  const height = 176;
  const head = 62;
  return judgementCells(
    { x: LEFT, y: 1096, width: WIDTH, height, cell, step: cell + GAP },
    rise(context, 700),
    [
      fill('counts-plate', cell, height, SURFACE),
      fill('counts-head', cell, head, KIND_COLOUR),
      judgementText(context, 'name', {
        x: cell / 2,
        y: 45,
        align: 'center',
        size: 40,
        weight: 800,
        colour: inkOn(KIND_COLOUR),
        flat: true,
        room: cell - 24,
      }),
      judgementText(context, 'count', {
        x: cell / 2,
        y: 146,
        align: 'center',
        size: 80,
        weight: 800,
        colour: 'theme.text',
        font: 'numbers',
        flat: true,
        room: cell - 24,
      }),
    ],
  );
}

/** The player on a block, and right of it the play's place among the website's scores. */
function player(context: PartContext): StyleNode {
  const height = 196;
  const picture = 160;
  const nameX = picture + 44;
  const place = 280;
  return placed(
    'player-row',
    { x: LEFT, y: 1280 },
    [
      fill('player-plate', WIDTH, height, SURFACE),
      placed(
        'player-picture',
        { x: 18, y: 18, width: picture, height: picture },
        avatar(context, 'result-avatar', picture, { kind: 'none' }),
      ),
      ...playerTexts(context, {
        x: nameX,
        y: 90,
        secondY: 146,
        size: 60,
        secondSize: 40,
        room: besidePlace(WIDTH - nameX - 28, place - 8),
        flat: true,
      }),
      placed(
        'place-block',
        { x: WIDTH - place, y: 0, width: place, height },
        [
          fill('place-plate', place, height, ACCENT),
          ...placeTexts(context, {
            x: place / 2,
            align: 'center',
            y: 112,
            labelY: 160,
            size: 108,
            labelSize: 32,
            room: place - 32,
            colour: inkOn(ACCENT),
            labelColour: inkOn(ACCENT),
            flat: true,
          }),
        ],
        { visible: RANKED },
      ),
    ],
    { motion: rise(context, 800) },
  );
}

export const BLOCKS_RESULTS: VerticalCardDrawing = {
  describes:
    'The grade in a framed square beside the pp and the accuracy, over blocks for the song, the combo, the score, the judgements and the player.',
  nodes: (context) => [
    finalTag(context, {
      x: LEFT,
      y: 214,
      width: WIDTH,
      height: 52,
      size: 34,
      fill: LIGHT,
      ink: inkOn(LIGHT),
    }),
    ...grade(context),
    ppBlock(context),
    accuracyBlock(context),
    song(context),
    comboAndScore(context),
    judgements(context),
    player(context),
    placed(
      'credit-block',
      { x: LEFT, y: 1484, width: WIDTH, height: 52 },
      [
        fill('credit-plate', WIDTH, 52, SURFACE),
        creditLine(context, {
          x: WIDTH / 2,
          y: 36,
          align: 'center',
          colour: 'theme.muted',
          flat: true,
        }),
      ],
      { visible: 'var(--credit)', motion: rise(context, 900) },
    ),
  ],
};
