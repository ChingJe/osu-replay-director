/**
 * The left column of the results card: either the player's best scores (the website's, or the
 * ones typed for the card), with this play inserted among them when it takes a place there, under
 * the difficulty and this map's rank, or the difficulty over time (where a failed play stopped)
 * and a row of figures.
 */

import type { StyleNode } from '../../types.ts';
import { ACCENT } from './expr.ts';
import {
  captionTag,
  cardText,
  chartPlate,
  facts,
  legend,
  PLAIN,
  placed,
  strainChart,
  topPlayRow,
} from './parts/index.ts';
import type { Fact, PartContext } from './parts/index.ts';

/**
 * The test of the layout with the best scores, and of there being a difficulty to draw: the
 * best scores are listed whenever the card has some, the website's or typed for it, whether or
 * not this play enters them (`topPlayIndex` is then null and the list is drawn from the first
 * place without it). Auto has no website player, so for it `topPlayIndex` is always null.
 */
export const TOP_PLAYS =
  'var(--topPlays) and scene.online and (online.topPlayIndex != null or length(online.topPlays) > 0)';
const HAS_STRAIN = 'length(beatmap.strainCurve) >= 2';
const DANGER = 'theme.judgement.miss';
/** Where the best scores' list stands, how high a row is and how many rows are in view. */
const LIST = { x: 446, y: 330, width: 368, rowHeight: 58, top: 42, rows: 8 } as const;
/** The most scores the website lists among a player's best. */
const TOP_PLAYS_LIMIT = 100;
/** The best scores' insertion: when this play slides in among them, ms of the pack's time. */
const INSERT = { delay: 1700, duration: 450 } as const;
/** The names of the facts the left column's row of figures can hold. */
const CLIENT = "match(client, 'stable', 'osu!stable', 'lazer', 'osu!lazer', client)";

/**
 * The title of the difficulty chart: a muted caption, or on the plate of paper the chart stands on
 * a smaller one in the text colour.
 */
function chartTitle(
  context: PartContext,
  spec: {
    readonly id: string;
    readonly text: string;
    readonly y: number;
    readonly visible?: string;
  },
): StyleNode {
  const printed = context.tokens.paper?.results.chart.title;
  return cardText(context, {
    id: spec.id,
    ...(spec.visible === undefined ? {} : { visible: spec.visible }),
    text: spec.text,
    x: 80,
    y: spec.y,
    size: printed?.size ?? 20,
    weight: printed?.weight ?? 700,
    colour: printed === undefined ? 'theme.muted' : 'theme.text',
    flat: true,
    caption: true,
    ...(printed === undefined ? {} : { fitsSpacing: true }),
  });
}

/** The left column of the layout with the best scores: the difficulty, this map's rank. */
export function leftWithScores(context: PartContext): StyleNode {
  const { motions, tests } = context;
  const { paper } = context.tokens;
  const plate = paper?.results.chart.scores;
  const caption = (id: string, text: string, y: number, fit?: number): StyleNode[] =>
    captionTag(context, {
      id,
      text,
      x: 80,
      y,
      size: 20,
      weight: 700,
      colour: 'theme.muted',
      flat: true,
      caption: true,
      ...(fit === undefined ? {} : { fit }),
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
          ...(plate === undefined ? [] : chartPlate(context, plate, 'legend')),
          chartTitle(context, {
            id: 'difficulty-title',
            text: 'Difficulty',
            y: plate?.titleY ?? 330,
          }),
          placed(
            'difficulty-chart',
            { x: 80, y: plate?.chartY ?? 372 },
            strainChart(context, {
              id: 'skills',
              width: 320,
              height: 150,
              reveal: { delay: 600, duration: 1000 },
              stacked: true,
              axis: false,
            }),
          ),
          placed('difficulty-legend', { x: 80, y: plate?.keyY ?? 536 }, [
            legend(context, { id: 'legend', width: 320 }),
          ]),
        ],
        { visible: tests.use(HAS_STRAIN), motion: fade },
      ),
      placed(
        'rank-block',
        { x: 0, y: 0 },
        [
          // A place among the scores of some mods only says so: it is not a place on the map.
          ...caption(
            'rank-title',
            "{'This map' + (online.leaderboardFilter != null ? ' · ' + online.leaderboardFilter : '')}",
            600,
            320,
          ),
          cardText(context, {
            id: 'rank',
            text: '{online.leaderboardRank.text}',
            x: 80,
            y: 626,
            size: 96,
            weight: 900,
            colour: 'theme.text',
            onPicture: PLAIN.ink,
            font: 'numbers',
          }),
        ],
        {
          // Auto has no place on the map, so none is written, whatever is typed for it.
          visible: 'online.leaderboardRank != null and not play.auto',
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
export function bestScores(context: PartContext): StyleNode {
  const { motions, tests } = context;
  const { paper } = context.tokens;
  const first = 'online.topPlays.first';
  // Auto has no place among the scores, so for it this play never slides in: the progress is 0.
  const inserted = `(play.auto ? 0 : ${motions.progress(INSERT, 'in-out-cubic')})`;
  // The row's expressions read the item, so they are written out where they are used. The
  // entrances are counted from the first row in view, not from the top of the list; the last
  // one ends long before the card settles.
  const place = `(item.at - ${first})`;
  const slot = `(${place} + (item.live ? 0 : (item.at >= online.topPlayIndex ? ${inserted} : 0)))`;
  const entered = `ease((scene.time - 480 - ${place} * 55) / 380, out-cubic)`;
  // The player's best scores stop at the hundredth: the one this play pushes to 101 goes out.
  const pushedOut = `clamp(1 - (${slot} - ${LIST.rows - 1}) * 2.5, 0, 1) * (item.rank > ${TOP_PLAYS_LIMIT} and not item.live ? 1 - ${inserted} : 1)`;
  const rowsOf = (
    id: string,
    rowId: string,
    each: string,
    max: number,
    visible: string,
  ): StyleNode => ({
    type: 'repeat',
    id,
    each,
    max,
    x: 0,
    y: 0,
    item: {
      type: 'group',
      id: `${id}-row`,
      visible,
      x: 0,
      y: `${LIST.top} + ${slot} * ${LIST.rowHeight}`,
      width: LIST.width,
      height: LIST.rowHeight,
      opacity: `item.live ? ${inserted} : ${entered} * ${pushedOut}`,
      translate: [`item.live ? (1 - ${inserted}) * 70 : (1 - ${entered}) * (-40)`, 0],
      children: [
        topPlayRow(context, {
          id: rowId,
          width: LIST.width,
          height: LIST.rowHeight,
          live: rowId === 'lit',
        }),
      ],
    },
  });
  return placed(
    'best-scores',
    { x: LIST.x, y: LIST.y },
    [
      ...captionTag(context, {
        id: 'best-title',
        text: 'Top plays',
        size: 20,
        weight: 700,
        colour: 'theme.muted',
        flat: true,
        caption: true,
        fitsSpacing: true,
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
        fitsSpacing: true,
        visible: 'not play.auto',
        extra: { opacity: `clamp((${inserted} - 0.5) * 20, 0, 1)` },
      }),
      // On paper the list stands on a plate of paper with the second ink beside it.
      ...(paper === undefined
        ? []
        : [
            {
              type: 'rect',
              id: 'best-ink',
              x: paper.results.list.x + paper.results.list.off,
              y: paper.results.list.y + paper.results.list.off,
              width: paper.results.list.width,
              height: paper.results.list.height,
              fill: paper.secondInk,
            } satisfies StyleNode,
            {
              type: 'rect',
              id: 'best-paper',
              x: paper.results.list.x,
              y: paper.results.list.y,
              width: paper.results.list.width,
              height: paper.results.list.height,
              fill: 'theme.surfaceSolid',
            } satisfies StyleNode,
          ]),
      // The scores in view (the window is nine places: the eighth and the one pushed out of
      // it), and this play, which is the last of the list.
      rowsOf(
        'best-rows',
        'row',
        'slice(online.topPlays, online.topPlays.first, online.topPlays.first + 9)',
        9,
        `not item.live and ${place} >= 0 and ${place} < ${LIST.rows}`,
      ),
      rowsOf(
        'best-live',
        'lit',
        'slice(online.topPlays, -1)',
        1,
        `not play.auto and item.live and ${inserted} > 0`,
      ),
    ],
    { visible: tests.use(TOP_PLAYS) },
  );
}

/** The left column of the other layout: the difficulty (where a failed play stopped) and a row of figures. */
export function leftWithGraph(context: PartContext): StyleNode {
  const { motions, tests } = context;
  const plate = context.tokens.paper?.results.chart.graph;
  const fade = { opacity: motions.progress({ delay: 400, duration: 400 }) };
  const figures: Fact[] = [
    {
      id: 'auto',
      visible: 'play.auto',
      pieces: [
        {
          text: 'Auto',
          size: 26,
          weight: 900,
          colour: 'theme.text',
          font: 'numbers',
          onPicture: PLAIN.ink,
        },
        {
          text: 'no player data',
          size: 19,
          weight: 700,
          colour: 'theme.muted',
          onPicture: PLAIN.muted,
          visible: 'not scene.online',
        },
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
          onPicture: PLAIN.ink,
        },
      ],
    },
    {
      id: 'client',
      visible: 'not play.auto',
      pieces: [
        {
          text: `{${CLIENT}}`,
          size: 26,
          weight: 900,
          colour: 'theme.text',
          font: 'numbers',
          onPicture: PLAIN.ink,
        },
      ],
    },
    {
      id: 'offline',
      // Only when the website gave neither the player nor the beatmap.
      visible: 'not scene.online and beatmap.status.text == null and not play.auto',
      pieces: [
        {
          text: 'offline',
          size: 26,
          weight: 900,
          colour: 'theme.text',
          font: 'numbers',
          onPicture: PLAIN.ink,
        },
      ],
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
          onPicture: PLAIN.ink,
        },
        { text: 'max combo', size: 19, weight: 700, colour: 'theme.muted', onPicture: PLAIN.muted },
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
          ...(plate === undefined ? [] : chartPlate(context, plate, 'graph-key')),
          chartTitle(context, {
            id: 'graph-title',
            visible: 'play.failedAt == null',
            text: 'Difficulty',
            y: plate?.titleY ?? 380,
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
            { x: 440, y: plate?.keyY ?? 384 },
            [legend(context, { id: 'graph-key', width: 320 })],
            { visible: 'play.failedAt == null' },
          ),
          placed(
            'graph-chart',
            { x: 80, y: plate?.chartY ?? 446 },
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
            fitsWidth: true,
            enter: { delay: 1600, duration: 600 },
            facts: figures,
          }),
        ]),
      ]),
    ],
    { visible: `not (${tests.use(TOP_PLAYS)})` },
  );
}
