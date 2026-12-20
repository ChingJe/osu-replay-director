/**
 * The results card: no frame, four blocks straight on the background. At the top the beatmap
 * (its title, its stars and its CS, AR, OD and HP); under it the player; on the left either the
 * player's best scores (the website's, or the ones typed for the card), with this play inserted
 * among them when it takes a place there, or the difficulty over time (when the card has no best
 * scores to list, or the switch is off); in the middle the grade in its frame; on the right the
 * score, the combo, the pp, the accuracy and the counts of the judgements.
 */

import type { StyleNode, StylePackManifest } from '../../types.ts';
import { brackets } from '../bracket-draw.ts';
import { inkRect, textInk } from '../paper-draw.ts';
import type { BracketFrame, TickBars } from './card-bracket-tokens.ts';
import { cardPack } from './card-pack.ts';
import { ACCENT, cornerRadius, present } from './expr.ts';
import { ATTRIBUTE_BARS } from './geometry.ts';
import {
  avatar,
  cardText,
  cutStars,
  linesHeight,
  mapperRow,
  PLAIN,
  placed,
  plainStars,
  strut,
} from './parts/index.ts';
import type { PartContext } from './parts/index.ts';
import { TOP_PLAYS, bestScores, leftWithGraph, leftWithScores } from './results-left.ts';
import { gradeBlock, rightColumn } from './results-right.ts';
import { ACCENT_PARAM } from '../shared.ts';
import type { CardTokens } from './token-types.ts';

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
            onPicture: PLAIN.ink,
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
              onPicture: PLAIN.muted,
              cut: HEAD_ROW_WIDTH,
            }),
          ]),
          placed('head-mapper', { x: 0, y: 0, height: MAPPER_ROW }, [
            strut('head-mapper-strut', 1, MAPPER_ROW),
            mapperRow(context, {
              size: 26,
              width: HEAD_ROW_WIDTH,
              nameMost: MAPPER_NAME_MOST,
              onPicture: PLAIN,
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
  if (tokens.starChip.kind === 'cut') {
    return [
      cutStars(context, {
        id: 'stars-plate',
        right: 1150 - 16,
        y: 54,
        size: 38,
        counting: '{beatmap.stars.text}',
        cut: tokens.starChip.cut,
      }),
    ];
  }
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
  if (paper.kind === 'none') return [plate];
  return [
    textInk(plate, paper.secondInk, paper.results.stars.off, 'translate', 'stars-ink'),
    plate,
  ];
}

/** The meter of one attribute as ticks, the first ones lit as far as the attribute reaches. */
function tickBars(
  ticks: TickBars,
  spec: {
    readonly field: string;
    readonly bar: { readonly colour: string; readonly full: number };
    readonly x: number;
    readonly fill: string;
  },
): StyleNode {
  const { field, bar, x, fill } = spec;
  const lit = `round(clamp(beatmap.${field} / ${bar.full}, 0, 1) * ${ticks.count} * ${fill})`;
  return {
    type: 'repeat',
    id: `diff-${field}-ticks`,
    count: ticks.count,
    max: ticks.count,
    x,
    y: 92 + ticks.drop,
    width: ticks.width,
    height: ticks.tick.height,
    item: {
      type: 'rect',
      id: `diff-${field}-tick`,
      x: `index * ${ticks.tick.pitch}`,
      width: ticks.tick.width,
      height: ticks.tick.height,
      fill: `index < ${lit} ? ${bar.colour} : alpha(${bar.colour}, ${ticks.unlit})`,
    },
  };
}

/** Corner brackets round a picture `side` px square. */
function pictureFrame(frame: BracketFrame, side: number): StyleNode {
  return brackets('cursor-frame', {
    x: -frame.reach,
    y: -frame.reach,
    width: side + 2 * frame.reach,
    height: side + 2 * frame.reach,
    arm: frame.arm,
    stroke: frame.stroke,
  });
}

/** The stars on their plate, and the four small bars of the difficulty, at the top right. */
function difficulty(context: PartContext, tokens: CardTokens): StyleNode {
  const { motions } = context;
  const { meters } = tokens.results;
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
            onPicture: PLAIN.muted,
          }),
          cardText(context, {
            id: `diff-${field}-value`,
            text: `{beatmap.${field}.text}`,
            size: 26,
            weight: 700,
            colour: 'theme.text',
            onPicture: PLAIN.ink,
          }),
        ],
      } satisfies StyleNode,
      // On paper the meter's track is a plate of paper with the second ink beside it.
      ...(meters.kind === 'paper'
        ? [
            inkRect(
              `diff-${field}-ink`,
              { x, y: 92, width: 146, height: 10 },
              meters.secondInk,
              meters.off,
              { radius: meters.radius },
              'translate',
            ),
          ]
        : []),
      ...(meters.kind === 'ticks'
        ? [tickBars(meters, { field, bar, x, fill })]
        : [
            {
              type: 'rect',
              id: `diff-${field}-track`,
              x,
              y: 92,
              width: 146,
              height: 10,
              radius: meters.radius,
              fill:
                meters.kind === 'paper' ? meters.track : `alpha(${bar.colour}, ${meters.alpha})`,
            } satisfies StyleNode,
            {
              type: 'rect',
              id: `diff-${field}-fill`,
              x,
              y: 92,
              width: `146 * clamp(beatmap.${field} / ${bar.full}, 0, 1) * ${fill}`,
              height: 10,
              radius: meters.radius,
              fill: bar.colour,
            } satisfies StyleNode,
          ]),
    ];
  });
  return placed(
    'difficulty',
    { x: 0, y: 0 },
    [
      ...(tokens.label.kind === 'outline' || tokens.label.kind === 'bracket'
        ? [
            plainStars(context, {
              id: 'rating',
              right: 1134,
              y: 62,
              size: 38,
              counting: '★ {beatmap.stars.text}',
              ...(tokens.bracket.kind === 'none' ? {} : { chip: tokens.bracket.chips.results }),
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
      ...(tokens.bracket.kind === 'none' ? [] : [pictureFrame(tokens.bracket.picture, 84)]),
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
          tokens.paper.kind === 'none'
            ? tokens.paper
            : { kind: 'paper', ...tokens.paper.results.avatar, ink: tokens.paper.secondInk },
          tokens.bracket.kind === 'none' ? undefined : tokens.bracket.picture,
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
        onPicture: PLAIN.ink,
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
        onPicture: PLAIN.muted,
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
        onPicture: PLAIN.muted,
      }),
      cardText(context, {
        id: 'player-client',
        visible: `play.auto and not (${HAS_PLAYER_LINE})`,
        // Auto is not a play of a client: it is named for what it is.
        text: "{play.mods.text != null ? 'Auto · ' + play.mods.text : 'Auto'}",
        x: 190,
        y: 52,
        size: 26,
        weight: 700,
        colour: 'theme.muted',
        onPicture: PLAIN.muted,
      }),
    ],
    { motion: motions.from(-40, 0, { delay: 300, duration: 500 }) },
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
        key: 'showMods',
        kind: 'boolean',
        label: 'Show mods',
        default: true,
        help: 'The mods of the play under the grade. NM when it has none.',
      },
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
