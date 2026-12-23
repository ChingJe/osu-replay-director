import type { StyleNode } from '../../../types.ts';
import { edgeAgainst } from '../../edge-draw.ts';
import { SECONDARY_TEXT } from '../../shared.ts';
import { EDGE_PARAM, withEdgeOption } from '../../switched-edge.ts';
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

const LEFT = 120;
const WIDTH = 840;
const CENTRE = LEFT + WIDTH / 2;
const HALF = { width: 415, height: 150, lean: 30 } as const;

const RING = { cy: 540, radius: 236, line: 14, from: 0.72 * Math.PI, sweep: 1.56 * Math.PI };
const DISC = RING.radius - 18;
const RING_POINTS = 60;

function arc(id: string, colour: string, extra: Record<string, unknown> = {}): StyleNode {
  const at = (step: number): [number, number] => {
    const angle = RING.from + (RING.sweep * step) / RING_POINTS;
    const round = (value: number): number => Math.round(value * 100) / 100;
    return [round(RING.radius * Math.cos(angle)), round(RING.radius * Math.sin(angle))];
  };
  return {
    type: 'polygon',
    id,
    x: RING.radius,
    y: RING.radius,
    close: 'none',
    points: Array.from({ length: RING_POINTS + 1 }, (_, step) => at(step)),
    stroke: { width: RING.line, colour, cap: 'round', join: 'round' },
    ...extra,
  };
}

const wordEdge = (size: number): number => Math.max(2, Math.round(size * 0.05));

/** `nodes`, which stand on the picture itself, with the edge of the `edge` option. */
function onPicture(nodes: readonly StyleNode[]): StyleNode[] {
  return nodes.flatMap((node) => {
    const text = node.type === 'text';
    return withEdgeOption([node], {
      colour: edgeAgainst(text ? String(node.colour) : 'theme.text'),
      scale: 1,
      shape: 2,
      ...(text ? { text: wordEdge(node.size as number) } : {}),
    });
  });
}

const HALVINGS = 7;

/**
 * An arc trimmed to another length is another picture. So the ring grows as two copies of the
 * longest of a few lengths that fits, one at its start and one turned to where it ends: the
 * lengths halve, so the two always meet.
 */
function accuracyRing(fill: string): StyleNode {
  const lengths = Array.from({ length: HALVINGS + 1 }, (_, step) => 1 / 2 ** step);
  const fits = lengths.reduceRight(
    (rest, share) => `${fill} >= ${share} ? ${share} : ${rest}`,
    '0',
  );
  const accuracy = 'clamp(play.accuracy, 0, 1)';
  const copy = (id: string): StyleNode =>
    arc(id, `${FAILED} ? ${DANGER} : ${ACCENT}`, { trimEnd: `${accuracy} * (${fits})` });
  const box = { width: 2 * RING.radius, height: 2 * RING.radius };
  return {
    type: 'group',
    id: 'grade-accuracy',
    visible: `${fill} >= ${lengths.at(-1)}`,
    x: CENTRE - RING.radius,
    y: RING.cy - RING.radius,
    ...box,
    children: [
      copy('grade-ring'),
      {
        type: 'group',
        id: 'grade-ring-turned',
        visible: `${fill} < 1`,
        ...box,
        rotate: `${(RING.sweep * 180) / Math.PI} * ${accuracy} * (${fill} - (${fits}))`,
        children: [copy('grade-ring-end')],
      },
    ],
  };
}

function grade(context: PartContext): StyleNode[] {
  const { motions } = context;
  return [
    {
      type: 'group',
      id: 'grade-circle',
      x: CENTRE - RING.radius,
      y: RING.cy - RING.radius,
      width: 2 * RING.radius,
      height: 2 * RING.radius,
      opacity: motions.progress({ delay: 100, duration: 400 }),
      children: [
        gradeDisc(RING.radius - DISC, DISC),
        arc('grade-track', 'mix(theme.surfaceSolid, theme.text, 0.12)'),
      ],
    },
    accuracyRing(motions.progress({ delay: 100, duration: 800 }, 'in-out-cubic')),
    gradeLetter(context, { x: CENTRE, y: RING.cy, size: 320, ssSize: 236 }),
  ];
}

function song(context: PartContext): StyleNode {
  const line = { x: CENTRE, align: 'center', room: WIDTH } as const;
  return placed(
    'song',
    { x: 0, y: 0 },
    onPicture([
      songText(context, 'title', {
        ...line,
        y: 886,
        size: 60,
        weight: 800,
        colour: 'theme.text',
        font: 'display',
      }),
      songText(context, 'version', {
        ...line,
        y: 938,
        size: 38,
        weight: 700,
        colour: SECONDARY_TEXT,
      }),
    ]),
    { motion: rise(context, 550) },
  );
}

function leaningPlate(id: string, side: 'left' | 'right', fill: string): StyleNode {
  const { width, height, lean } = HALF;
  const points =
    side === 'left'
      ? [
          [lean, 0],
          [width, 0],
          [width - lean, height],
          [0, height],
        ]
      : [
          [0, 0],
          [width - lean, 0],
          [width, height],
          [lean, height],
        ];
  return { type: 'polygon', id, points, fill };
}

function ppPlate(context: PartContext): StyleNode {
  return placed(
    'pp-plate',
    { x: LEFT, y: 974 },
    [
      { ...leaningPlate('pp-fill', 'left', ACCENT), visible: `not (${FAILED})` },
      { ...leaningPlate('failed-fill', 'left', DANGER), visible: FAILED },
      ppLine(context, {
        width: HALF.width,
        height: HALF.height,
        align: 'center',
        y: 111,
        size: 104,
        unitSize: 52,
        gap: 4,
        room: 330,
        numberRoom: 262,
        weight: 800,
        colour: inkOn(ACCENT),
      }),
      ...failedTexts(context, {
        x: HALF.width / 2,
        align: 'center',
        y: 88,
        size: 72,
        weight: 900,
        timeY: 130,
        timeSize: 34,
        room: 330,
        colour: inkOn(DANGER),
      }),
    ],
    { motion: rise(context, 650) },
  );
}

function accuracyPlate(context: PartContext): StyleNode {
  return placed(
    'accuracy-plate',
    { x: LEFT + WIDTH - HALF.width, y: 974 },
    [
      leaningPlate('accuracy-fill', 'right', 'theme.surface'),
      {
        type: 'rect',
        id: 'accuracy-rule',
        width: HALF.width - HALF.lean,
        height: 6,
        fill: ACCENT,
      },
      accuracyText(context, {
        x: HALF.width / 2,
        y: 106,
        align: 'center',
        size: 84,
        weight: 800,
        colour: 'theme.text',
        flat: true,
        room: 340,
      }),
    ],
    { motion: rise(context, 650) },
  );
}

function comboAndScore(context: PartContext): StyleNode {
  const name = { y: 58, size: 28, colour: 'theme.muted', flat: true } as const;
  const value = { y: 63, weight: 800, colour: 'theme.text', flat: true } as const;
  return placed(
    'combo-score',
    { x: LEFT, y: 1138, width: WIDTH, height: 92 },
    [
      {
        type: 'rect',
        id: 'combo-score-plate',
        width: WIDTH,
        height: 92,
        fill: 'theme.surface',
      },
      figureName(context, 'combo', { ...name, x: 28 }),
      figure(context, 'combo', { ...value, x: 150, align: 'left', size: 50, room: 190 }),
      figureName(context, 'score', { ...name, x: 440 }),
      figure(context, 'score', { ...value, x: 812, align: 'right', size: 46, room: 232 }),
    ],
    { motion: rise(context, 750) },
  );
}

function judgements(context: PartContext): StyleNode {
  const cell = { width: 207, height: 122 } as const;
  return judgementCells(
    { x: LEFT, y: 1246, width: WIDTH, height: cell.height, cell: cell.width, step: 211 },
    rise(context, 850),
    [
      { type: 'rect', id: 'counts-plate', ...cell, fill: 'theme.surface' },
      {
        type: 'rect',
        id: 'counts-rule',
        y: cell.height - 6,
        width: cell.width,
        height: 6,
        fill: KIND_COLOUR,
      },
      judgementText(context, 'name', {
        x: 18,
        y: 42,
        size: 32,
        weight: 800,
        colour: KIND_COLOUR,
        flat: true,
      }),
      judgementText(context, 'count', {
        x: 189,
        y: 100,
        align: 'right',
        size: 58,
        weight: 800,
        colour: 'theme.text',
        font: 'numbers',
        flat: true,
        room: 171,
      }),
    ],
  );
}

function player(context: PartContext): StyleNode {
  const nameX = 140;
  const placeRoom = 290;
  return placed(
    'player-row',
    { x: LEFT, y: 1402 },
    [
      placed(
        'player-picture',
        { x: 0, y: 0, width: 116, height: 116 },
        avatar(context, 'result-avatar', 116, { kind: 'none' }),
      ),
      ...onPicture([
        ...playerTexts(context, {
          x: nameX,
          y: 50,
          secondY: 98,
          size: 48,
          secondSize: 34,
          room: besidePlace(WIDTH - nameX, placeRoom + 20),
        }),
        ...placeTexts(context, {
          x: WIDTH,
          align: 'right',
          y: 58,
          labelY: 100,
          size: 72,
          labelSize: 30,
          room: placeRoom,
        }),
      ]),
    ],
    { motion: rise(context, 950) },
  );
}

export const PLAIN_RESULTS: VerticalCardDrawing = {
  describes:
    'The grade in a ring as long as the accuracy, over the pp, the accuracy, the combo, the score, the judgements and the player.',
  resultsParams: [{ ...EDGE_PARAM, default: true }],
  nodes: (context) => [
    // Clear of the ring, whose line starts at 297.
    finalTag(context, { x: LEFT, y: 226, width: WIDTH, height: 52, size: 32 }),
    ...grade(context),
    placed(
      'grade-mods',
      { x: CENTRE - 300, y: 736, width: 600, height: 62 },
      modChips(context, { id: 'result-mods', size: 44, width: 600, align: 'center' }),
      { visible: 'var(--showMods)', motion: rise(context, 450) },
    ),
    song(context),
    ppPlate(context),
    accuracyPlate(context),
    comboAndScore(context),
    judgements(context),
    player(context),
    ...onPicture([creditLine(context, { x: LEFT, y: 1576, colour: 'theme.muted', flat: true })]),
  ],
};
