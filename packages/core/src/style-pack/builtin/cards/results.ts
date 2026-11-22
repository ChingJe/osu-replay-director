/**
 * The results card: no frame, four blocks straight on the background. At the top the beatmap
 * (its title, its stars and its CS, AR, OD and HP); under it the player; on the left either the
 * player's best scores with this play inserted among them (with the osu! API, for a passed play
 * of a player that takes a place among them) or the difficulty over time (every other case:
 * without the API, a failed play, Auto, a play that takes no place, the switch off); in the middle
 * the grade in its frame; on the right the score, the combo, the pp, the accuracy and the counts
 * of the judgements.
 */

import type { StyleNode, StylePackManifest } from '../../types.ts';
import { cardPack } from './card-pack.ts';
import { ACCENT, inkOn } from './expr.ts';
import { ATTRIBUTE_BARS } from './geometry.ts';
import {
  avatar,
  cardText,
  facts,
  gradeFrame,
  judgementCells,
  label,
  legend,
  modChips,
  placed,
  strainChart,
  topPlayRow,
} from './parts/index.ts';
import type { Fact, PartContext } from './parts/index.ts';
import { ACCENT_PARAM, ARC_CARD_TOKENS } from './tokens.ts';
import type { CardTokens } from './tokens.ts';

const DANGER = 'theme.judgement.miss';
/** The test of the layout with the best scores, and of there being a difficulty to draw. */
const TOP_PLAYS =
  'var(--topPlays) and scene.online and play.failedAt == null and not play.auto and online.topPlayIndex != null';
const HAS_STRAIN = 'length(beatmap.strainCurve) >= 2';

/** Where the best scores' list stands, how high a row is and how many rows are in view. */
const LIST = { x: 446, y: 330, width: 368, rowHeight: 58, top: 42, rows: 8 } as const;
/** The best scores' insertion: when this play slides in among them, ms of the pack's time. */
const INSERT = { delay: 1700, duration: 450 } as const;
const RIGHT_X = 1490;

/** The names of the facts the left column's row of figures can hold. */
const CLIENT = "match(client, 'stable', 'osu!stable', 'lazer', 'osu!lazer', client)";

function title(context: PartContext): StyleNode {
  const { motions } = context;
  return placed(
    'head',
    { x: 0, y: 0 },
    [
      {
        type: 'group',
        id: 'head-title',
        x: 80,
        y: 50,
        width: 0,
        height: 0,
        layout: { direction: 'row', gap: 12 },
        children: [
          cardText(context, {
            id: 'title',
            text: '{beatmap.title.text}',
            size: 46,
            weight: 900,
            colour: 'theme.text',
            font: 'display',
            fit: 560,
          }),
          cardText(context, {
            id: 'version',
            text: '[{beatmap.version.text}]',
            size: 46,
            weight: 900,
            colour: ACCENT,
            font: 'display',
            fit: 300,
          }),
        ],
      },
      cardText(context, {
        id: 'artist',
        text: '{beatmap.artist.text} · mapped by {beatmap.creator.text}',
        x: 80,
        y: 112,
        size: 26,
        weight: 700,
        colour: 'theme.muted',
        fit: 860,
      }),
    ],
    { motion: motions.from(0, -24, { delay: 0, duration: 520 }) },
  );
}

/** The stars on their plate, and the four small bars of the difficulty, at the top right. */
function difficulty(context: PartContext, tokens: CardTokens): StyleNode {
  const { motions } = context;
  // The bars are listed CS, AR, OD, HP here.
  const order = ['cs', 'ar', 'od', 'hp'] as const;
  const bars = order.flatMap((field, at) => {
    const bar = ATTRIBUTE_BARS.find((entry) => entry.field === field)!;
    const x = 1190 + at * 166;
    const fill = motions.progress({ delay: 300 + at * 70, duration: 600 });
    return [
      {
        type: 'group',
        id: `diff-${field}`,
        x,
        y: 54,
        width: 0,
        height: 0,
        layout: { direction: 'row', gap: 8 },
        children: [
          cardText(context, {
            id: `diff-${field}-name`,
            text: bar.name,
            size: 26,
            weight: 700,
            colour: 'theme.muted',
          }),
          cardText(context, {
            id: `diff-${field}-value`,
            text: `{beatmap.${field}.text}`,
            size: 26,
            weight: 700,
            colour: 'theme.text',
          }),
        ],
      } satisfies StyleNode,
      {
        type: 'rect',
        id: `diff-${field}-track`,
        x,
        y: 92,
        width: 146,
        height: 10,
        radius: 5,
        fill: `alpha(${bar.colour}, 0.22)`,
      } satisfies StyleNode,
      {
        type: 'rect',
        id: `diff-${field}-fill`,
        x,
        y: 92,
        width: `146 * clamp(beatmap.${field} / ${bar.full}, 0, 1) * ${fill}`,
        height: 10,
        radius: 5,
        fill: bar.colour,
      } satisfies StyleNode,
    ];
  });
  return placed(
    'difficulty',
    { x: 0, y: 0 },
    [
      cardText(context, {
        id: 'stars-plate',
        text: '★ {beatmap.stars.text}',
        x: 1150 - 16,
        y: 62,
        align: 'right',
        size: 38,
        weight: 900,
        colour: 'beatmap.stars.textColour',
        font: 'numbers',
        flat: true,
        extra: {
          plate: {
            fill: 'beatmap.stars.colour',
            radius: `min(theme.card.radius, ${tokens.radiusCap > 4 ? 8 : 4})`,
            padding: [16, 2],
          },
        },
      }),
      ...bars,
    ],
    { motion: motions.from(0, -24, { delay: 0, duration: 520 }) },
  );
}

/** The player: the picture (or Auto's cursor), the name and a line under it. */
function playerRow(context: PartContext, tokens: CardTokens): StyleNode {
  const { motions, tests } = context;
  const top = tests.use(`(${TOP_PLAYS}) ? 200 : 236`);
  const cursor: StyleNode = {
    type: 'group',
    id: 'cursor',
    visible: 'play.auto',
    width: 84,
    height: 84,
    children: [
      {
        type: 'rect',
        id: 'cursor-plate',
        width: 84,
        height: 84,
        radius: `min(theme.card.radius, ${tokens.radiusCap})`,
        fill: 'theme.surfaceSolid',
      },
      {
        type: 'polygon',
        id: 'cursor-arrow',
        points: [
          [30, 18],
          [30, 62],
          [42, 51],
          [50, 68],
          [57, 65],
          [49, 48],
          [64, 48],
        ],
        fill: ACCENT,
      },
    ],
  };
  return placed(
    'player-row',
    { x: 0, y: top },
    [
      placed(
        'player-picture',
        { x: 80, y: 0, width: 84, height: 84 },
        avatar(context, 'result-avatar', 84),
        {
          visible: 'not play.auto',
        },
      ),
      { ...cursor, x: 80, y: 0 },
      cardText(context, {
        id: 'player-name',
        text: '{player.name}',
        x: 190,
        y: 2,
        size: 44,
        weight: 900,
        colour: 'theme.text',
        font: 'display',
        fit: 560,
      }),
      cardText(context, {
        id: 'player-line',
        visible: 'scene.online and not play.auto',
        text: '{player.globalRank.text} · {player.pp.text}',
        x: 190,
        y: 52,
        size: 26,
        weight: 700,
        colour: 'theme.muted',
      }),
      cardText(context, {
        id: 'player-played',
        visible: 'not scene.online and not play.auto',
        text: 'played {player.playedAt.text}',
        x: 190,
        y: 52,
        size: 26,
        weight: 700,
        colour: 'theme.muted',
      }),
      cardText(context, {
        id: 'player-client',
        visible: 'play.auto',
        text: `{${CLIENT}} · {play.mods.text}`,
        x: 190,
        y: 52,
        size: 26,
        weight: 700,
        colour: 'theme.muted',
      }),
    ],
    { motion: motions.from(-40, 0, { delay: 300, duration: 500 }) },
  );
}

/** The left column of the layout with the best scores: the difficulty, this map's rank. */
function leftWithScores(context: PartContext): StyleNode {
  const { motions, tests } = context;
  const caption = (id: string, text: string, y: number): StyleNode =>
    cardText(context, {
      id,
      text,
      x: 80,
      y,
      size: 20,
      weight: 700,
      colour: 'theme.muted',
      flat: true,
      caption: true,
    });
  const fade = { opacity: motions.progress({ delay: 400, duration: 400 }) };
  return placed(
    'left-scores',
    { x: 0, y: 0 },
    [
      placed(
        'left-difficulty',
        { x: 0, y: 0 },
        [
          caption('difficulty-title', 'Difficulty', 330),
          placed(
            'difficulty-chart',
            { x: 80, y: 372 },
            strainChart(context, {
              id: 'skills',
              width: 320,
              height: 150,
              reveal: { delay: 600, duration: 1000 },
              stacked: true,
              axis: false,
            }),
          ),
          placed('difficulty-legend', { x: 80, y: 536 }, [
            legend(context, { id: 'legend', width: 320 }),
          ]),
        ],
        { visible: tests.use(HAS_STRAIN), motion: fade },
      ),
      placed(
        'rank-block',
        { x: 0, y: 0 },
        [
          caption('rank-title', 'This map', 600),
          cardText(context, {
            id: 'rank',
            text: '{online.leaderboardRank.text}',
            x: 80,
            y: 626,
            size: 96,
            weight: 900,
            colour: 'theme.text',
            font: 'numbers',
          }),
          placed(
            'previous',
            { x: 0, y: 0 },
            [
              caption('previous-title', 'previous #1', 742),
              cardText(context, {
                id: 'previous-line',
                text: '{online.previousFirst.name} · {thousands(online.previousFirst.pp ?? 0)}pp · {online.previousFirst.accuracy.text}',
                x: 80,
                y: 768,
                size: 24,
                weight: 700,
                colour: 'theme.muted',
                fit: 340,
              }),
            ],
            {
              visible: tests.use(
                'online.leaderboardRank == 1 and online.previousFirst.name != null',
              ),
            },
          ),
        ],
        {
          visible: 'online.leaderboardRank != null',
          motion: motions.from(0, 16, { delay: 1500, duration: 400 }),
        },
      ),
    ],
    { visible: tests.use(TOP_PLAYS) },
  );
}

/**
 * The player's best scores, eight rows in view with this play slid in among them at 1,700 ms:
 * the rows below it move down a row, the one pushed out of the eighth place fades, this one
 * slides in lit.
 */
function bestScores(context: PartContext): StyleNode {
  const { motions, tests } = context;
  const first = 'online.topPlays.first';
  const inserted = motions.progress(INSERT, 'in-out-cubic');
  // The rows' entrances are counted from the first row in view, not from the top of the list.
  motions.progress({ delay: 480, duration: 380, step: 55, items: LIST.rows });
  // The row's expressions read the item, so they are written out where they are used.
  const place = `(item.at - ${first})`;
  const slot = `(${place} + (item.live ? 0 : (item.at >= online.topPlayIndex ? ${inserted} : 0)))`;
  const entered = `ease((scene.time - 480 - ${place} * 55) / 380, out-cubic)`;
  const pushedOut = `clamp(1 - (${slot} - ${LIST.rows - 1}) * 2.5, 0, 1)`;
  const row = topPlayRow(context, { id: 'row', width: LIST.width, height: LIST.rowHeight });
  return placed(
    'best-scores',
    { x: LIST.x, y: LIST.y },
    [
      cardText(context, {
        id: 'best-title',
        text: 'Top plays',
        size: 20,
        weight: 700,
        colour: 'theme.muted',
        flat: true,
        caption: true,
        extra: { opacity: motions.progress({ delay: 420, duration: 400 }) },
      }),
      cardText(context, {
        id: 'best-this',
        text: 'this play #{online.topPlayIndex + 1}',
        x: LIST.width,
        align: 'right',
        size: 20,
        weight: 700,
        colour: ACCENT,
        flat: true,
        caption: true,
        extra: { opacity: `clamp((${inserted} - 0.5) * 20, 0, 1)` },
      }),
      {
        type: 'repeat',
        id: 'best-rows',
        each: 'online.topPlays',
        max: 101,
        x: 0,
        y: 0,
        item: {
          type: 'group',
          id: 'best-row',
          visible: `${place} >= 0 and ${place} <= ${LIST.rows} and (not item.live or ${inserted} > 0)`,
          x: 0,
          y: `${LIST.top} + ${slot} * ${LIST.rowHeight}`,
          width: LIST.width,
          height: LIST.rowHeight,
          opacity: `item.live ? ${inserted} : ${entered} * ${pushedOut}`,
          translate: [`item.live ? (1 - ${inserted}) * 70 : (1 - ${entered}) * (-40)`, 0],
          children: [row],
        },
      },
    ],
    { visible: tests.use(TOP_PLAYS) },
  );
}

/** The left column of the other layout: the difficulty (where a failed play stopped) and a row of figures. */
function leftWithGraph(context: PartContext): StyleNode {
  const { motions, tests } = context;
  const fade = { opacity: motions.progress({ delay: 400, duration: 400 }) };
  const figures: Fact[] = [
    {
      id: 'auto',
      visible: 'play.auto',
      pieces: [
        { text: 'Auto', size: 26, weight: 900, colour: 'theme.text', font: 'numbers' },
        { text: 'no player data', size: 19, weight: 700, colour: 'theme.muted' },
      ],
    },
    {
      id: 'date',
      visible: 'not play.auto and player.playedAt.text != null',
      pieces: [
        {
          text: '{player.playedAt.text}',
          size: 26,
          weight: 900,
          colour: 'theme.text',
          font: 'numbers',
        },
      ],
    },
    {
      id: 'client',
      visible: 'not play.auto',
      pieces: [
        { text: `{${CLIENT}}`, size: 26, weight: 900, colour: 'theme.text', font: 'numbers' },
      ],
    },
    {
      id: 'offline',
      visible: 'not scene.online and not play.auto',
      pieces: [{ text: 'offline', size: 26, weight: 900, colour: 'theme.text', font: 'numbers' }],
    },
    {
      id: 'combo',
      visible: 'play.failedAt != null',
      pieces: [
        {
          text: '{play.maxCombo.text}',
          size: 26,
          weight: 900,
          colour: 'theme.text',
          font: 'numbers',
        },
        { text: 'max combo', size: 19, weight: 700, colour: 'theme.muted' },
      ],
    },
  ];
  return placed(
    'left-graph',
    { x: 0, y: 0 },
    [
      placed(
        'graph-difficulty',
        { x: 0, y: 0 },
        [
          cardText(context, {
            id: 'graph-title',
            visible: 'play.failedAt == null',
            text: 'Difficulty',
            x: 80,
            y: 380,
            size: 20,
            weight: 700,
            colour: 'theme.muted',
            flat: true,
            caption: true,
          }),
          cardText(context, {
            id: 'failed-title',
            visible: 'play.failedAt != null',
            text: 'Failed at {play.failedAt.text}',
            x: 80,
            y: 380,
            size: 40,
            weight: 900,
            colour: DANGER,
            font: 'display',
          }),
          cardText(context, {
            id: 'failed-share',
            visible: 'play.failedAt != null',
            text: '{play.failedFraction.text} of the map',
            x: 760,
            y: 396,
            align: 'right',
            size: 24,
            weight: 700,
            colour: 'theme.muted',
          }),
          placed(
            'graph-legend',
            { x: 440, y: 384 },
            [legend(context, { id: 'graph-key', width: 320 })],
            { visible: 'play.failedAt == null' },
          ),
          placed(
            'graph-chart',
            { x: 80, y: 446 },
            strainChart(context, {
              id: 'graph',
              width: 680,
              height: 230,
              reveal: { delay: 600, duration: 1000 },
              stacked: true,
              failed: true,
            }),
          ),
        ],
        { visible: tests.use(HAS_STRAIN), motion: fade },
      ),
      placed('graph-figures', { x: 0, y: 0 }, [
        {
          type: 'rect',
          id: 'graph-line',
          x: 80,
          y: 728,
          width: 680,
          height: 1,
          fill: 'alpha(theme.muted, 0.24)',
          opacity: motions.progress({ delay: 1600, duration: 600 }),
        },
        placed('figures-at', { x: 80, y: 742 }, [
          facts(context, {
            id: 'figures',
            width: 680,
            size: 26,
            enter: { delay: 1600, duration: 600 },
            facts: figures,
          }),
        ]),
      ]),
    ],
    { visible: `not (${tests.use(TOP_PLAYS)})` },
  );
}

/** The grade in its frame, and the mods on the lower edge of it. */
function gradeBlock(context: PartContext): StyleNode[] {
  const { motions } = context;
  const radius = 286;
  return [
    ...gradeFrame(context, {
      id: 'grade',
      cx: 1150,
      cy: 600,
      radius,
      circle: { delay: 220, duration: 560 },
      letter: { delay: 760, duration: 420 },
    }),
    placed(
      'grade-mods',
      { x: 1150 - 300, y: 600 + radius - 38, width: 600, height: 56 },
      [modChips(context, { id: 'result-mods', size: 40, width: 600, align: 'center' })],
      { motion: motions.from(0, 20, { delay: 1080, duration: 320 }) },
    ),
  ];
}

/** The right column: the score, the combo, the pp, the accuracy and the judgements. */
function rightColumn(context: PartContext): StyleNode {
  const { motions } = context;
  const count = (expression: string, delay: number): string =>
    motions.count(expression, { delay, duration: 1200 });
  const enter = (delay: number): Record<string, unknown> =>
    motions.from(40, 0, { delay, duration: 420 });
  const ppLabel = (id: string, value: string, fill: string, visible: string): StyleNode => ({
    ...label(context, {
      id,
      value,
      size: 48,
      weight: 900,
      font: 'numbers',
      fill,
      ink: inkOn(fill),
      height: 1.32,
    }),
    visible,
  });
  return placed('right', { x: 0, y: 0 }, [
    placed(
      'score-block',
      { x: RIGHT_X, y: 312 },
      [
        label(context, {
          id: 'score-tag',
          value: "'Score'",
          size: 22,
          weight: 800,
          fill: 'theme.text',
          ink: 'theme.surfaceSolid',
          caption: true,
        }),
        cardText(context, {
          id: 'score',
          text: count('play.score.text', 420),
          y: 40,
          size: 64,
          weight: 900,
          colour: 'theme.text',
          font: 'numbers',
        }),
      ],
      { motion: enter(420) },
    ),
    placed(
      'combo-row',
      { x: RIGHT_X, y: 444, width: 400, height: 50 },
      [
        {
          type: 'group',
          id: 'combo-line',
          x: 0,
          y: 0,
          width: 0,
          height: 0,
          layout: { direction: 'row', gap: 10 },
          children: [
            cardText(context, {
              id: 'combo',
              text: count('play.maxCombo.text', 520),
              size: 40,
              weight: 900,
              colour: 'theme.text',
              font: 'numbers',
            }),
            cardText(context, {
              id: 'combo-full',
              text: '/ {beatmap.maxCombo.text}',
              size: 40,
              weight: 900,
              colour: 'theme.muted',
              font: 'numbers',
            }),
          ],
        },
      ],
      { motion: enter(520) },
    ),
    placed(
      'pp-row',
      { x: RIGHT_X, y: 512 },
      [
        {
          type: 'group',
          id: 'pp-line',
          x: 0,
          y: 0,
          width: 0,
          height: 0,
          layout: { direction: 'row', gap: 22 },
          children: [
            ppLabel(
              'pp-label',
              count('play.pp.text', 620),
              ACCENT,
              'play.failedAt == null and play.pp != null',
            ),
            ppLabel('failed-label', "'FAILED'", DANGER, 'play.failedAt != null'),
            cardText(context, {
              id: 'pp-fc',
              visible: 'play.failedAt == null and not play.auto and play.pp != null',
              text: "{play.fcPp != null and play.fcPp > play.pp ? 'FC ' + play.fcPp.text : 'FC'}",
              y: 10,
              size: 30,
              weight: 700,
              colour: 'theme.muted',
            }),
            cardText(context, {
              id: 'pp-ss',
              visible: 'play.auto and play.pp != null',
              text: 'SS pp',
              y: 10,
              size: 30,
              weight: 700,
              colour: 'theme.muted',
            }),
            cardText(context, {
              id: 'failed-at',
              visible: 'play.failedAt != null',
              text: 'at {play.failedAt.text}',
              y: 10,
              size: 30,
              weight: 700,
              colour: 'theme.muted',
            }),
          ],
        },
      ],
      { motion: enter(620) },
    ),
    placed(
      'accuracy-row',
      { x: RIGHT_X, y: 610 },
      [
        cardText(context, {
          id: 'accuracy',
          text: count('play.accuracy.text', 720),
          size: 58,
          weight: 900,
          colour: 'theme.text',
          font: 'numbers',
        }),
      ],
      { motion: enter(720) },
    ),
    placed('counts-at', { x: RIGHT_X, y: 708 }, [
      judgementCells(context, {
        id: 'counts',
        width: 400,
        height: 84,
        gap: 8,
        enter: { delay: 880, duration: 320, step: 80 },
      }),
    ]),
    cardText(context, {
      id: 'source',
      visible: 'var(--ppSource) and play.pp != null',
      text: 'pp · {play.calculator.text}',
      x: 1840,
      y: 1004,
      align: 'right',
      size: 18,
      weight: 700,
      colour: 'theme.muted',
      flat: true,
      caption: true,
      extra: { opacity: motions.progress({ delay: 1600, duration: 600 }) },
    }),
  ]);
}

/** The results card in the look of `tokens`. */
export function resultsCard(tokens: CardTokens): StylePackManifest {
  return cardPack({
    tokens,
    type: 'results',
    kind: 'results',
    description:
      'The score, the judgements and the grade, with the best scores or the difficulty over time beside them.',
    params: [
      ACCENT_PARAM,
      {
        key: 'topPlays',
        kind: 'boolean',
        label: 'Top plays',
        default: true,
        help: "The player's best scores with this play among them (osu! API); off: the difficulty instead.",
      },
      {
        key: 'ppSource',
        kind: 'boolean',
        label: 'pp source',
        default: true,
        help: 'The version of the pp calculator, in the corner.',
      },
    ],
    natural: 7000,
    centred: false,
    nodes: (context) => [
      title(context),
      difficulty(context, tokens),
      playerRow(context, tokens),
      leftWithScores(context),
      bestScores(context),
      leftWithGraph(context),
      ...gradeBlock(context),
      rightColumn(context),
    ],
  });
}

/** The Arc results card. */
export const RESULTS_ARC: StylePackManifest = resultsCard(ARC_CARD_TOKENS);
