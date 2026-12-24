import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { ACCENT, inkOn } from '../expr.ts';
import { avatar, modChips, modChipsWidth, placed } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import { KIND_COLOUR } from '../parts/judgements.ts';
import { LEFT, WIDTH } from './drawing.ts';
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
  placeRoom,
  placeTexts,
  playerTexts,
  ppLine,
  rise,
  songText,
} from './results-parts.ts';

const GAP = 8;
const SURFACE = 'theme.surfaceSolid';
const LIGHT = 'theme.text';

const GRADE = { y: 340, side: 368, frame: 16, bar: 20 } as const;
const PP_HEIGHT = 216;
const BESIDE = { x: GRADE.side + GAP, width: WIDTH - GRADE.side - GAP } as const;

const fill = (id: string, width: number | string, height: number, colour: string): StyleNode => ({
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
      size: 310,
      ssSize: 244,
    }),
  ];
}

function ppBlock(context: PartContext): StyleNode {
  const { x, width } = BESIDE;
  const height = PP_HEIGHT;
  return placed(
    'pp-plate',
    { x: LEFT + x, y: GRADE.y },
    [
      { ...fill('pp-fill', width, height, ACCENT), visible: `not (${FAILED})` },
      { ...fill('failed-fill', width, height, DANGER), visible: FAILED },
      onChip(
        ppLine(context, {
          close: true,
          width,
          height,
          align: 'center',
          y: 155,
          size: 144,
          unitSize: 52,
          gap: 5,
          room: width - 28,
          numberRoom: 238,
          weight: 800,
          colour: inkOn(ACCENT),
        }),
      ),
      ...failedTexts(context, {
        x: width / 2,
        align: 'center',
        y: 122,
        size: 90,
        weight: 900,
        timeY: 174,
        timeSize: 40,
        room: width - 40,
        colour: inkOn(DANGER),
      }).map((node) => onChip(node)),
    ],
    { motion: context.motions.from(60, 0, { delay: 250, duration: 400 }) },
  );
}

function accuracyBlock(context: PartContext): StyleNode {
  const { x, width } = BESIDE;
  const y = GRADE.y + PP_HEIGHT + GAP;
  const height = GRADE.y + GRADE.side + GRADE.bar - y;
  return placed(
    'accuracy-plate',
    { x: LEFT + x, y },
    [
      fill('accuracy-fill', width, height, LIGHT),
      onChip(
        accuracyText(context, {
          x: width / 2,
          y: 118,
          align: 'center',
          size: 104,
          weight: 800,
          colour: inkOn(LIGHT),
          flat: true,
          room: width - 28,
        }),
      ),
    ],
    { motion: context.motions.from(60, 0, { delay: 350, duration: 400 }) },
  );
}

function song(context: PartContext): StyleNode {
  const height = 176;
  const mods = { size: 40, width: 290 } as const;
  const room = WIDTH - 56;
  return placed(
    'song',
    { x: LEFT, y: 736 },
    [
      fill('song-plate', WIDTH, height, SURFACE),
      songText(context, 'title', {
        x: 28,
        y: 76,
        size: 64,
        weight: 800,
        colour: 'theme.text',
        font: 'display',
        flat: true,
        room,
      }),
      songText(context, 'version', {
        x: 28,
        y: 142,
        size: 42,
        weight: 700,
        colour: ACCENT,
        flat: true,
        room: `${room} - 20 - ${modChipsWidth(mods)}`,
      }),
      placed(
        'grade-mods',
        { x: WIDTH - 28 - mods.width, y: 100, width: mods.width, height: 56 },
        modChips(context, { id: 'result-mods', ...mods, align: 'end', fitsWidth: true }),
        { visible: 'var(--showMods)' },
      ),
    ],
    { motion: rise(context, 500) },
  );
}

function comboAndScore(context: PartContext): StyleNode {
  const height = 160;
  const combo = 270;
  const score = WIDTH - combo - GAP;
  const block = (id: 'combo' | 'score', x: number, width: number): StyleNode =>
    placed(`${id}-block`, { x, y: 0, width, height }, [
      fill(`${id}-plate`, width, height, SURFACE),
      figureName(context, id, { x: 22, y: 46, size: 30, colour: 'theme.muted', flat: true }),
      figure(context, id, {
        x: 22,
        y: 130,
        align: 'left',
        size: 84,
        weight: 800,
        colour: 'theme.text',
        flat: true,
        room: width - 50,
      }),
    ]);
  return placed(
    'combo-score',
    { x: LEFT, y: 920, width: WIDTH, height },
    [block('combo', 0, combo), block('score', combo + GAP, score)],
    { motion: rise(context, 600) },
  );
}

function judgements(context: PartContext): StyleNode {
  const cell = 168;
  const height = 184;
  const head = 64;
  return judgementCells(
    { x: LEFT, y: 1088, width: WIDTH, height, cell, step: cell + GAP },
    rise(context, 700),
    [
      fill('counts-plate', cell, height, SURFACE),
      fill('counts-head', cell, head, KIND_COLOUR),
      onChip(
        judgementText(context, 'name', {
          x: cell / 2,
          y: 46,
          align: 'center',
          size: 40,
          weight: 800,
          colour: inkOn(KIND_COLOUR),
          flat: true,
          room: cell - 24,
        }),
      ),
      judgementText(context, 'count', {
        x: cell / 2,
        y: 152,
        align: 'center',
        size: 72,
        weight: 800,
        colour: 'theme.text',
        font: 'numbers',
        flat: true,
        room: cell - 16,
      }),
    ],
  );
}

function player(context: PartContext): StyleNode {
  const height = 196;
  const picture = 136;
  const nameX = picture + 40;
  const place = placeRoom(280, 208);
  return placed(
    'player-row',
    { x: LEFT, y: 1280 },
    [
      fill('player-plate', WIDTH, height, SURFACE),
      placed(
        'player-picture',
        { x: 20, y: 28, width: picture, height: picture },
        avatar(context, 'result-avatar', picture, { kind: 'none' }),
      ),
      ...playerTexts(context, {
        x: nameX,
        y: 90,
        secondY: 146,
        size: 52,
        secondSize: 38,
        room: besidePlace(WIDTH - nameX - 20, place),
        flat: true,
      }),
      placed(
        'place-block',
        { x: `${WIDTH} - ${place}`, y: 0, width: place, height },
        [
          fill('place-plate', '100%', height, ACCENT),
          ...placeTexts(context, {
            x: `${place} / 2`,
            align: 'center',
            y: 112,
            labelY: 160,
            size: 108,
            labelSize: 32,
            room: `${place} - 32`,
            colour: inkOn(ACCENT),
            labelColour: inkOn(ACCENT),
            flat: true,
          }).map((node) => onChip(node)),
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
      y: 276,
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
      { x: LEFT, y: 1484, width: WIDTH, height: 56 },
      [
        fill('credit-plate', WIDTH, 56, SURFACE),
        creditLine(context, {
          x: WIDTH / 2,
          y: 38,
          align: 'center',
          colour: 'theme.muted',
          flat: true,
        }),
      ],
      { visible: 'var(--credit)', motion: rise(context, 900) },
    ),
  ],
};
