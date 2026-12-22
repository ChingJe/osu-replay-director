/**
 * The results card of a vertical video: one block under the other, without the best scores and the
 * chart of the difficulty that the horizontal cards have.
 */

import type { StyleNode, StylePackManifest, StyleParam } from '../../types.ts';
import { ACCENT_PARAM, SECONDARY_TEXT } from '../shared.ts';
import { cardPack } from './card-pack.ts';
import { ACCENT, fitSize, inkOn, lengthOf, present } from './expr.ts';
import { lookFigures } from './look-faces.ts';
import { avatar, cardText, label, modChips, placed } from './parts/index.ts';
import type { PartContext } from './parts/index.ts';
import { KIND_COLOUR } from './parts/judgements.ts';
import type { CardTokens } from './token-types.ts';

const LEFT = 120;
const WIDTH = 840;
const CENTRE = LEFT + WIDTH / 2;
const DANGER = 'theme.judgement.miss';
/** The two plates side by side, and how far they lean. */
const HALF = { width: 415, height: 150, lean: 30 } as const;

const RING = { cy: 540, radius: 236, line: 14, from: 0.72 * Math.PI, sweep: 1.56 * Math.PI };
const DISC = RING.radius - 18;
const RING_POINTS = 60;

/** Clear of the ring, whose line starts at 297. */
const FINAL_TAG = { y: 226, height: 52, size: 32 } as const;

const FAILED = 'play.failedAt != null';
const RANKED = 'online.leaderboardRank != null and not play.auto';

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

/** Comes in with the ring under it. */
function finalTag(context: PartContext): StyleNode {
  const { y, height, size } = FINAL_TAG;
  return placed(
    'final-tag-at',
    { x: LEFT, y, width: WIDTH, height },
    [
      label(context, {
        id: 'final-tag',
        value: "'Final result'",
        size,
        weight: 800,
        height: height / size,
        fill: 'theme.surfaceSolid',
        ink: 'theme.text',
        caption: true,
        quiet: true,
      }),
    ],
    {
      visible: 'scene.finalTag',
      motion: { opacity: context.motions.progress({ delay: 100, duration: 400 }) },
      extra: { centerX: true },
    },
  );
}

function grade(context: PartContext): StyleNode[] {
  const { motions, tokens } = context;
  const inset = RING.radius - DISC;
  const disc = { width: 2 * DISC, height: 2 * DISC, radius: DISC };
  const enter = motions.progress({ delay: 350, duration: 300 });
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
        {
          type: 'group',
          id: 'grade-inside',
          x: inset,
          y: inset,
          ...disc,
          clip: true,
          children: [
            { type: 'rect', id: 'grade-base', ...disc, fill: 'theme.surfaceSolid' },
            {
              type: 'image',
              id: 'grade-picture',
              src: 'beatmap.background',
              fit: 'cover',
              ...disc,
            },
            {
              type: 'rect',
              id: 'grade-cover',
              width: 2 * DISC,
              height: 2 * DISC,
              fill: `${FAILED} ? alpha(#3c080c, 0.75) : alpha(#080a10, 0.58)`,
            },
          ],
        },
        arc('grade-track', 'mix(theme.surfaceSolid, theme.text, 0.12)'),
      ],
    },
    accuracyRing(motions.progress({ delay: 100, duration: 800 }, 'in-out-cubic')),
    cardText(context, {
      id: 'grade-letter',
      text: '{play.grade}',
      x: CENTRE,
      y: RING.cy,
      align: 'center',
      valign: 'middle',
      size: "play.grade == 'SS' ? 236 : 320",
      weight: 900,
      colour: tokens.inks.gradeLetter,
      font: 'display',
      extra: { textEdge: 'cap', opacity: enter, scale: `1.5 - 0.5 * ${enter}` },
    }),
  ];
}

/** Rises into place `delay` ms after the card starts. */
function rise(context: PartContext, delay: number): Record<string, unknown> {
  return context.motions.from(0, 26, { delay, duration: 450 });
}

function song(context: PartContext): StyleNode {
  const line = (id: string, text: string, y: number, size: number, weight: number) =>
    cardText(context, {
      id,
      visible: present(`beatmap.${id}.text`),
      text,
      x: CENTRE,
      y,
      align: 'center',
      valign: 'baseline',
      size,
      weight,
      colour: id === 'title' ? 'theme.text' : SECONDARY_TEXT,
      font: id === 'title' ? 'display' : 'body',
      cut: WIDTH,
    });
  return placed(
    'song',
    { x: 0, y: 0 },
    [
      line('title', '{beatmap.title.text}', 886, 60, 800),
      line('version', '[{beatmap.version.text}]', 938, 38, 700),
    ],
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

/** The numbers of the card run up together. */
const COUNTING = { delay: 600, duration: 700 } as const;

const PP_TEXT = 'thousands(play.pp ?? 0)';

function ppPlate(context: PartContext): StyleNode {
  const { motions, tokens } = context;
  const middle = HALF.width / 2;
  const onAccent = inkOn(ACCENT);
  const onDanger = inkOn(DANGER);
  return placed(
    'pp-plate',
    { x: LEFT, y: 974 },
    [
      { ...leaningPlate('pp-fill', 'left', ACCENT), visible: `not (${FAILED})` },
      { ...leaningPlate('failed-fill', 'left', DANGER), visible: FAILED },
      {
        type: 'group',
        id: 'pp-line',
        visible: `not (${FAILED})`,
        width: HALF.width,
        height: HALF.height,
        layout: { direction: 'row', gap: 0, align: 'center' },
        children: [
          {
            type: 'group',
            id: 'pp-fit',
            hug: true,
            height: HALF.height,
            fitWidth: 330,
            origin: ['50%', '50%'],
            layout: { direction: 'row', gap: 4 },
            children: [
              cardText(context, {
                id: 'pp',
                text: `{play.pp == null ? '—' : countUp(${PP_TEXT}, ${motions.progress(COUNTING)})}`,
                y: 111,
                valign: 'baseline',
                size: fitSize(104, 262, {
                  widths: lookFigures(tokens),
                  lengths: [`length(${PP_TEXT})`],
                }),
                weight: 800,
                colour: onAccent,
                font: 'numbers',
                flat: true,
                extra: { tabular: true },
              }),
              cardText(context, {
                id: 'pp-unit',
                visible: 'play.pp != null',
                text: "{play.auto ? 'SS pp' : 'pp'}",
                y: 111,
                valign: 'baseline',
                size: 52,
                weight: 800,
                colour: onAccent,
                font: 'numbers',
                flat: true,
              }),
            ],
          },
        ],
      },
      cardText(context, {
        id: 'failed',
        visible: FAILED,
        text: 'FAILED',
        x: middle,
        y: 88,
        align: 'center',
        valign: 'baseline',
        size: 72,
        weight: 900,
        colour: onDanger,
        font: 'numbers',
        flat: true,
        evenFit: 330,
      }),
      cardText(context, {
        id: 'failed-at',
        visible: FAILED,
        text: 'at {play.failedAt.text}',
        x: middle,
        y: 130,
        align: 'center',
        valign: 'baseline',
        size: 34,
        weight: 700,
        colour: onDanger,
        flat: true,
        evenFit: 330,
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
      cardText(context, {
        id: 'accuracy',
        text: context.motions.count('play.accuracy.text', COUNTING),
        x: HALF.width / 2,
        y: 106,
        align: 'center',
        valign: 'baseline',
        size: 84,
        weight: 800,
        colour: 'theme.text',
        font: 'numbers',
        flat: true,
        evenFit: 340,
        extra: { tabular: true },
      }),
    ],
    { motion: rise(context, 650) },
  );
}

function comboAndScore(context: PartContext): StyleNode {
  const { motions, tokens } = context;
  const name = (id: string, text: string, x: number): StyleNode =>
    cardText(context, {
      id: `${id}-label`,
      text,
      x,
      y: 58,
      valign: 'baseline',
      size: 28,
      weight: 800,
      colour: 'theme.muted',
      caption: true,
      fitsSpacing: true,
      flat: true,
    });
  const figure = (
    id: string,
    value: string,
    spec: { x: number; align: 'left' | 'right'; size: number; room: number },
  ): StyleNode =>
    cardText(context, {
      id,
      text: motions.count(value, COUNTING),
      x: spec.x,
      y: 63,
      align: spec.align,
      valign: 'baseline',
      size: fitSize(spec.size, spec.room, {
        widths: lookFigures(tokens),
        lengths: [lengthOf(value)],
      }),
      evenFit: spec.room + 10,
      weight: 800,
      colour: 'theme.text',
      font: 'numbers',
      flat: true,
    });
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
      name('combo', 'Combo', 28),
      figure('combo', 'play.maxCombo.text', { x: 150, align: 'left', size: 50, room: 190 }),
      name('score', 'Score', 440),
      figure('score', 'play.score.text', { x: 812, align: 'right', size: 46, room: 232 }),
    ],
    { motion: rise(context, 750) },
  );
}

function judgements(context: PartContext): StyleNode {
  const cell = { width: 207, height: 122, step: 211 } as const;
  return placed(
    'counts',
    { x: LEFT, y: 1246, width: WIDTH, height: cell.height },
    [
      {
        type: 'repeat',
        id: 'counts-cells',
        each: 'play.judgements',
        max: 4,
        item: {
          type: 'group',
          id: 'counts-cell',
          x: `index * ${cell.step}`,
          width: cell.width,
          height: cell.height,
          children: [
            {
              type: 'rect',
              id: 'counts-plate',
              width: cell.width,
              height: cell.height,
              fill: 'theme.surface',
            },
            {
              type: 'rect',
              id: 'counts-rule',
              y: cell.height - 6,
              width: cell.width,
              height: 6,
              fill: KIND_COLOUR,
            },
            cardText(context, {
              id: 'counts-name',
              text: '{item.name}',
              x: 18,
              y: 42,
              valign: 'baseline',
              size: 32,
              weight: 800,
              colour: KIND_COLOUR,
              flat: true,
            }),
            cardText(context, {
              id: 'counts-count',
              text: '{item.text}',
              x: 189,
              y: 100,
              align: 'right',
              valign: 'baseline',
              size: 58,
              weight: 800,
              colour: 'theme.text',
              font: 'numbers',
              flat: true,
              evenFit: 171,
            }),
          ],
        },
      },
    ],
    { motion: rise(context, 850) },
  );
}

/** The player, and right of them the play's place among the website's scores. */
function player(context: PartContext): StyleNode {
  const NAME_X = 140;
  const PLACE_ROOM = 290;
  const room = `(${RANKED} ? ${WIDTH - NAME_X - PLACE_ROOM - 20} : ${WIDTH - NAME_X})`;
  const rank = 'scene.online and player.globalRank.text != null';
  const second = (id: string, visible: string, text: string, x: number): StyleNode =>
    cardText(context, {
      id,
      visible,
      text,
      x,
      y: 98,
      valign: 'baseline',
      size: 34,
      weight: 700,
      colour: SECONDARY_TEXT,
      evenFit: `${room} - ${x - NAME_X}`,
    });
  const globe = 12;
  return placed(
    'player-row',
    { x: LEFT, y: 1402 },
    [
      placed(
        'player-picture',
        { x: 0, y: 0, width: 116, height: 116 },
        avatar(context, 'result-avatar', 116, { kind: 'none' }),
      ),
      cardText(context, {
        id: 'player-name',
        text: '{player.name}',
        x: NAME_X,
        y: 50,
        valign: 'baseline',
        size: 48,
        weight: 800,
        colour: 'theme.text',
        font: 'display',
        evenFit: room,
      }),
      {
        type: 'group',
        id: 'player-globe',
        visible: rank,
        x: NAME_X + 1,
        y: 86 - globe,
        width: 2 * globe,
        height: 2 * globe,
        children: [
          {
            type: 'ellipse',
            id: 'globe-ring',
            width: 2 * globe,
            height: 2 * globe,
            stroke: { width: 4, colour: 'theme.text' },
          },
          {
            type: 'ellipse',
            id: 'globe-dot',
            x: globe - 4,
            y: globe - 4,
            width: 8,
            height: 8,
            fill: 'theme.text',
          },
        ],
      },
      second('player-rank', rank, '{player.globalRank.text}', NAME_X + 36),
      second(
        'player-played',
        'not scene.online and not play.auto',
        'played {player.playedAt.text}',
        NAME_X,
      ),
      second(
        'player-auto',
        `play.auto and not (${rank})`,
        "{play.mods.text != null ? 'Auto · ' + play.mods.text : 'Auto'}",
        NAME_X,
      ),
      cardText(context, {
        id: 'place',
        visible: RANKED,
        text: '{online.leaderboardRank.text}',
        x: WIDTH,
        y: 58,
        align: 'right',
        valign: 'baseline',
        size: 72,
        weight: 900,
        colour: ACCENT,
        font: 'numbers',
        evenFit: PLACE_ROOM,
      }),
      cardText(context, {
        id: 'place-label',
        visible: RANKED,
        text: "on this map{online.leaderboardFilter != null ? ' · ' + online.leaderboardFilter.text : ''}",
        x: WIDTH,
        y: 100,
        align: 'right',
        valign: 'baseline',
        size: 30,
        weight: 700,
        colour: SECONDARY_TEXT,
        cut: PLACE_ROOM,
      }),
    ],
    { motion: rise(context, 950) },
  );
}

const PARAMS: readonly StyleParam[] = [
  ACCENT_PARAM,
  {
    key: 'showMods',
    kind: 'boolean',
    label: 'Show mods',
    default: true,
    help: 'The mods of the play under the grade. NM when it has none.',
  },
  {
    key: 'credit',
    kind: 'boolean',
    label: 'Credit',
    default: true,
    help: 'A small "made with osu-replay-director" line in the corner.',
  },
];

export function verticalResultsCard(tokens: CardTokens): StylePackManifest {
  return cardPack({
    tokens,
    type: 'results',
    kind: 'results',
    vertical: true,
    description:
      'The grade in a ring as long as the accuracy, over the pp, the accuracy, the combo, the score, the judgements and the player.',
    params: PARAMS,
    natural: 7000,
    centred: false,
    nodes: (context) => [
      finalTag(context),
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
      cardText(context, {
        id: 'credit',
        visible: 'var(--credit)',
        text: 'made with osu-replay-director',
        x: LEFT,
        y: 1576,
        valign: 'baseline',
        size: 28,
        weight: 700,
        colour: 'theme.muted',
        flat: true,
        extra: { opacity: context.motions.progress({ delay: 1100, duration: 600 }) },
      }),
    ],
  });
}
