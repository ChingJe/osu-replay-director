/**
 * The results card: no frame, four blocks straight on the background. At the top the beatmap
 * (its title, its stars and its CS, AR, OD and HP); under it the player; on the left either the
 * player's best scores (the website's, or the ones typed for the card), with this play inserted
 * among them when it takes a place there, or the difficulty over time (when the card has no best
 * scores to list, or the switch is off); in the middle the grade in its frame; on the right the
 * score, the combo, the pp, the accuracy and the counts of the judgements.
 */

import type { StyleNode, StylePackManifest } from '../../types.ts';
import { CLEAR } from '../paper-draw.ts';
import { cardPack } from './card-pack.ts';
import { ACCENT, cornerRadius, present } from './expr.ts';
import { ATTRIBUTE_BARS } from './geometry.ts';
import {
  avatar,
  captionTag,
  cardText,
  chartPlate,
  facts,
  legend,
  linesHeight,
  mapperRow,
  onPlate,
  placed,
  plainStars,
  strainChart,
  strut,
  topPlayRow,
} from './parts/index.ts';
import type { Fact, PartContext } from './parts/index.ts';
import { gradeBlock, rightColumn } from './results-right.ts';
import { ACCENT_PARAM } from '../shared.ts';
import type { CardTokens } from './tokens.ts';

const DANGER = 'theme.judgement.miss';
/**
 * The test of the layout with the best scores, and of there being a difficulty to draw: the
 * best scores are listed whenever the card has some, the website's or typed for it, whether or
 * not this play enters them (`topPlayIndex` is then null and the list is drawn from the first
 * place without it). Auto has no website player, so for it `topPlayIndex` is always null.
 */
const TOP_PLAYS =
  'var(--topPlays) and scene.online and (online.topPlayIndex != null or length(online.topPlays) > 0)';
/**
 * The line under the name for a card with player data: each piece that is known is written, so
 * that a player with no rank (inactive) keeps the pp, and the other way round.
 */
const PLAYER_LINE =
  "(player.globalRank.text ?? '') + (player.globalRank.text != null and player.pp.text != null ? ' · ' : '') + (player.pp.text ?? '')";
/** Whether the line under the name says something: Auto falls back to `Auto · mods` when it does not. */
const HAS_PLAYER_LINE = `scene.online and (${PLAYER_LINE}) != ''`;
/** Auto with no picture chosen: its cursor stands where the player's picture would. */
const AUTO_CURSOR = 'play.auto and player.avatar == null';
const HAS_STRAIN = 'length(beatmap.strainCurve) >= 2';

/** Where the best scores' list stands, how high a row is and how many rows are in view. */
const LIST = { x: 446, y: 330, width: 368, rowHeight: 58, top: 42, rows: 8 } as const;
/** The most scores the website lists among a player's best. */
const TOP_PLAYS_LIMIT = 100;
/** The best scores' insertion: when this play slides in among them, ms of the pack's time. */
const INSERT = { delay: 1700, duration: 450 } as const;

/** The names of the facts the left column's row of figures can hold. */
const CLIENT = "match(client, 'stable', 'osu!stable', 'lazer', 'osu!lazer', client)";

/** Where the stars' plate ends, and the room kept between it and the title. */
const STARS_RIGHT = 1134;
const STARS_SIZE = 38;
const STARS_GLYPH = 0.66;
const STARS_PADDING = 16;
const TITLE_X = 80;
const TITLE_GAP = 24;

/**
 * The room of the title: from the left edge up to the stars' plate, whose width is worked out
 * from the characters of its text at most as wide as the glyphs get, less the gap between the two.
 */
function titleRoom(context: PartContext): string {
  const plate = `(length(beatmap.stars.text ?? '') + 2) * ${STARS_SIZE * STARS_GLYPH} + ${2 * STARS_PADDING}`;
  return context.tests.use(`${STARS_RIGHT} - ${TITLE_X} - ${TITLE_GAP} - (${plate})`);
}

/** Where the header starts, and how high its three rows are, with the gaps between them. */
const HEAD_TOP = 38;
const HEAD_GAP = 6;
const HEAD_ROW_GAP = 4;
const ARTIST_ROW = 26;
const MAPPER_ROW = 29;
/**
 * The title shrinks to this share of its size at the least, and its lines are kept within the
 * height of two at that size, the font's box included (`linesHeight`: the first line of a wrapped
 * text is as high as the font's box), so that two lines stay two with every font.
 */
const TITLE_SIZE = 46;
const TITLE_FLOOR = 0.7;
const TITLE_MAX_HEIGHT = linesHeight(TITLE_SIZE, 2, TITLE_FLOOR);
/** The width of the artist's row, and of the row of the version and the mapper. */
const HEAD_ROW_WIDTH = 860;
const MAPPER_NAME_MOST = 240;

/**
 * The beatmap's three rows: the title, the artist, the version with the mapper. They are boxes
 * that hug what they hold, one under the other from the same top whatever the title does, so a
 * title of two lines pushes the rows under it down (the last row ends by y 186 at the lowest,
 * above the player).
 */
function title(context: PartContext): StyleNode {
  const { motions } = context;
  return placed(
    'head',
    { x: TITLE_X, y: HEAD_TOP },
    [
      placed(
        'head-title',
        { x: 0, y: 0 },
        [
          cardText(context, {
            id: 'title',
            // Without a title its row has nothing in it (and takes up nothing).
            visible: present('beatmap.title.text'),
            text: '{beatmap.title.text}',
            width: titleRoom(context),
            size: TITLE_SIZE,
            weight: 900,
            colour: 'theme.text',
            font: 'display',
            wrapped: { floor: TITLE_FLOOR, maxHeight: TITLE_MAX_HEIGHT },
          }),
        ],
        { extra: { hug: true } },
      ),
      placed(
        'head-rows',
        { x: 0, y: 0 },
        [
          placed('head-artist', { x: 0, y: 0, height: ARTIST_ROW }, [
            strut('head-artist-strut', 1, ARTIST_ROW),
            cardText(context, {
              id: 'artist',
              visible: present('beatmap.artist.text'),
              text: '{beatmap.artist.text}',
              size: 26,
              weight: 700,
              colour: 'theme.muted',
              cut: HEAD_ROW_WIDTH,
            }),
          ]),
          placed('head-mapper', { x: 0, y: 0, height: MAPPER_ROW }, [
            strut('head-mapper-strut', 1, MAPPER_ROW),
            mapperRow(context, {
              size: 26,
              width: HEAD_ROW_WIDTH,
              nameMost: MAPPER_NAME_MOST,
            }),
          ]),
        ],
        { extra: { hug: true, layout: { direction: 'column', gap: HEAD_ROW_GAP } } },
      ),
    ],
    {
      motion: motions.from(0, -24, { delay: 0, duration: 520 }),
      extra: { layout: { direction: 'column', gap: HEAD_GAP } },
    },
  );
}

/** The star rating on a plate in its colour; a look on paper draws the second ink's copy of the plate first. */
function starsPlate(context: PartContext, tokens: CardTokens): StyleNode[] {
  const { paper } = tokens;
  const plate = cardText(context, {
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
        radius: cornerRadius(tokens, 8),
        padding: [16, 2],
      },
    },
  });
  if (paper === undefined) return [plate];
  return [
    {
      ...plate,
      id: 'stars-ink',
      colour: CLEAR,
      plate: { ...(plate.plate as StyleNode), fill: paper.secondInk },
      translate: [paper.results.stars.off, paper.results.stars.off],
    },
    plate,
  ];
}

/** The stars on their plate, and the four small bars of the difficulty, at the top right. */
function difficulty(context: PartContext, tokens: CardTokens): StyleNode {
  const { motions } = context;
  const { paper } = tokens;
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
      // On paper the meter's track is a plate of paper with the second ink beside it.
      ...(paper === undefined
        ? []
        : [
            {
              type: 'rect',
              id: `diff-${field}-ink`,
              x,
              y: 92,
              width: 146,
              height: 10,
              radius: 5,
              fill: paper.secondInk,
              translate: [paper.results.meters.off, paper.results.meters.off],
            } satisfies StyleNode,
          ]),
      {
        type: 'rect',
        id: `diff-${field}-track`,
        x,
        y: 92,
        width: 146,
        height: 10,
        radius: paper === undefined ? 5 : 0,
        fill: paper === undefined ? `alpha(${bar.colour}, 0.22)` : 'theme.surfaceSolid',
      } satisfies StyleNode,
      {
        type: 'rect',
        id: `diff-${field}-fill`,
        x,
        y: 92,
        width: `146 * clamp(beatmap.${field} / ${bar.full}, 0, 1) * ${fill}`,
        height: 10,
        radius: paper === undefined ? 5 : 0,
        fill: bar.colour,
      } satisfies StyleNode,
    ];
  });
  return placed(
    'difficulty',
    { x: 0, y: 0 },
    [
      ...(tokens.label.kind === 'outline'
        ? [
            plainStars(context, {
              id: 'rating',
              right: 1134,
              y: 62,
              size: 38,
              counting: '★ {beatmap.stars.text}',
            }),
          ]
        : starsPlate(context, tokens)),
      ...bars,
    ],
    { motion: motions.from(0, -24, { delay: 0, duration: 520 }) },
  );
}

/**
 * The player: the picture (Auto's cursor when Auto has none chosen), the name and a line under
 * it: the player's rank and pp when the card has player data, else the date played, or for Auto
 * `Auto` and the mods.
 */
function playerRow(context: PartContext, tokens: CardTokens): StyleNode {
  const { motions, tests } = context;
  const top = tests.use(`(${TOP_PLAYS}) ? 200 : 236`);
  const cursor: StyleNode = {
    type: 'group',
    id: 'cursor',
    visible: AUTO_CURSOR,
    width: 84,
    height: 84,
    children: [
      {
        type: 'rect',
        id: 'cursor-plate',
        width: 84,
        height: 84,
        radius: cornerRadius(tokens),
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
        avatar(
          context,
          'result-avatar',
          84,
          tokens.paper === undefined
            ? undefined
            : { ...tokens.paper.results.avatar, ink: tokens.paper.secondInk },
        ),
        {
          visible: `not (${AUTO_CURSOR})`,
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
        evenFit: 560,
      }),
      cardText(context, {
        id: 'player-line',
        visible: `scene.online and (not play.auto or ${HAS_PLAYER_LINE})`,
        text: `{${PLAYER_LINE}}`,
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
        visible: `play.auto and not (${HAS_PLAYER_LINE})`,
        // Auto is not a play of a client: it is named for what it is.
        text: 'Auto · {play.mods.text}',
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
function leftWithScores(context: PartContext): StyleNode {
  const { motions, tests } = context;
  const plated = onPlate(context);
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
          chartTitle(plated, {
            id: 'difficulty-title',
            text: 'Difficulty',
            y: plate?.titleY ?? 330,
          }),
          placed(
            'difficulty-chart',
            { x: 80, y: plate?.chartY ?? 372 },
            strainChart(plated, {
              id: 'skills',
              width: 320,
              height: 150,
              reveal: { delay: 600, duration: 1000 },
              stacked: true,
              axis: false,
            }),
          ),
          placed('difficulty-legend', { x: 80, y: plate?.keyY ?? 536 }, [
            legend(plated, { id: 'legend', width: 320 }),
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
function bestScores(video: PartContext): StyleNode {
  const context = onPlate(video);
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
function leftWithGraph(video: PartContext): StyleNode {
  const { motions, tests } = video;
  const context = video;
  const plated = onPlate(video);
  const plate = video.tokens.paper?.results.chart.graph;
  const fade = { opacity: motions.progress({ delay: 400, duration: 400 }) };
  const figures: Fact[] = [
    {
      id: 'auto',
      visible: 'play.auto',
      pieces: [
        { text: 'Auto', size: 26, weight: 900, colour: 'theme.text', font: 'numbers' },
        {
          text: 'no player data',
          size: 19,
          weight: 700,
          colour: 'theme.muted',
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
      // Only when the website gave neither the player nor the beatmap.
      visible: 'not scene.online and beatmap.status.text == null and not play.auto',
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
          ...(plate === undefined ? [] : chartPlate(context, plate, 'graph-key')),
          chartTitle(plated, {
            id: 'graph-title',
            visible: 'play.failedAt == null',
            text: 'Difficulty',
            y: plate?.titleY ?? 380,
          }),
          cardText(plated, {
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
          cardText(plated, {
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
            [legend(plated, { id: 'graph-key', width: 320 })],
            { visible: 'play.failedAt == null' },
          ),
          placed(
            'graph-chart',
            { x: 80, y: plate?.chartY ?? 446 },
            strainChart(plated, {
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
        help: "The player's best scores, whenever the osu! API knows them (this play among them if it enters). Without them, or off: the difficulty.",
      },
      {
        key: 'ppSource',
        kind: 'boolean',
        label: 'pp source',
        default: true,
        help: 'The version of the pp calculator, in the corner.',
      },
      {
        key: 'credit',
        kind: 'boolean',
        label: 'Credit',
        default: true,
        help: 'A small "made with osu-replay-director" line in the corner.',
      },
    ],
    natural: 7000,
    centred: false,
    nodes: (base) => {
      // A look on paper writes the texts that stand on the picture in its inks for text on video.
      const context = { ...base, onVideo: true };
      return [
        title(context),
        difficulty(context, tokens),
        playerRow(context, tokens),
        leftWithScores(context),
        bestScores(context),
        leftWithGraph(context),
        ...gradeBlock(context),
        rightColumn(context),
      ];
    },
  });
}
