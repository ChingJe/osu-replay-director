import type { StyleNode } from '../../../types.ts';
import { ACCENT, RULE_COLOUR } from '../expr.ts';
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

const LEFT = 120;
const WIDTH = 840;
const CENTRE = LEFT + WIDTH / 2;
const INK = 'theme.text';
const RADIUS = 186;
const RING = 20;
const CENTRE_Y = 490;

/** A darker or lighter veil over the whole frame, away from the text's own colour. */
const VEIL: StyleNode = {
  type: 'rect',
  id: 'veil',
  width: 1080,
  height: 1920,
  fill: `luma(${INK}) > 0.18 ? alpha(#000000, 0.74) : alpha(#ffffff, 0.74)`,
};

function grade(context: PartContext): StyleNode[] {
  const outer = RADIUS + RING;
  const circle = (id: string, inset: number, width: number, colour: string): StyleNode => ({
    type: 'ellipse',
    id,
    x: inset,
    y: inset,
    width: 2 * (outer - inset),
    height: 2 * (outer - inset),
    stroke: { width, colour, align: 'inside' },
  });
  return [
    placed(
      'grade-circle',
      { x: CENTRE - outer, y: CENTRE_Y - outer, width: 2 * outer, height: 2 * outer },
      [
        circle('grade-outer', 0, 2, `alpha(${INK}, 0.5)`),
        gradeDisc(RING, RADIUS),
        circle('grade-line', RING, 3, `${FAILED} ? ${DANGER} : ${INK}`),
      ],
      { motion: context.motions.pop(1.1, { delay: 100, duration: 600 }) },
    ),
    { ...gradeLetter(context, { x: CENTRE, y: CENTRE_Y, size: 300, ssSize: 240 }), bleed: 64 },
  ];
}

function song(context: PartContext): StyleNode {
  const line = { x: CENTRE, align: 'center', room: WIDTH } as const;
  return placed(
    'song',
    { x: 0, y: 0 },
    [
      {
        ...songText(context, 'title', {
          ...line,
          y: 852,
          size: 72,
          weight: 500,
          colour: INK,
          font: 'display',
        }),
        bleed: 24,
      },
      songText(context, 'version', { ...line, y: 906, size: 36, weight: 400, colour: INK }),
    ],
    { motion: rise(context, 500) },
  );
}

/** A thin line across the card, drawn from the left. */
function rule(context: PartContext, id: string, y: number, delay: number): StyleNode {
  return {
    type: 'rect',
    id,
    x: LEFT,
    y,
    ...context.motions.wipe(WIDTH, { delay, duration: 600 }),
    height: 2,
    fill: `alpha(${INK}, 0.45)`,
  };
}

/** The pp at the left and the accuracy at the right, between two lines. */
function main(context: PartContext): StyleNode {
  const height = 164;
  return placed(
    'main',
    { x: LEFT, y: 942, width: WIDTH, height },
    [
      ppLine(context, {
        close: true,
        width: 440,
        height,
        y: 129,
        size: 144,
        unitSize: 54,
        gap: 10,
        room: 430,
        numberRoom: 350,
        weight: 300,
        colour: INK,
        unitColour: ACCENT,
      }),
      ...failedTexts(context, {
        x: 0,
        y: 96,
        size: 88,
        weight: 400,
        timeY: 142,
        timeSize: 36,
        room: 430,
        colour: DANGER,
      }),
      accuracyText(context, {
        x: WIDTH,
        y: 129,
        align: 'right',
        size: 96,
        weight: 300,
        colour: INK,
        room: 370,
      }),
    ],
    { motion: rise(context, 600) },
  );
}

function comboAndScore(context: PartContext): StyleNode {
  const name = { y: 62, size: 28, colour: INK } as const;
  const value = { y: 65, weight: 400, colour: INK } as const;
  return placed(
    'combo-score',
    { x: LEFT, y: 1108, width: WIDTH, height: 92 },
    [
      figureName(context, 'combo', { ...name, x: 0 }),
      figure(context, 'combo', { ...value, x: 150, align: 'left', size: 54, room: 190 }),
      figureName(context, 'score', { ...name, x: 400 }),
      figure(context, 'score', { ...value, x: WIDTH, align: 'right', size: 54, room: 286 }),
    ],
    { motion: rise(context, 700) },
  );
}

function judgements(context: PartContext): StyleNode {
  const cell = 210;
  const height = 158;
  return judgementCells(
    { x: LEFT, y: 1202, width: WIDTH, height, cell, step: cell },
    rise(context, 800),
    [
      {
        type: 'rect',
        id: 'counts-rule',
        visible: 'index > 0',
        y: 24,
        width: 2,
        height: height - 48,
        fill: RULE_COLOUR,
      },
      judgementText(context, 'name', {
        x: cell / 2,
        y: 52,
        align: 'center',
        size: 34,
        weight: 500,
        colour: KIND_COLOUR,
      }),
      judgementText(context, 'count', {
        x: cell / 2,
        y: 126,
        align: 'center',
        size: 72,
        weight: 300,
        colour: INK,
        font: 'numbers',
        room: cell - 24,
      }),
    ],
  );
}

function player(context: PartContext): StyleNode {
  const picture = 124;
  const nameX = picture + 28;
  const placeRoom = 300;
  return placed(
    'player-row',
    { x: LEFT, y: 1388 },
    [
      placed(
        'player-picture',
        { x: 0, y: 0, width: picture, height: picture },
        avatar(context, 'result-avatar', picture, { kind: 'none' }),
      ),
      ...playerTexts(context, {
        x: nameX,
        y: 54,
        secondY: 106,
        size: 58,
        secondSize: 36,
        room: besidePlace(WIDTH - nameX, placeRoom + 20),
      }).map((text) => (text.id === 'player-name' ? { ...text, bleed: 24 } : text)),
      ...placeTexts(context, {
        x: WIDTH,
        align: 'right',
        y: 62,
        labelY: 106,
        size: 80,
        labelSize: 30,
        room: placeRoom,
      }),
    ],
    { motion: rise(context, 900) },
  );
}

export const LINES_RESULTS: VerticalCardDrawing = {
  describes:
    'The grade in a thin double circle over the song, the pp, the accuracy, the combo, the score, the judgements and the player between thin lines.',
  nodes: (context) => [
    { ...VEIL, opacity: context.motions.progress({ delay: 0, duration: 500 }) },
    finalTag(context, { x: LEFT, y: 218, width: WIDTH, height: 52, size: 32 }),
    ...grade(context),
    placed(
      'grade-mods',
      { x: CENTRE - 300, y: 712, width: 600, height: 56 },
      modChips(context, { id: 'result-mods', size: 40, width: 600, align: 'center' }),
      { visible: 'var(--showMods)', motion: rise(context, 450) },
    ),
    song(context),
    rule(context, 'rule-main', 942, 500),
    main(context),
    rule(context, 'rule-figures', 1106, 600),
    comboAndScore(context),
    rule(context, 'rule-counts', 1200, 700),
    judgements(context),
    rule(context, 'rule-player', 1360, 800),
    player(context),
    creditLine(context, { x: CENTRE, y: 1576, align: 'center', colour: INK }),
  ],
};
