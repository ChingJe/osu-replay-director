import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { CUT_COLOURS, CUT_INSET, cutEdge, cutPlate, cutPoints } from '../../cut-draw.ts';
import {
  gemInk,
  gemOr,
  gemSetting,
  gemStone,
  insetCut,
  whenFlat,
  whenGem,
} from '../../gem-draw.ts';
import { ACCENT, inkOn } from '../expr.ts';
import { avatar, gradeFrame, modChips, placed } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import { KIND_COLOUR } from '../parts/judgements.ts';
import { CENTRE, LEFT, WIDTH } from './drawing.ts';
import type { VerticalCardDrawing } from './drawing.ts';
import {
  DANGER,
  FAILED,
  PLACE_ROOM,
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

const HALF = { width: 343, height: 146, cut: 28 } as const;
const PLATE = 'theme.surfaceSolid';
const { light } = CUT_COLOURS;

function song(context: PartContext): StyleNode {
  const box = { width: WIDTH, height: 134, cut: 28 } as const;
  const line = { x: WIDTH / 2, align: 'center', room: WIDTH - 40, flat: true } as const;
  return placed(
    'song',
    { x: LEFT, y: 834 },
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
      songText(context, 'version', { ...line, y: 113, size: 38, weight: 500, colour: light }),
    ],
    { motion: rise(context, 550) },
  );
}

/** How far the pp's stone stands inside its setting. */
const PP_STONE_GAP = 5;

/** The pp's gem, cut at the left as the flat plate is. */
function ppStone(): StyleNode[] {
  const { width, height, cut } = HALF;
  const setting = {
    x0: CUT_INSET,
    y0: CUT_INSET,
    x1: width - CUT_INSET,
    y1: height - CUT_INSET,
    cut: { tl: cut, bl: cut },
  };
  const inner = insetCut(cut, PP_STONE_GAP);
  const stone = {
    x0: PP_STONE_GAP,
    y0: PP_STONE_GAP,
    x1: width - PP_STONE_GAP,
    y1: height - PP_STONE_GAP,
    cut: { tl: inner, bl: inner },
  };
  const sizes = { bright: 54, top: 5, bottom: 8, left: 9, lower: 36, right: 12, dark: 34 };
  return [
    gemSetting('pp-gem-setting', setting, ACCENT),
    ...gemStone('pp-gem', stone, ACCENT, sizes),
  ].map((node) => whenGem({ ...node, visible: `not (${FAILED})` }));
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
      whenFlat(facet('pp-fill', ACCENT, `not (${FAILED})`)),
      ...ppStone(),
      facet('failed-fill', DANGER, FAILED),
      whenFlat(cutEdge('pp-edge', { cut, colour: light })),
      onChip(
        ppLine(context, {
          width,
          height,
          align: 'center',
          y: 107,
          size: 102,
          unitSize: 50,
          gap: 5,
          room: 297,
          numberRoom: 234,
          numberAlign: 'right',
          weight: 700,
          colour: gemOr(gemInk(ACCENT), inkOn(ACCENT)),
        }),
      ),
      ...failedTexts(context, {
        x: width / 2,
        align: 'center',
        y: 84,
        size: 72,
        weight: 800,
        timeY: 126,
        timeSize: 34,
        room: 290,
        colour: inkOn(DANGER),
      }).map((node) => onChip(node)),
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
        room: 299,
      }),
    ],
    { motion: rise(context, 650) },
  );
}

function comboAndScore(context: PartContext): StyleNode {
  const box = { width: WIDTH, height: 112 } as const;
  const name = { y: 38, size: 28, colour: 'theme.muted', flat: true } as const;
  const value = { y: 95, weight: 700, colour: 'theme.text', flat: true } as const;
  return placed(
    'combo-score',
    { x: LEFT, y: 1130, ...box },
    [
      cutPlate('combo-score-plate', { ...box, cut: 18, fill: PLATE }),
      figureName(context, 'combo', { ...name, x: 26 }),
      figure(context, 'combo', { ...value, x: 26, align: 'left', size: 56, room: 220 }),
      figureName(context, 'score', { ...name, x: 294 }),
      figure(context, 'score', { ...value, x: 294, align: 'left', size: 56, room: 370 }),
    ],
    { motion: rise(context, 750) },
  );
}

function judgements(context: PartContext): StyleNode {
  const cell = { width: 168, height: 124 } as const;
  const cut = 24;
  return judgementCells(
    { x: LEFT, y: 1250, width: WIDTH, height: cell.height, cell: cell.width, step: 176 },
    rise(context, 850),
    [
      cutPlate('counts-plate', { ...cell, cut, fill: PLATE }),
      cutEdge('counts-edge', { cut, colour: KIND_COLOUR }),
      judgementText(context, 'name', {
        x: 24,
        y: 45,
        size: 32,
        weight: 700,
        colour: KIND_COLOUR,
        flat: true,
      }),
      judgementText(context, 'count', {
        x: cell.width - 16,
        y: 102,
        align: 'right',
        size: 58,
        weight: 700,
        colour: 'theme.text',
        font: 'numbers',
        flat: true,
        room: cell.width - 32,
      }),
    ],
  );
}

function player(context: PartContext): StyleNode {
  const box = { width: WIDTH, height: 144 } as const;
  const picture = 108;
  const nameX = 146;
  const right = WIDTH - 24;
  return placed(
    'player-row',
    { x: LEFT, y: 1382, ...box },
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
        room: besidePlace(right - nameX),
        flat: true,
      }),
      ...placeTexts(context, {
        x: right,
        align: 'right',
        y: 72,
        labelY: 115,
        size: 70,
        labelSize: 30,
        room: PLACE_ROOM,
        flat: true,
      }),
    ],
    { motion: rise(context, 950) },
  );
}

function credit(context: PartContext): StyleNode {
  return placed(
    'credit-row',
    { x: LEFT, y: 1534 },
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
  gems: true,
  describes:
    'The grade on the picture of the beatmap in a diamond, over cut plates with the pp, the accuracy, the combo, the score, the judgements and the player.',
  nodes: (context) => [
    finalTag(context, {
      x: LEFT,
      // The tip of the gem's setting reaches higher than the flat diamond's.
      y: gemOr(220, 232),
      width: WIDTH,
      height: 50,
      size: 32,
      fill: CUT_COLOURS.raised,
      ink: light,
    }),
    ...gradeFrame(context, {
      id: 'grade',
      cx: CENTRE,
      cy: 568,
      radius: 0,
      circle: { delay: 100, duration: 400 },
      letter: { delay: 350, duration: 300 },
    }),
    placed(
      'grade-mods',
      { x: CENTRE - 300, y: 752, width: 600, height: 62 },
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
