import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { inkCopy, inkRect, plate, rect } from '../../paper-draw.ts';
import { RISO_INKS } from '../../riso-inks.ts';
import { ACCENT, inkOn } from '../expr.ts';
import { avatar, modChips, placed } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import { KIND_COLOUR } from '../parts/judgements.ts';
import { LEFT, WIDTH as OUTER_WIDTH } from './drawing.ts';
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

const { secondInk } = RISO_INKS;
const INK = 'theme.text';
const PAPER = 'theme.surfaceSolid';
const OFF = 8;
const WIDTH = OUTER_WIDTH - OFF;
const CENTRE = LEFT + WIDTH / 2;

const PRINT = { y: 298, height: 450, frame: 14 } as const;
const SHEET = { x: LEFT, y: 800, width: WIDTH, height: 782 } as const;
const MARGIN = 22;
const ROOM = WIDTH - 2 * MARGIN;
const HALF = { width: 314, height: 146, off: 6 } as const;

function print(context: PartContext): StyleNode[] {
  const { frame, height } = PRINT;
  const picture = { width: WIDTH - 2 * frame, height: height - 2 * frame };
  const letter = gradeLetter(context, {
    x: CENTRE,
    y: PRINT.y + height / 2,
    size: 390,
    ssSize: 340,
  });
  return [
    placed(
      'grade-print',
      { x: LEFT, y: PRINT.y, width: WIDTH, height },
      [
        plate(secondInk, 'grade-frame', { width: WIDTH, height, fill: PAPER, off: OFF }),
        {
          type: 'group',
          id: 'grade-inside',
          x: frame,
          y: frame,
          ...picture,
          clip: true,
          children: gradePicture(picture),
        },
      ],
      { motion: { opacity: context.motions.progress({ delay: 100, duration: 400 }) } },
    ),
    inkCopy(letter, OFF, 'position', { colour: secondInk }),
    letter,
  ];
}

function song(context: PartContext): StyleNode[] {
  const line = { x: WIDTH / 2, align: 'center', room: ROOM, flat: true } as const;
  return [
    songText(context, 'title', {
      ...line,
      y: 80,
      size: 58,
      weight: 900,
      colour: INK,
      font: 'display',
    }),
    songText(context, 'version', { ...line, y: 128, size: 37, weight: 700, colour: secondInk }),
  ];
}

function ppBlock(context: PartContext): StyleNode {
  const { width, height, off } = HALF;
  return placed(
    'pp-block',
    { x: MARGIN, y: 152 },
    [
      inkRect('pp-ink', HALF, secondInk, off),
      rect('pp-fill', { width, height, fill: `${FAILED} ? ${DANGER} : ${ACCENT}` }),
      onChip(
        ppLine(context, {
          width,
          height,
          align: 'center',
          y: 108,
          size: 102,
          unitSize: 48,
          gap: 4,
          room: width - 32,
          numberRoom: 220,
          weight: 900,
          colour: context.tokens.inks.pp ?? INK,
        }),
      ),
      ...failedTexts(context, {
        x: width / 2,
        align: 'center',
        y: 84,
        size: 72,
        weight: 900,
        timeY: 126,
        timeSize: 34,
        room: width - 36,
        colour: inkOn(DANGER),
      }).map((node) => onChip(node)),
    ],
    { motion: rise(context, 650) },
  );
}

function accuracyBlock(context: PartContext): StyleNode {
  const { width, height } = HALF;
  return placed(
    'accuracy-block',
    { x: WIDTH - MARGIN - width, y: 152 },
    [
      rect('accuracy-fill', { width, height, fill: RISO_INKS.flat }),
      onChip(
        accuracyText(context, {
          x: width / 2,
          y: 102,
          align: 'center',
          size: 82,
          weight: 900,
          colour: INK,
          flat: true,
          room: width - 36,
        }),
      ),
    ],
    { motion: rise(context, 650) },
  );
}

function comboAndScore(context: PartContext): StyleNode {
  const name = { y: 34, size: 28, colour: 'theme.muted', flat: true } as const;
  const value = { y: 90, weight: 900, colour: INK, flat: true } as const;
  return placed(
    'combo-score',
    { x: MARGIN, y: 312, width: ROOM, height: 108 },
    [
      figureName(context, 'combo', { ...name, x: 0 }),
      figure(context, 'combo', { ...value, x: 0, align: 'left', size: 56, room: 230 }),
      figureName(context, 'score', { ...name, x: 270 }),
      figure(context, 'score', { ...value, x: 270, align: 'left', size: 56, room: 374 }),
      rect('combo-score-rule', { y: 105, width: ROOM, height: 3, fill: INK }),
    ],
    { motion: rise(context, 750) },
  );
}

function judgements(context: PartContext): StyleNode {
  const cell = { width: 152, height: 126 } as const;
  const band = 44;
  return judgementCells(
    { x: MARGIN, y: 434, width: ROOM, height: cell.height, cell: cell.width, step: 164 },
    rise(context, 850),
    [
      rect('counts-plate', { ...cell, fill: RISO_INKS.flat }),
      rect('counts-band', { width: cell.width, height: band, fill: KIND_COLOUR }),
      onChip(
        judgementText(context, 'name', {
          x: 12,
          y: 33,
          size: 31,
          weight: 800,
          colour: INK,
          flat: true,
        }),
      ),
      onChip(
        judgementText(context, 'count', {
          x: cell.width - 12,
          y: 108,
          align: 'right',
          size: 58,
          weight: 900,
          colour: INK,
          font: 'numbers',
          flat: true,
          room: cell.width - 24,
        }),
      ),
    ],
  );
}

function player(context: PartContext): StyleNode {
  const picture = 112;
  const nameX = 142;
  return placed(
    'player-row',
    { x: MARGIN, y: 584 },
    [
      placed(
        'player-picture',
        { x: 4, y: 4, width: picture, height: picture },
        avatar(context, 'result-avatar', picture, {
          kind: 'paper',
          frame: 4,
          off: 6,
          ink: secondInk,
        }),
      ),
      ...playerTexts(context, {
        x: nameX,
        y: 52,
        secondY: 100,
        size: 47,
        secondSize: 34,
        room: besidePlace(ROOM - nameX),
        colour: INK,
        secondColour: 'theme.muted',
        flat: true,
      }),
      ...placeTexts(context, {
        x: ROOM,
        align: 'right',
        y: 58,
        labelY: 102,
        size: 72,
        labelSize: 30,
        room: PLACE_ROOM,
        colour: secondInk,
        labelColour: 'theme.muted',
        flat: true,
      }),
    ],
    { motion: rise(context, 950) },
  );
}

export const PAPER_RESULTS: VerticalCardDrawing = {
  describes:
    'The grade printed on the picture of the beatmap, over a sheet of paper with the pp, the accuracy, the combo, the score, the judgements and the player.',
  nodes: (context) => [
    finalTag(context, {
      x: LEFT,
      y: 232,
      width: OUTER_WIDTH,
      height: 50,
      size: 32,
      fill: PAPER,
      ink: INK,
    }),
    ...print(context),
    placed(
      'grade-mods',
      { x: CENTRE - 300, y: 716, width: 600, height: 62 },
      modChips(context, { id: 'result-mods', size: 44, width: 600, align: 'center' }),
      { visible: 'var(--showMods)', motion: rise(context, 450) },
    ),
    placed(
      'sheet-part',
      SHEET,
      [
        plate(secondInk, 'sheet', {
          width: SHEET.width,
          height: SHEET.height,
          fill: PAPER,
          off: OFF,
        }),
        ...song(context),
        ppBlock(context),
        accuracyBlock(context),
        comboAndScore(context),
        judgements(context),
        player(context),
        creditLine(context, { x: MARGIN, y: 758, colour: 'theme.muted', flat: true }),
      ],
      { motion: rise(context, 500) },
    ),
  ],
};
