/**
 * The beatmap card: the beatmap on a banner over a panel of its difficulty (CS, AR, OD and HP as
 * bars, the strain over time as a chart) and a row of facts. With the osu! API it also says how
 * the beatmap is ranked and what the website knows of it; everything else is the same without.
 */

import type { StyleNode, StylePackManifest } from '../../types.ts';
import { brackets } from '../bracket-draw.ts';
import { inkRect } from '../paper-draw.ts';
import { cardPack } from './card-pack.ts';
import { ACCENT, anyOf, cornerRadius, num } from './expr.ts';
import { ATTRIBUTE_BARS, BANNER_RIGHT, CARD_WIDTH as WIDTH, CARD_X as X0 } from './geometry.ts';
import {
  attributeBar,
  banner,
  beatmapBannerFrame,
  cardText,
  facts,
  linesHeight,
  mapperRow,
  modChips,
  PRINTED,
  panel,
  placed,
  CHIP_SHARE,
  cutStars,
  drawsPlainStars,
  plainStars,
  strainChart,
  strut,
} from './parts/index.ts';
import type { Fact, PanelRow, PartContext } from './parts/index.ts';
import { ACCENT_PARAM, CLEAR, FONT_BOX } from '../shared.ts';
import type { CardTokens } from './token-types.ts';

const RIGHT = BANNER_RIGHT;

/** The left edge of the titles, and the gap kept between them and the star rating. */
const TITLES_X = 612;
const TITLES_GAP = 24;
/** The top of the banner, when it is 206 px high (the card is centred on what it holds). */
const BANNER_Y = 214;
/** How far above the banner the line of a look without a plate is drawn. */
const RULE_REACH = 14;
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
/** The width of the row of the version, "mapped by" and the mapper's name, and of the name at most. */
const MAPPER_WIDTH = 645;
const NAME_MOST = 260;

/**
 * The mod chips stand under the star rating (a play with no mods shows `NM`), the website's
 * status under them, all ending where the rating ends. `MODS_SIZE` is the size of the text of a chip
 * (a chip is 1.4 times as high) and `MODS_WIDTH` the most the row takes.
 */
const MODS_SIZE = 26;
const MODS_WIDTH = 300;
const MODS_ROW = Math.round(MODS_SIZE * 1.4);
/** The space between the rating and the chips, and between the chips and the status row. */
const COLUMN_GAP = 4;
/** The status row's height, and its text's size. */
const STATUS_ROW = 32;
const STATUS_SIZE = 22;
/** The room of the chevrons, and the gap between them and the status. */
const CHEVRONS = 34;
const CHEVRONS_GAP = 12;
/**
 * The average capital of a status and the whole ` 2024-04-04` behind it, as shares of the size:
 * the widest of the looks whose rating stands on no plate.
 */
const STATUS_GLYPH = 0.71;
const DATE_GLYPHS = 6.6;
const DATE_CHARS = 11;
/** The gap kept between the row of the mapper and the status. */
const STATUS_GAP = 10;
/** How far the plate of a rating reaches above and below its text. */
const PLATE_PAD = 4;
/** How far the line under the rating of a look without plates reaches below its text's box. */
const LINE_REACH = 3;

/**
 * The room the rating takes above and below the top of its text, px, whatever font the theme
 * sets the numbers in. A text's box is at most `FONT_BOX` times its size, and the plate and the
 * line reach beyond it by `PLATE_PAD` and `LINE_REACH`; the cut chip is `CHIP_SHARE` times the
 * size high and the chip in brackets has the height its tokens give. Only a plate reaches above
 * the text; everything else starts at the text's top.
 */
function starsBox(tokens: CardTokens): { above: number; reach: number } {
  if (tokens.starChip.kind === 'cut')
    return { above: 0, reach: Math.ceil(STARS_SIZE * CHIP_SHARE) };
  if (drawsPlainStars(tokens)) {
    if (tokens.bracket.kind === 'none') {
      return { above: 0, reach: Math.ceil(STARS_SIZE * FONT_BOX) + LINE_REACH };
    }
    const { pad, content } = tokens.bracket.chips.beatmap;
    return { above: 0, reach: content + pad[0] + pad[2] };
  }
  return { above: PLATE_PAD, reach: Math.ceil(STARS_SIZE * FONT_BOX) + PLATE_PAD };
}

/** Whether the rating is a text on a plate, which reaches past the text by `STARS_PADDING`. */
const drawsPlate = (tokens: CardTokens): boolean =>
  !drawsPlainStars(tokens) && tokens.starChip.kind !== 'cut';

/** How far left of `RIGHT` the rating ends, with whatever it is drawn on. */
const starsInset = (tokens: CardTokens): number => (drawsPlate(tokens) ? 0 : STARS_PADDING);

/** The status row is drawn when the beatmap has a status: the website's, or one typed for the card. */
const STATUS_SHOWN = 'beatmap.status.text != null';
/** The chips are drawn when `Show mods` is on and the play has a mod to show (`NM` is one unless hidden). */
const CHIPS_SHOWN = 'var(--showMods) and length(play.modBadges) > 0';

/**
 * How wide the title and the artist may be: up to the star rating's plate, whose width is worked
 * out from the characters of its text (`★ ` and the number) at most as wide as the glyphs get.
 */
function titleRoom(context: PartContext): string {
  const plate = `(length(beatmap.stars.text ?? '') + 2) * ${STARS_SIZE * STARS_GLYPH} + ${2 * STARS_PADDING}`;
  // With no rating the chips stand in its place.
  const column = `beatmap.stars.text == null and ${CHIPS_SHOWN} ? ${MODS_WIDTH + starsInset(context.tokens)} : ${plate}`;
  return context.tests.use(`${RIGHT} - ${TITLES_X} - ${TITLES_GAP} - (${column})`);
}

/**
 * The width of the row of the mapper. Where the status ends with a rating on no plate it reaches
 * further left, so the row gives way to the width it is estimated to have at the look's spacing.
 */
function mapperWidth(context: PartContext): number | string {
  const inset = starsInset(context.tokens);
  if (inset === 0) return MAPPER_WIDTH;
  const spacing = context.tokens.fitSpacing;
  const letter = num(STATUS_SIZE * (STATUS_GLYPH + spacing));
  const date = num(STATUS_SIZE * (DATE_GLYPHS + DATE_CHARS * spacing));
  const room = RIGHT - inset - TITLES_X - STATUS_GAP - CHEVRONS - CHEVRONS_GAP;
  const text = `length(beatmap.status.text ?? '') * ${letter} + (beatmap.rankedDate.text != null ? ${date} : 0)`;
  return context.tests.use(
    `${STATUS_SHOWN} ? min(${MAPPER_WIDTH}, ${room} - (${text})) : ${MAPPER_WIDTH}`,
  );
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
        fill: context.tokens.rule,
        opacity: motions.progress({ delay: 1300, duration: 600 }),
      },
      placed('facts-at', { x: 30, y: 14 }, [
        facts(context, {
          id: 'facts',
          width: WIDTH - 60,
          size: 26,
          fitsSpacing: true,
          fitsWidth: true,
          enter: { delay: 1300, duration: 300, step: 90 },
          facts: FACTS,
        }),
      ]),
    ]),
  };
}

/** Two chevrons and the ranked status with its date, ending where the rating ends, `y` px down the banner. */
function rankedStatus(context: PartContext, y: string): StyleNode {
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
    { x: RIGHT - starsInset(context.tokens) - 500 - X0, y },
    [
      {
        type: 'group',
        id: 'ranked-row',
        x: 0,
        y: 0,
        width: 500,
        height: 30,
        layout: { direction: 'row', gap: CHEVRONS_GAP, align: 'end' },
        children: [
          {
            type: 'group',
            id: 'ranked-icon',
            width: CHEVRONS,
            height: 30,
            children: [chevron('ranked-top', 0), chevron('ranked-bottom', 11)],
          },
          cardText(context, {
            id: 'ranked-text',
            text: "{beatmap.status.text + (beatmap.rankedDate.text != null ? ' ' + beatmap.rankedDate.text : '')}",
            y: 2,
            size: STATUS_SIZE,
            weight: 700,
            colour: 'theme.muted',
            onPicture: PRINTED.muted,
            ...(context.tokens.captions ? { caption: true, fitsSpacing: true } : {}),
          }),
        ],
      },
    ],
    // The status is the beatmap's own data: drawn when the website gave it or it was typed
    // for the card, whether or not there is a player or a board.
    {
      visible: STATUS_SHOWN,
      motion: motions.from(0, 8, { delay: 1300, duration: 600 }),
    },
  );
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
            onPicture: PRINTED.ink,
            font: 'display',
            wrapped: { floor: TITLE_FLOOR, maxHeight: linesHeight(64, TITLE_LINES, TITLE_FLOOR) },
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
          onPicture: PRINTED.ink,
          cut: titleRoom(context),
        }),
      ]),
      placed('mapper-slot', { x: 0, y: 0, height: MAPPER_ROW }, [
        strut('mapper-slot-strut', 1, MAPPER_ROW),
        mapperRow(context, {
          size: 28,
          width: mapperWidth(context),
          nameMost: NAME_MOST,
          onPicture: PRINTED,
        }),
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
 * as far from the bottom as from the top (so it is where it was at the least height). With
 * `top` an expression the box is `top` down from the top and as far up from the bottom.
 */
function inTheMiddle(
  id: string,
  children: StyleNode[],
  span: { readonly top: string },
  least: string,
  visible?: string,
): StyleNode {
  const [top, height] = [span.top, `${least} - 2 * (${span.top})`];
  return {
    type: 'group',
    id,
    ...(visible === undefined ? {} : { visible }),
    x: 0,
    y: 0,
    width: '100%',
    height: '100%',
    centerY: true,
    children: [...children, { ...strut(`${id}-span`, 1, height), y: top }],
  };
}

/**
 * Where the rows of the column right of the titles stand, `px` down a banner of the least
 * height, as expressions of what the card draws, and that least height. Without chips the rating
 * and the status stand where they always stood; with chips the rows are a column that is as far
 * from the top as from the bottom of the banner (a card with no status centres the two it has),
 * and the banner is as high as the column and its padding need, at least 206 px.
 */
function columnRows(
  context: PartContext,
  { above, reach }: { above: number; reach: number },
): Record<'stars' | 'chips' | 'status' | 'least', string> {
  const chips = context.tests.use(CHIPS_SHOWN);
  const tall = context.tests.use(`${CHIPS_SHOWN} and ${STATUS_SHOWN}`);
  const column = above + reach + COLUMN_GAP + MODS_ROW;
  const withStatus = column + COLUMN_GAP + STATUS_ROW;
  const least = BANNER_HEIGHT + Math.max(0, withStatus + 2 * BANNER_PADDING - BANNER_HEIGHT);
  const top = (height: number, banner: number): number => (banner - height) / 2;
  return {
    stars: `(${chips} ? (${STATUS_SHOWN} ? ${top(withStatus, least) + above} : ${top(column, BANNER_HEIGHT) + above}) : 40)`,
    chips: `(${STATUS_SHOWN} ? ${top(withStatus, least) + above + reach + COLUMN_GAP} : ${top(column, BANNER_HEIGHT) + above + reach + COLUMN_GAP})`,
    status: `(${chips} ? ${top(withStatus, least) + above + reach + COLUMN_GAP + MODS_ROW + COLUMN_GAP} : 156)`,
    least: `(${tall} ? ${least} : ${BANNER_HEIGHT})`,
  };
}

/** The mod chips, right-aligned under the rating and coming in with it. */
function modsRow(context: PartContext, at: string): StyleNode {
  return placed(
    'mods-row',
    {
      x: RIGHT - starsInset(context.tokens) - MODS_WIDTH - X0,
      y: at,
      width: MODS_WIDTH,
      height: MODS_ROW,
    },
    modChips(context, {
      id: 'beatmap-mods',
      size: MODS_SIZE,
      width: MODS_WIDTH,
      align: 'end',
      fitsWidth: true,
    }),
    { motion: context.motions.from(40, 0, { delay: 240, duration: 520 }) },
  );
}

/** What stands under the beatmap's picture: a shadow, or on paper a frame with the second ink beside it. */
function thumbBase(tokens: CardTokens, radius: string): StyleNode[] {
  const { paper } = tokens;
  if (paper.kind === 'none') {
    return [
      {
        type: 'rect',
        id: 'thumb-base',
        width: 250,
        height: 152,
        radius,
        fill: 'theme.surfaceSolid',
        shadow: { x: 0, y: 3, blur: 0, colour: 'alpha(#000000, 0.45)' },
      },
    ];
  }
  const { frame } = paper.beatmap.thumb;
  return [
    inkRect(
      'thumb-ink',
      { x: -frame, y: -frame, width: 250 + 2 * frame, height: 152 + 2 * frame },
      paper.secondInk,
      frame,
    ),
    {
      type: 'rect',
      id: 'thumb-base',
      x: -frame,
      y: -frame,
      width: 250 + 2 * frame,
      height: 152 + 2 * frame,
      radius,
      fill: 'theme.surfaceSolid',
    },
  ];
}

function nodes(context: PartContext, tokens: CardTokens): StyleNode[] {
  const { motions } = context;
  const plain = drawsPlainStars(tokens);
  const counted = motions.count(
    'beatmap.stars.text',
    { delay: 320, duration: 900 },
    { before: tokens.starChip.kind === 'text' ? '★ ' : '' },
  );
  const radius = cornerRadius(tokens, 10);
  const rows = columnRows(context, starsBox(tokens));
  const chipsOn = context.tests.use(CHIPS_SHOWN);
  const thumb = placed(
    'thumb',
    { x: 328 - X0, y: `(${rows.least} - 152) / 2`, width: 250, height: 152 },
    [
      ...thumbBase(tokens, radius),
      {
        type: 'image',
        id: 'thumb-picture',
        src: 'beatmap.background',
        fit: 'cover',
        width: 250,
        height: 152,
        radius,
      },
      ...(tokens.bracket.kind === 'none'
        ? []
        : [
            brackets('thumb-frame', {
              x: -tokens.bracket.thumb.reach,
              y: -tokens.bracket.thumb.reach,
              width: 250 + 2 * tokens.bracket.thumb.reach,
              height: 152 + 2 * tokens.bracket.thumb.reach,
              arm: tokens.bracket.thumb.arm,
              stroke: tokens.bracket.thumb.stroke,
            }),
          ]),
    ],
    { motion: motions.from(-24, 0, { delay: 160, duration: 480 }) },
  );
  const stars = placed(
    'stars',
    { x: -X0, y: rows.stars },
    [
      // The plate is sized by the final text, kept clear, so that it does not grow while the
      // number counts up.
      ...(!drawsPlate(tokens)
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
              colour: CLEAR,
              font: 'numbers',
              flat: true,
              extra: {
                plate: {
                  fill: tokens.inks.stars.fill,
                  radius: cornerRadius(tokens, 10),
                  padding: [STARS_PADDING, PLATE_PAD],
                },
              },
            }),
          ]),
      tokens.starChip.kind === 'cut'
        ? cutStars(context, {
            id: 'rating',
            right: RIGHT - STARS_PADDING,
            y: 0,
            size: STARS_SIZE,
            counting: counted,
            cut: tokens.starChip.cut,
          })
        : plain
          ? plainStars(context, {
              id: 'rating',
              right: RIGHT - STARS_PADDING,
              y: 0,
              size: STARS_SIZE,
              counting: counted,
              ...(tokens.bracket.kind === 'none' ? {} : { chip: tokens.bracket.chips.beatmap }),
            })
          : cardText(context, {
              id: 'stars-text',
              text: counted,
              x: RIGHT - STARS_PADDING,
              y: 0,
              align: 'right',
              size: STARS_SIZE,
              weight: 900,
              colour: tokens.inks.stars.ink,
              font: 'numbers',
              flat: true,
              // It stands on the plate of `stars-plate`, where there is one.
              extra: drawsPlate(tokens) ? { onChip: true } : {},
            }),
    ],
    { motion: motions.from(40, 0, { delay: 240, duration: 520 }) },
  );
  // The banner is as high as the header it holds, at least 206 px. What stands on it apart from
  // the header stays in the middle of it, where it was at 206 px.
  const bannerFrame = beatmapBannerFrame(context, WIDTH);
  const bannerBox = placed(
    'banner-box',
    { x: 0, y: 0, width: WIDTH },
    [
      ...(bannerFrame === null ? [] : [bannerFrame]),
      strut('banner-box-strut', WIDTH, rows.least),
      banner(context, {
        id: 'banner',
        x: 0,
        y: 0,
        width: WIDTH,
        height: 'fill',
        image: 'beatmap.background',
        wipe: { delay: 0, duration: 560 },
      }),
      inTheMiddle('thumb-slot', [thumb], { top: `(${rows.least} - 152) / 2` }, rows.least),
      header(context),
      inTheMiddle('stars-slot', [stars], { top: rows.stars }, rows.least),
      inTheMiddle(
        'mods-slot',
        [modsRow(context, rows.chips)],
        { top: `min(${rows.chips}, ${rows.least} - ${MODS_ROW} - ${rows.chips})` },
        rows.least,
        chipsOn,
      ),
      inTheMiddle(
        'ranked-slot',
        [rankedStatus(context, rows.status)],
        { top: `(${chipsOn} ? ${BANNER_PADDING} : 20)` },
        rows.least,
      ),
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
          ...(tokens.paper.kind === 'none'
            ? {}
            : { edge: { off: tokens.paper.beatmap.panel.off, ink: tokens.paper.secondInk } }),
        }),
      ],
      { extra: { layout: { direction: 'column', gap: 0 } } },
    ),
    // The frame of paper reaches above the banner's box, and the card is centred with it.
    ...(tokens.paper.kind === 'none'
      ? []
      : [
          {
            type: 'rect',
            id: 'banner-frame-reach',
            x: X0,
            y: BANNER_Y - tokens.paper.beatmap.frame.reach,
            width: 1,
            height: tokens.paper.beatmap.frame.reach,
          } satisfies StyleNode,
        ]),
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
        key: 'showMods',
        kind: 'boolean',
        label: 'Show mods',
        default: true,
        help: 'The mods of the play under the stars. NM when it has none.',
      },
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
