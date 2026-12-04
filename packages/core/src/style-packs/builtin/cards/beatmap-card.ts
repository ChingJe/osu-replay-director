/**
 * The beatmap card: the beatmap on a banner over a panel of its difficulty (CS, AR, OD and HP as
 * bars, the strain over time as a chart) and a row of facts. With the osu! API it also says how
 * the beatmap is ranked and what the website knows of it; everything else is the same without.
 */

import type { StyleNode, StylePackManifest } from '../../types.ts';
import { cardPack } from './card-pack.ts';
import { ACCENT, anyOf, cornerRadius, num, present } from './expr.ts';
import { ATTRIBUTE_BARS, BANNER_RIGHT, CARD_WIDTH as WIDTH, CARD_X as X0 } from './geometry.ts';
import {
  attributeBar,
  banner,
  baselineAt,
  cardText,
  facts,
  panel,
  placed,
  plainStars,
  strainChart,
  strut,
} from './parts/index.ts';
import type { Fact, PanelRow, PartContext } from './parts/index.ts';
import { ACCENT_PARAM } from '../shared.ts';
import type { CardTokens } from './tokens.ts';

const RIGHT = BANNER_RIGHT;

/** The left edge of the titles, and the gap kept between them and the star rating. */
const TITLES_X = 612;
/** The top of the banner, when it is 206 px high (the card is centred on what it holds). */
const BANNER_Y = 214;
/** How far above the banner the line of a look without a plate is drawn. */
const RULE_REACH = 14;
const TITLES_GAP = 24;
/** The width of a glyph of the stars' text as a share of its size, at most, and its plate's padding. */
const STARS_GLYPH = 0.66;
const STARS_SIZE = 72;
const STARS_PADDING = 22;
/** The banner is at least this high (a title of one line); it grows with a title of more. */
const BANNER_HEIGHT = 206;
/** The space above the titles and under them, inside the banner. */
const BANNER_PADDING = 22;
/**
 * Where the rows of the header stand, from the first line of the title on, for a title of one
 * line: the artist 78 px below it and the version row 42 px below that. The title's box is held
 * open down to the first of them (and a little above, where the banner's padding ends), so a
 * longer title pushes the rows under it down by what it adds.
 */
const TITLE_LEAD = 4;
const TITLE_ROW = 78;
const ARTIST_ROW = 42;
const MAPPER_ROW = 36;
/** The title shrinks to this share of its size at the least, and then breaks into this many lines. */
const TITLE_FLOOR = 0.6;
const TITLE_LINES = 3;
/**
 * The width of the row of the version, "mapped by" and the mapper's name. The name is estimated
 * from its characters (at most as wide as 15 of them), "mapped by" is a constant (the widest it
 * gets, a text's shadow included), and the version has what is left.
 */
const MAPPER_WIDTH = 645;
const MAPPER_SIZE = 28;
const NAME_GLYPH = 0.62;
const NAME_MOST = 260;
const MAPPED_BY_WIDTH = 160;
const MAPPER_GAP = 10;

/**
 * How wide the title and the artist may be: up to the star rating's plate, whose width is worked
 * out from the characters of its text (`★ ` and the number) at most as wide as the glyphs get.
 */
function titleRoom(context: PartContext): string {
  const plate = `(length(beatmap.stars.text ?? '') + 2) * ${STARS_SIZE * STARS_GLYPH} + ${2 * STARS_PADDING}`;
  return context.tests.use(`${RIGHT} - ${TITLES_X} - ${TITLES_GAP} - (${plate})`);
}

const HAS_CHART = 'var(--chart) and length(beatmap.strainCurve) >= 2';

const BAR_WIDTH = 590;
const BAR_GAP = 40;
const BAR_ROW = 62;

function barsRow(context: PartContext): PanelRow {
  const { motions } = context;
  const bars = ATTRIBUTE_BARS.map((bar, at) => {
    const column = at % 2;
    const row = Math.floor(at / 2);
    return placed(
      `bar-${bar.field}`,
      { x: 30 + column * (BAR_WIDTH + BAR_GAP), y: row * BAR_ROW },
      attributeBar(context, {
        id: `bar-${bar.field}`,
        width: BAR_WIDTH,
        name: bar.name,
        value: `beatmap.${bar.field}`,
        text: `beatmap.${bar.field}.text`,
        ...(bar.detail === undefined ? {} : { detail: `beatmap.${bar.detail}.text` }),
        base: `beatmap.base.${bar.field}`,
        full: bar.full,
        colour: bar.colour,
        fill: { delay: 620 + at * 90, duration: 600 },
      }),
      { motion: motions.from(-20, 0, { delay: 560 + at * 90, duration: 300 }) },
    );
  });
  return {
    height: 142,
    visible: null,
    node: placed('bars-row', { x: 0, y: 0, width: WIDTH, height: 142 }, bars),
  };
}

function chartRow(context: PartContext): PanelRow {
  const { motions } = context;
  return {
    height: 214,
    visible: HAS_CHART,
    node: placed(
      'chart-row',
      { x: 0, y: 0, width: WIDTH, height: 214 },
      [
        cardText(context, {
          id: 'chart-title',
          text: 'Difficulty over time',
          x: 30,
          y: 0,
          size: 22,
          weight: 700,
          colour: 'theme.muted',
          ...(context.tokens.captions ? { caption: true } : { italic: true }),
          flat: true,
        }),
        placed(
          'chart',
          { x: 30, y: 38 },
          strainChart(context, {
            id: 'strain',
            width: 1260,
            height: 132,
            reveal: { delay: 1050, duration: 1100 },
          }),
        ),
      ],
      { motion: { opacity: motions.progress({ delay: 520, duration: 520 }) } },
    ),
  };
}

/** A fact that has a figure, the figure before the play's mods when they changed it, and a label. */
function fact(
  id: string,
  visible: string,
  value: string,
  options: {
    base?: string;
    label?: string;
    /** Labels that stand in turn, each shown when its condition holds (a label has no condition: always). */
    labels?: readonly { readonly text: string; readonly visible: string }[];
    prefix?: string;
  } = {},
): Fact {
  const pieces: Fact['pieces'][number][] = [
    {
      text: `${options.prefix ?? ''}{${value}}`,
      size: 26,
      weight: 900,
      colour: 'theme.text',
      font: 'numbers',
    },
  ];
  if (options.base !== undefined) {
    pieces.push({
      text: `({${options.base}})`,
      size: 17,
      weight: 900,
      colour: 'theme.text',
      font: 'numbers',
      opacity: 0.6,
      visible: `${options.base} != ${value}`,
    });
  }
  if (options.label !== undefined) {
    pieces.push({ text: options.label, size: 19, weight: 700, colour: 'theme.muted' });
  }
  for (const label of options.labels ?? []) {
    pieces.push({
      text: label.text,
      size: 19,
      weight: 700,
      colour: 'theme.muted',
      visible: label.visible,
    });
  }
  return { id, visible, pieces };
}

/** The statuses whose date is not the day the map was ranked, with the word that goes with it. */
const STATUS_DATES: readonly (readonly [status: string, label: string])[] = [
  ['Loved', 'loved'],
  ['Qualified', 'qualified'],
  ['Approved', 'approved'],
];

const FACTS: readonly Fact[] = [
  fact('bpm', 'beatmap.bpm.text != null', 'beatmap.bpm.text', {
    base: 'beatmap.base.bpm.text',
    label: 'bpm',
  }),
  fact('length', 'beatmap.length.text != null', 'beatmap.length.text', {
    base: 'beatmap.base.length.text',
  }),
  fact('combo', 'beatmap.maxCombo.text != null', 'beatmap.maxCombo.text', { label: 'combo' }),
  fact('favourites', 'beatmap.favourites.text != null', 'beatmap.favourites.text', {
    prefix: '♥ ',
  }),
  fact('plays', 'beatmap.playCount.text != null', 'beatmap.playCount.text', { label: 'plays' }),
  // The website's date is the day the map reached its status: ranked, approved, qualified or
  // loved. The label says which, so that a loved map is not said to be ranked.
  fact('ranked', 'beatmap.rankedDate.text != null', 'beatmap.rankedDate.text', {
    labels: [
      {
        text: 'ranked',
        visible: STATUS_DATES.map(([status]) => `beatmap.status.text != '${status}'`).join(' and '),
      },
      ...STATUS_DATES.map(([status, text]) => ({
        text,
        visible: `beatmap.status.text == '${status}'`,
      })),
    ],
  }),
];

function factsRow(context: PartContext): PanelRow {
  const { motions } = context;
  return {
    height: 48,
    visible: `var(--facts) and ${anyOf(FACTS.map((entry) => entry.visible))}`,
    node: placed('facts-row', { x: 0, y: 0, width: WIDTH, height: 48 }, [
      {
        type: 'rect',
        id: 'facts-line',
        x: 30,
        y: 0,
        width: WIDTH - 60,
        height: 1,
        fill: 'alpha(theme.muted, 0.24)',
        opacity: motions.progress({ delay: 1300, duration: 600 }),
      },
      placed('facts-at', { x: 30, y: 14 }, [
        facts(context, {
          id: 'facts',
          width: WIDTH - 60,
          size: 26,
          enter: { delay: 1300, duration: 300, step: 90 },
          facts: FACTS,
        }),
      ]),
    ]),
  };
}

/** Two chevrons and the ranked status with its date, at the right edge. */
function rankedStatus(context: PartContext): StyleNode {
  const { motions } = context;
  const chevron = (id: string, y: number): StyleNode => ({
    type: 'polygon',
    id,
    points: [
      [4, y + 11],
      [17, y],
      [30, y + 11],
    ],
    close: 'none',
    stroke: { width: 5, colour: ACCENT, join: 'round', cap: 'round' },
  });
  return placed(
    'ranked',
    { x: RIGHT - 500 - X0, y: 156 },
    [
      {
        type: 'group',
        id: 'ranked-row',
        x: 0,
        y: 0,
        width: 500,
        height: 30,
        layout: { direction: 'row', gap: 12, align: 'end' },
        children: [
          {
            type: 'group',
            id: 'ranked-icon',
            width: 34,
            height: 30,
            children: [chevron('ranked-top', 0), chevron('ranked-bottom', 11)],
          },
          cardText(context, {
            id: 'ranked-text',
            text: '{beatmap.status.text} {beatmap.rankedDate.text}',
            y: 2,
            size: 22,
            weight: 700,
            colour: 'theme.muted',
            ...(context.tokens.captions ? { caption: true } : {}),
          }),
        ],
      },
    ],
    { visible: 'scene.online', motion: motions.from(0, 8, { delay: 1300, duration: 600 }) },
  );
}

/** What the width of the mapper's name is estimated at, from its characters (an expression). */
function mapperRoom(context: PartContext): string {
  const glyphs = `length(beatmap.creator.text ?? '') * ${num(NAME_GLYPH * MAPPER_SIZE)}`;
  return context.tests.use(`min(${NAME_MOST}, ${glyphs})`);
}

/** What the version has of the row: the rest of it, after "mapped by" and the name. */
function versionRoom(context: PartContext): string {
  const rest = MAPPER_WIDTH - MAPPED_BY_WIDTH - 2 * MAPPER_GAP;
  return context.tests.use(`${rest} - ${mapperRoom(context)}`);
}

/** The row of the version, "mapped by" and the mapper's name, on one baseline however each shrinks. */
function mapperRow(context: PartContext): StyleNode {
  const mapper = baselineAt(context, 'body', MAPPER_SIZE);
  return {
    type: 'group',
    id: 'mapper-row',
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    layout: { direction: 'row', gap: MAPPER_GAP },
    children: [
      cardText(context, {
        id: 'version',
        visible: present('beatmap.version.text'),
        text: '[{beatmap.version.text}]',
        y: mapper,
        valign: 'baseline',
        size: MAPPER_SIZE,
        weight: 700,
        colour: ACCENT,
        cut: versionRoom(context),
      }),
      cardText(context, {
        id: 'mapped-by',
        visible: present('beatmap.creator.text'),
        text: 'mapped by',
        y: mapper,
        valign: 'baseline',
        size: MAPPER_SIZE,
        weight: 700,
        colour: 'theme.muted',
      }),
      cardText(context, {
        id: 'creator',
        visible: present('beatmap.creator.text'),
        text: '{beatmap.creator.text}',
        y: mapper,
        valign: 'baseline',
        size: MAPPER_SIZE,
        weight: 700,
        colour: 'theme.text',
        // A mapper's name is a username: made smaller to fit its room, never cut.
        evenFit: mapperRoom(context),
      }),
    ],
  };
}

/**
 * The title, the artist and the row of the version one under the other, left of the stars: a
 * column of boxes that hug what they hold, so that each row stands under the lines the title
 * has. The group hugs them and keeps the banner's padding under the last row.
 */
function header(context: PartContext): StyleNode {
  const { motions } = context;
  return placed(
    'titles',
    { x: TITLES_X - X0, y: BANNER_PADDING },
    [
      // A box at least as high as one line of the title (and a little more above it), around the
      // title as it wraps.
      placed(
        'title-block',
        { x: 0, y: 0 },
        [
          { ...strut('title-block-strut', 1, TITLE_ROW + TITLE_LEAD), y: -TITLE_LEAD },
          cardText(context, {
            id: 'title',
            text: '{beatmap.title.text}',
            width: titleRoom(context),
            size: 64,
            weight: 900,
            colour: 'theme.text',
            font: 'display',
            wrapped: { lines: TITLE_LINES, floor: TITLE_FLOOR },
          }),
        ],
        { extra: { hug: true } },
      ),
      placed('artist-row', { x: 0, y: 0, height: ARTIST_ROW }, [
        strut('artist-row-strut', 1, ARTIST_ROW),
        cardText(context, {
          id: 'artist',
          text: '{beatmap.artist.text}',
          size: 30,
          weight: 700,
          colour: 'theme.muted',
          cut: titleRoom(context),
        }),
      ]),
      placed('mapper-slot', { x: 0, y: 0, height: MAPPER_ROW }, [
        strut('mapper-slot-strut', 1, MAPPER_ROW),
        mapperRow(context),
      ]),
    ],
    {
      motion: motions.from(-40, 0, { delay: 240, duration: 520 }),
      extra: {
        hug: true,
        padding: [0, 0, BANNER_PADDING, 0],
        layout: { direction: 'column', gap: 0 },
      },
    },
  );
}

/**
 * Something that stands in the middle of the banner, whatever its height: a group as large as
 * the banner that centres what it holds. `span` is the part of a banner of the least height
 * that the content stands in, as measured from the top: the content is held to a box that is
 * as far from the bottom as from the top (so it is where it was at the least height).
 */
function inTheMiddle(
  id: string,
  children: StyleNode[],
  span: readonly [top: number, bottom: number],
): StyleNode {
  return {
    type: 'group',
    id,
    x: 0,
    y: 0,
    width: '100%',
    height: '100%',
    centerY: true,
    children: [...children, { ...strut(`${id}-span`, 1, span[1] - span[0]), y: span[0] }],
  };
}

function nodes(context: PartContext, tokens: CardTokens): StyleNode[] {
  const { motions } = context;
  const plain = tokens.label.kind === 'outline';
  const counted = motions.count(
    'beatmap.stars.text',
    { delay: 320, duration: 900 },
    { before: '★ ' },
  );
  const radius = cornerRadius(tokens, 10);
  const thumb = placed(
    'thumb',
    { x: 328 - X0, y: 27, width: 250, height: 152 },
    [
      {
        type: 'rect',
        id: 'thumb-base',
        width: 250,
        height: 152,
        radius,
        fill: 'theme.surfaceSolid',
        shadow: { x: 0, y: 3, blur: 0, colour: 'alpha(#000000, 0.45)' },
      },
      {
        type: 'image',
        id: 'thumb-picture',
        src: 'beatmap.background',
        fit: 'cover',
        width: 250,
        height: 152,
        radius,
      },
    ],
    { motion: motions.from(-24, 0, { delay: 160, duration: 480 }) },
  );
  const stars = placed(
    'stars',
    { x: -X0, y: 40 },
    [
      // The plate is sized by the final text, kept clear, so that it does not grow while the
      // number counts up.
      ...(plain
        ? []
        : [
            cardText(context, {
              id: 'stars-plate',
              text: '★ {beatmap.stars.text}',
              x: RIGHT - STARS_PADDING,
              y: 0,
              align: 'right',
              size: STARS_SIZE,
              weight: 900,
              colour: 'alpha(#000000, 0)',
              font: 'numbers',
              flat: true,
              extra: {
                plate: {
                  fill: 'beatmap.stars.colour',
                  radius: cornerRadius(tokens, 10),
                  padding: [STARS_PADDING, 4],
                },
              },
            }),
          ]),
      plain
        ? plainStars(context, {
            id: 'rating',
            right: RIGHT - STARS_PADDING,
            y: 0,
            size: STARS_SIZE,
            counting: counted,
          })
        : cardText(context, {
            id: 'stars-text',
            text: counted,
            x: RIGHT - STARS_PADDING,
            y: 0,
            align: 'right',
            size: STARS_SIZE,
            weight: 900,
            colour: 'beatmap.stars.textColour',
            font: 'numbers',
            flat: true,
          }),
    ],
    { motion: motions.from(40, 0, { delay: 240, duration: 520 }) },
  );
  // The banner is as high as the header it holds, at least 206 px. What stands on it apart from
  // the header stays in the middle of it, where it was at 206 px.
  const bannerBox = placed(
    'banner-box',
    { x: 0, y: 0, width: WIDTH },
    [
      strut('banner-box-strut', WIDTH, BANNER_HEIGHT),
      banner(context, {
        id: 'banner',
        x: 0,
        y: 0,
        width: WIDTH,
        height: 'fill',
        image: 'beatmap.background',
        wipe: { delay: 0, duration: 560 },
      }),
      inTheMiddle('thumb-slot', [thumb], [27, 179]),
      header(context),
      inTheMiddle('stars-slot', [stars], [40, BANNER_HEIGHT - 40]),
      inTheMiddle('ranked-slot', [rankedStatus(context)], [20, BANNER_HEIGHT - 20]),
    ],
    { extra: { hug: true, minWidth: WIDTH } },
  );
  return [
    // The banner and, under it, the panel: the panel follows the banner's height.
    placed(
      'stack',
      { x: X0, y: BANNER_Y },
      [
        bannerBox,
        panel(context, {
          id: 'panel',
          x: 0,
          y: 0,
          width: WIDTH,
          padding: { top: 34, bottom: 12 },
          gap: 0,
          rows: [barsRow(context), chartRow(context), factsRow(context)],
          unfold: { delay: 500, duration: 520 },
        }),
      ],
      { extra: { layout: { direction: 'column', gap: 0 } } },
    ),
    // The line over the banner of a look without a plate is part of what the card is centred on,
    // though it is drawn outside the banner's box.
    ...(tokens.banner.kind === 'lines'
      ? [{ ...strut('rule-reach', 1, RULE_REACH), x: X0, y: BANNER_Y - RULE_REACH }]
      : []),
  ];
}

/** The beatmap card in the look of `tokens`. */
export function beatmapCard(tokens: CardTokens): StylePackManifest {
  return cardPack({
    tokens,
    type: 'beatmapCard',
    kind: 'beatmapCard',
    description:
      'The beatmap on a banner over its difficulty bars, strain chart and facts; the website data when there is any.',
    params: [
      ACCENT_PARAM,
      {
        key: 'chart',
        kind: 'boolean',
        label: 'Difficulty chart',
        default: true,
        help: 'The strain over time (needs the beatmap to be analysed).',
      },
      {
        key: 'facts',
        kind: 'boolean',
        label: 'Facts',
        default: true,
        help: 'BPM, length, combo and what the website knows.',
      },
    ],
    natural: 4500,
    centred: true,
    nodes: (context) => nodes(context, tokens),
  });
}
