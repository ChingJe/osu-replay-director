/**
 * The beatmap card: the beatmap on a banner over a panel of its difficulty (CS, AR, OD and HP as
 * bars, the strain over time as a chart) and a row of facts. With the osu! API it also says how
 * the beatmap is ranked and what the website knows of it; everything else is the same without.
 */

import type { StyleNode, StylePackManifest } from '../../types.ts';
import { cardPack } from './card-pack.ts';
import { ACCENT, anyOf, cornerRadius, present } from './expr.ts';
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
} from './parts/index.ts';
import type { Fact, PanelRow, PartContext } from './parts/index.ts';
import { ACCENT_PARAM } from '../shared.ts';
import type { CardTokens } from './tokens.ts';

const RIGHT = BANNER_RIGHT;

/** The left edge of the titles, and the gap kept between them and the star rating. */
const TITLES_X = 612;
const TITLES_GAP = 24;
/** The width of a glyph of the stars' text as a share of its size, at most, and its plate's padding. */
const STARS_GLYPH = 0.66;
const STARS_SIZE = 72;
const STARS_PADDING = 22;
/**
 * The room of the version and of the mapper's name: with "mapped by" they end before the ranked
 * line, which stands under the stars and takes at most about 280 px from the right edge.
 */
const VERSION_ROOM = 280;
const CREATOR_ROOM = 220;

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
    { x: RIGHT - 500, y: 370 },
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

function nodes(context: PartContext, tokens: CardTokens): StyleNode[] {
  const { motions } = context;
  const plain = tokens.label.kind === 'outline';
  const counted = motions.count(
    'beatmap.stars.text',
    { delay: 320, duration: 900 },
    { before: '★ ' },
  );
  const y = 214;
  const height = 206;
  const radius = cornerRadius(tokens, 10);
  // The version, "mapped by" and the name stand on one baseline, however each is shrunk.
  const mapper = baselineAt(context, 'body', 28);
  return [
    banner(context, {
      id: 'banner',
      x: X0,
      y,
      width: WIDTH,
      height,
      image: 'beatmap.background',
      wipe: { delay: 0, duration: 560 },
    }),
    placed(
      'thumb',
      { x: 328, y: y + 27, width: 250, height: 152 },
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
    ),
    placed(
      'titles',
      { x: TITLES_X, y: y + 26 },
      [
        cardText(context, {
          id: 'title',
          text: '{beatmap.title.text}',
          size: 64,
          weight: 900,
          colour: 'theme.text',
          font: 'display',
          cut: titleRoom(context),
        }),
        cardText(context, {
          id: 'artist',
          text: '{beatmap.artist.text}',
          y: 78,
          size: 30,
          weight: 700,
          colour: 'theme.muted',
          cut: titleRoom(context),
        }),
        {
          type: 'group',
          id: 'mapper-row',
          x: 0,
          y: 120,
          width: 0,
          height: 0,
          layout: { direction: 'row', gap: 10 },
          children: [
            cardText(context, {
              id: 'version',
              visible: present('beatmap.version.text'),
              text: '[{beatmap.version.text}]',
              y: mapper,
              valign: 'baseline',
              size: 28,
              weight: 700,
              colour: ACCENT,
              cut: VERSION_ROOM,
            }),
            cardText(context, {
              id: 'mapped-by',
              visible: present('beatmap.creator.text'),
              text: 'mapped by',
              y: mapper,
              valign: 'baseline',
              size: 28,
              weight: 700,
              colour: 'theme.muted',
            }),
            cardText(context, {
              id: 'creator',
              visible: present('beatmap.creator.text'),
              text: '{beatmap.creator.text}',
              y: mapper,
              valign: 'baseline',
              size: 28,
              weight: 700,
              colour: 'theme.text',
              // A mapper's name is a username: squeezed to its room, never cut.
              fit: CREATOR_ROOM,
            }),
          ],
        },
      ],
      { motion: motions.from(-40, 0, { delay: 240, duration: 520 }) },
    ),
    placed(
      'stars',
      { x: 0, y: y + 40 },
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
    ),
    rankedStatus(context),
    panel(context, {
      id: 'panel',
      x: X0,
      y: y + height,
      width: WIDTH,
      padding: { top: 34, bottom: 12 },
      gap: 0,
      rows: [barsRow(context), chartRow(context), factsRow(context)],
      unfold: { delay: 500, duration: 520 },
    }),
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
