import type { StyleNode } from '../../../types.ts';
import { CUT_COLOURS, cutEdge, cutPlate, cutPoints } from '../../cut-draw.ts';
import { ACCENT, inkOn } from '../expr.ts';
import { avatar, gradeFrame, modChips, placed } from '../parts/index.ts';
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
const CENTRE = LEFT + WIDTH / 2;
const HALF = { width: 415, height: 146, cut: 28 } as const;
const PLATE = 'theme.surfaceSolid';
const { light } = CUT_COLOURS;

function song(context: PartContext): StyleNode {
  const box = { width: WIDTH, height: 134, cut: 28 } as const;
  const line = { x: WIDTH / 2, align: 'center', room: WIDTH - 2 * box.cut, flat: true } as const;
  return placed(
    'song',
    { x: LEFT, y: 832 },
    [
      cutPlate('song-plate', { ...box, fill: PLATE }),
      songText(context, 'title', {
        ...line,
        y: 66,
        size: 58,
        weight: 700,
        colour: 'theme.text',
        font: 'display',
      }),
      songText(context, 'version', { ...line, y: 113, size: 37, weight: 500, colour: light }),
    ],
    { motion: rise(context, 550) },
  );
}

function ppPlate(context: PartContext): StyleNode {
  const { width, height, cut } = HALF;
  const facet = (id: string, fill: string, visible: string): StyleNode => ({
    type: 'polygon',
    id,
    visible,
    points: cutPoints(width, height, cut, 'tl bl'),
    fill,
  });
  return placed(
    'pp-plate',
    { x: LEFT, y: 976 },
    [
      facet('pp-fill', ACCENT, `not (${FAILED})`),
      facet('failed-fill', DANGER, FAILED),
      cutEdge('pp-edge', { cut, colour: light }),
      ppLine(context, {
        width,
        height,
        align: 'center',
        y: 107,
        size: 102,
        unitSize: 50,
        gap: 5,
        room: 340,
        numberRoom: 266,
        numberAlign: 'right',
        weight: 700,
        colour: inkOn(ACCENT),
      }),
      ...failedTexts(context, {
        x: width / 2,
        align: 'center',
        y: 84,
        size: 72,
        weight: 800,
        timeY: 126,
        timeSize: 34,
        room: 340,
        colour: inkOn(DANGER),
      }),
    ],
    { motion: rise(context, 650) },
  );
}

function accuracyPlate(context: PartContext): StyleNode {
  const { width, height, cut } = HALF;
  return placed(
    'accuracy-plate',
    { x: LEFT + WIDTH - width, y: 976 },
    [
      cutPlate('accuracy-fill', { width, height, cut, corners: 'tr br', fill: PLATE }),
      accuracyText(context, {
        x: width / 2,
        y: 102,
        align: 'center',
        size: 84,
        weight: 700,
        colour: 'theme.text',
        flat: true,
        room: 340,
      }),
    ],
    { motion: rise(context, 650) },
  );
}

function comboAndScore(context: PartContext): StyleNode {
  const box = { width: WIDTH, height: 90 } as const;
  const name = { y: 56, size: 28, colour: 'theme.muted', flat: true } as const;
  const value = { y: 61, weight: 700, colour: 'theme.text', flat: true } as const;
  return placed(
    'combo-score',
    { x: LEFT, y: 1132, ...box },
    [
      cutPlate('combo-score-plate', { ...box, cut: 18, fill: PLATE }),
      figureName(context, 'combo', { ...name, x: 34 }),
      figure(context, 'combo', { ...value, x: 172, align: 'left', size: 50, room: 220 }),
      figureName(context, 'score', { ...name, x: 440 }),
      figure(context, 'score', { ...value, x: 806, align: 'right', size: 47, room: 244 }),
    ],
    { motion: rise(context, 750) },
  );
}

/** A cut plate for each judgement, the cut filled with the judgement's colour. */
function judgements(context: PartContext): StyleNode {
  const cell = { width: 204, height: 124 } as const;
  const cut = 24;
  return judgementCells(
    { x: LEFT, y: 1232, width: WIDTH, height: cell.height, cell: cell.width, step: 212 },
    rise(context, 850),
    [
      cutPlate('counts-plate', { ...cell, cut, fill: PLATE }),
      cutEdge('counts-edge', { cut, colour: KIND_COLOUR }),
      judgementText(context, 'name', {
        x: 26,
        y: 45,
        size: 32,
        weight: 700,
        colour: KIND_COLOUR,
        flat: true,
      }),
      judgementText(context, 'count', {
        x: cell.width - 22,
        y: 102,
        align: 'right',
        size: 58,
        weight: 700,
        colour: 'theme.text',
        font: 'numbers',
        flat: true,
        room: cell.width - 44,
      }),
    ],
  );
}

function player(context: PartContext): StyleNode {
  const box = { width: WIDTH, height: 144 } as const;
  const picture = 108;
  const nameX = 154;
  const right = WIDTH - 30;
  const placeRoom = 270;
  return placed(
    'player-row',
    { x: LEFT, y: 1366, ...box },
    [
      cutPlate('player-plate', { ...box, cut: 24, corners: 'tr br', fill: PLATE }),
      placed(
        'player-picture',
        { x: 18, y: 18, width: picture, height: picture },
        avatar(context, 'result-avatar', picture, { kind: 'none' }),
      ),
      ...playerTexts(context, {
        x: nameX,
        y: 67,
        secondY: 114,
        size: 48,
        secondSize: 34,
        room: besidePlace(right - nameX, placeRoom + 20),
        flat: true,
      }),
      ...placeTexts(context, {
        x: right,
        align: 'right',
        y: 72,
        labelY: 115,
        size: 70,
        labelSize: 30,
        room: placeRoom,
        flat: true,
      }),
    ],
    { motion: rise(context, 950) },
  );
}

function credit(context: PartContext): StyleNode {
  return placed(
    'credit-row',
    { x: LEFT, y: 1520 },
    [
      cutPlate('credit-plate', { width: WIDTH, height: 56, cut: 14, fill: PLATE }),
      creditLine(context, { x: 24, y: 38, colour: 'theme.muted', flat: true }),
    ],
    {
      visible: 'var(--credit)',
      motion: { opacity: context.motions.progress({ delay: 1100, duration: 600 }) },
    },
  );
}

export const CUT_RESULTS: VerticalCardDrawing = {
  describes:
    'The grade on the picture of the beatmap in a diamond, over cut plates with the pp, the accuracy, the combo, the score, the judgements and the player.',
  nodes: (context) => [
    finalTag(context, {
      x: LEFT,
      y: 222,
      width: WIDTH,
      height: 50,
      size: 32,
      fill: CUT_COLOURS.raised,
      ink: light,
    }),
    ...gradeFrame(context, {
      id: 'grade',
      cx: CENTRE,
      cy: 564,
      radius: 0,
      circle: { delay: 100, duration: 400 },
      letter: { delay: 350, duration: 300 },
    }),
    placed(
      'grade-mods',
      { x: CENTRE - 300, y: 748, width: 600, height: 62 },
      modChips(context, { id: 'result-mods', size: 44, width: 600, align: 'center' }),
      { visible: 'var(--showMods)', motion: rise(context, 450) },
    ),
    song(context),
    ppPlate(context),
    accuracyPlate(context),
    comboAndScore(context),
    judgements(context),
    player(context),
    credit(context),
  ],
};
