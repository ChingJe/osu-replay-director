/** The opening card of two plays: the song on a banner over its facts, and the two players under it. */

import { SIDES } from '../../sets/pair/compare-vars.ts';
import type { Side } from '../../sets/pair/compare-vars.ts';
import { SECONDARY_TEXT } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { present } from '../expr.ts';
import { banner, cardText, linesHeight, modChips, panel, placed } from '../parts/index.ts';
import type { CardTextSpec, PartContext } from '../parts/index.ts';
import { cutFloor } from '../vertical/drawing.ts';
import type { VerticalCardDrawing } from '../vertical/drawing.ts';
import {
  centredRow,
  creditRooms,
  entering,
  pairName,
  rankOrDay,
  starChip,
  wholeFloor,
} from './parts.ts';
import { portrait } from './portrait.ts';
import { sided } from './sided.ts';
import type { PairOpeningLook } from './style.ts';

interface SongPlate {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly title: number;
  readonly artist: number;
  readonly line: number;
  readonly facts: number;
  readonly chip: number;
  /** The least a line that can be cut is written at. */
  readonly least?: number;
}

const FACTS_HEIGHT = 88;
const FACTS_GAP = 44;
/** The least share of its size a title of two lines is written at, clear of the artist under it. */
const TITLE_FLOOR = 0.62;
/** What a text on the banner leaves free of its width. */
const SIDE_ROOM = 64;

/** The stars, the tempo and the length, with what the look sets between them. */
function factsRow(context: PartContext, look: PairOpeningLook, at: SongPlate): StyleNode[] {
  const { separator } = look;
  const figure = (id: string, text: string, when: string): StyleNode =>
    cardText(context, {
      id,
      visible: when,
      text,
      y: FACTS_HEIGHT / 2,
      valign: 'middle',
      size: at.facts,
      weight: 800,
      colour: 'theme.text',
      font: 'numbers',
      flat: true,
      extra: { textEdge: 'cap' },
    });
  const stars = 'beatmap.stars.text != null';
  const bpm = 'beatmap.bpm.text != null';
  const length = 'beatmap.length.text != null';
  const parted = (id: string, when: string): StyleNode[] =>
    separator === undefined
      ? []
      : [{ ...separator.draw(id, FACTS_HEIGHT), visible: context.tests.use(when) }];
  return [
    centredRow(
      'facts',
      {
        width: at.width,
        height: FACTS_HEIGHT,
        room: at.width - SIDE_ROOM,
        gap: separator === undefined ? FACTS_GAP : (FACTS_GAP - separator.width) / 2,
      },
      [
        { ...starChip(context, at.chip, look.starPlate), y: (FACTS_HEIGHT - at.chip) / 2 },
        ...parted('bpm-line', `${bpm} and ${stars}`),
        figure('bpm', '{beatmap.bpm.text} bpm', bpm),
        ...parted('length-line', `${length} and (${stars} or ${bpm})`),
        figure('length', '{beatmap.length.text}', length),
      ],
    ),
  ];
}

/** Black as strong as `title` at the top, and as `lines` from a little over the middle down. */
function shadeOf({ title, lines }: { readonly title: number; readonly lines: number }): string {
  const black = (alpha: number): string =>
    `#000000${Math.round(alpha * 255)
      .toString(16)
      .padStart(2, '0')}`;
  const stops = [`${black(title)} 0%`, `${black(title)} 40%`, `${black(lines)} 54%`];
  return `linear-gradient(180deg, ${stops.join(', ')}, ${black(lines)} 100%)`;
}

/** The song on its picture, and its facts on a panel under it. */
function songPlate(context: PartContext, look: PairOpeningLook, at: SongPlate): StyleNode[] {
  const { motions } = context;
  const { width, height } = at;
  const room = width - SIDE_ROOM;
  const floorOf = (size: number) =>
    at.least === undefined ? cutFloor(size) : { minShrink: at.least / size };
  const gap = Math.round(at.line * 0.52);
  const { mapperBelow, version } = creditRooms(context, {
    room,
    size: at.line,
    least: at.line * floorOf(at.line).minShrink,
    gap,
    capitals: at.least !== undefined,
  });
  /** A height on the banner, and the one where the mapper has a line under the others. */
  const shares = (share: number, above: number): string =>
    `${mapperBelow} ? ${Math.round(height * above)} : ${Math.round(height * share)}`;
  const credit = (
    id: string,
    text: string,
    when: string,
    extra: Partial<CardTextSpec> = {},
  ): StyleNode =>
    cardText(context, {
      id,
      visible: when,
      text,
      y: at.line / 2,
      valign: 'middle',
      size: at.line,
      weight: 700,
      colour: look.bannerInk ?? (look.bannerShade === undefined ? SECONDARY_TEXT : 'theme.text'),
      extra: { textEdge: 'cap' },
      ...extra,
    });
  const credits = (id: string, middle: string, children: readonly StyleNode[]): StyleNode => ({
    ...centredRow(id, { width, height: at.line, room, gap }, children),
    y: `(${middle}) - ${at.line / 2}`,
  });
  const line = (id: string, text: string, when: string, y: string, size: number): StyleNode =>
    cardText(context, {
      id,
      visible: when,
      text,
      x: width / 2,
      y,
      align: 'center',
      valign: 'middle',
      size,
      weight: 700,
      colour: look.bannerInk ?? (look.bannerShade === undefined ? SECONDARY_TEXT : 'theme.text'),
      cut: room,
      extra: { textEdge: 'cap', ...floorOf(size) },
    });
  const mapper = present('beatmap.creator.text');
  const { sheet } = look;
  const inset = sheet?.inset ?? 0;
  const mappedBy = 'mapped by {beatmap.creator.text}';
  return [
    ...(sheet === undefined
      ? []
      : [
          entering(
            'banner-sheet',
            { x: at.x, y: at.y },
            { opacity: motions.progress({ delay: 0, duration: 320 }) },
            sheet.under(width, height + FACTS_HEIGHT),
          ),
        ]),
    placed('banner-box', { x: at.x, y: at.y, width, height }, [
      banner(context, {
        id: 'banner',
        x: inset,
        y: inset,
        width: width - 2 * inset,
        height: height - inset,
        image: 'beatmap.background',
        wipe: { delay: 0, duration: 560 },
        ...(look.evenFrame === true ? { even: true as const } : {}),
        ...(look.bannerShade === undefined ? {} : { shade: shadeOf(look.bannerShade) }),
      }),
      entering('titles', { x: 0, y: 0 }, motions.from(-44, 0, { delay: 140, duration: 520 }), [
        cardText(context, {
          id: 'title',
          visible: present('beatmap.title.text'),
          text: '{beatmap.title.text}',
          x: SIDE_ROOM / 2,
          y: shares(0.325, 0.27),
          width: room,
          align: 'center',
          valign: 'middle',
          size: at.title,
          weight: 900,
          colour: look.bannerInk ?? 'theme.text',
          font: 'display',
          wrapped: {
            floor: look.wholeTitle === true ? wholeFloor(at.title) : TITLE_FLOOR,
            maxHeight: linesHeight(at.title, 2, TITLE_FLOOR),
          },
          ...(look.balancedTitle === true ? { extra: { balance: true } } : {}),
        }),
        line(
          'artist',
          '{beatmap.artist.text}',
          present('beatmap.artist.text'),
          shares(0.61, 0.53),
          at.artist,
        ),
        credits('credits', shares(0.815, 0.7), [
          credit('version', '[{beatmap.version.text}]', present('beatmap.version.text'), {
            cut: version,
            extra: { textEdge: 'cap', ...floorOf(at.line) },
          }),
          credit('mapper', mappedBy, `${mapper} and not (${mapperBelow})`),
        ]),
        credits('mapper-line', `${Math.round(height * 0.865)}`, [
          credit('mapper-below', mappedBy, `${mapper} and ${mapperBelow}`),
        ]),
      ]),
    ]),
    look.plainFacts === true
      ? placed(
          'panel',
          { x: at.x, y: at.y + height, width, height: FACTS_HEIGHT },
          factsRow(context, look, at),
          { motion: { opacity: motions.progress({ delay: 620, duration: 320 }) } },
        )
      : factsPanel(context, look, at),
  ];
}

function factsPanel(context: PartContext, look: PairOpeningLook, at: SongPlate): StyleNode {
  const { motions } = context;
  const { width, height } = at;
  return panel(context, {
    id: 'panel',
    x: at.x,
    y: at.y + height,
    width,
    padding: { top: 0, bottom: 0 },
    gap: 0,
    ...(look.footRule === undefined ? {} : { line: look.footRule }),
    rows: [
      {
        height: FACTS_HEIGHT,
        visible: null,
        node: placed(
          'facts-row',
          { x: 0, y: 0, width, height: FACTS_HEIGHT },
          factsRow(context, look, at),
          { motion: { opacity: motions.progress({ delay: 620, duration: 320 }) } },
        ),
      },
    ],
    unfold: { delay: 420, duration: 400 },
  });
}

const WIDE = {
  centre: { left: 480, right: 1440 },
  top: 530,
  picture: 240,
  room: 760,
  name: { y: 302, size: 70 },
  standing: { y: 394, size: 40 },
  mods: { y: 442, size: 34 },
} as const;

const TALL = {
  top: 805,
  step: 420,
  height: 200,
  picture: 184,
  text: 208,
  /** As wide as six mods and the widest name need at the least size, and inside the frame with the picture. */
  room: 472,
  least: 28,
  name: { y: 38, size: 66 },
  standing: { y: 120, size: 34 },
  /** Narrower than the room, by as much as a row of chips may come out wider than it is asked to be. */
  mods: { y: 154, size: 31, width: 454 },
} as const;

const modsOf = (
  context: PartContext,
  at: { readonly x: number; readonly y: number; readonly size: number; readonly width: number },
  align: 'start' | 'center',
): StyleNode =>
  placed(
    'mods-at',
    { x: at.x, y: at.y },
    modChips(context, {
      id: 'mods',
      size: at.size,
      width: at.width,
      align,
      fitsWidth: true,
      ...(align === 'start' ? { hugs: true as const } : {}),
    }),
    { visible: 'var(--showMods) and length(play.modBadges) > 0', extra: { hug: true } },
  );

function widePlayer(context: PartContext, look: PairOpeningLook, side: Side): StyleNode[] {
  const { centre, top, picture, room, name, standing, mods } = WIDE;
  return sided(context, side, (own) => [
    entering(
      'player',
      { x: centre[side], y: top },
      own.motions.from(side === 'left' ? -44 : 44, 0, { delay: 480, duration: 520 }),
      [
        placed('avatar-at', { x: -picture / 2, y: 0, width: picture, height: picture }, [
          ...portrait(own, look, 'avatar', picture, side),
        ]),
        pairName(own, side, {
          x: 0,
          y: name.y,
          align: 'center',
          size: name.size,
          room,
          weight: look.nameWeight,
          plate: look.namePlate,
        }),
        {
          ...rankOrDay(own, { size: standing.size, room, align: 'center', colour: look.quiet }),
          x: -room / 2,
          y: standing.y - standing.size * 0.7,
        },
        modsOf(own, { ...mods, x: -room / 2, width: room }, 'center'),
      ],
    ),
  ]);
}

/** The player in a column with the other: both as wide as the wider, in the middle of the frame. */
function tallPlayer(context: PartContext, look: PairOpeningLook, side: Side): StyleNode {
  const { step, height, picture, text, room, name, standing, mods } = TALL;
  const [player] = sided(context, side, (own) => [
    {
      type: 'group',
      id: 'player',
      hug: true,
      y: side === 'left' ? 0 : step,
      ...own.motions.from(0, 30, { delay: side === 'left' ? 480 : 600, duration: 520 }),
      children: [
        {
          type: 'group',
          id: 'picture',
          y: (height - picture) / 2,
          width: picture,
          height: picture,
          children: portrait(own, look, 'avatar', picture, side),
        },
        pairName(own, side, {
          x: text,
          y: name.y,
          size: name.size,
          room,
          weight: look.nameWeight,
          plate: look.namePlate,
        }),
        {
          ...rankOrDay(own, {
            size: standing.size,
            room,
            align: 'start',
            colour: look.quiet,
            least: TALL.least,
          }),
          x: text,
          y: standing.y - standing.size * 0.7,
        },
        modsOf(own, { ...mods, x: text }, 'start'),
      ],
    },
  ]);
  return player!;
}

/** The ticks of a ruled line, which come in as the line grows. */
function tickMarks(
  { every, length, width }: NonNullable<PairOpeningLook['divider']['ticks']>,
  fill: string,
  opacity: string,
  at: {
    readonly x: number;
    readonly y: number;
    readonly length: number;
    readonly upright: boolean;
  },
): StyleNode[] {
  const first = every / 2;
  const count = Math.floor((at.length - first) / every) + 1;
  return Array.from({ length: count }, (_, i): StyleNode => {
    const along = (at.upright ? at.y : at.x) + first + i * every - width / 2;
    return {
      type: 'rect',
      id: `middle-divider-tick-${i}`,
      x: at.upright ? at.x - length / 2 : along,
      y: at.upright ? along : at.y - length,
      width: at.upright ? length : width,
      height: at.upright ? width : length,
      fill,
      opacity,
    };
  });
}

/** The line between the players, which grows from its middle, with its shadow where it has one. */
function divider(
  context: PartContext,
  { divider: line }: PairOpeningLook,
  at: {
    readonly x: number;
    readonly y: number;
    readonly length: number;
    readonly upright: boolean;
  },
): StyleNode {
  const grown = context.motions.progress({ delay: 620, duration: 520 });
  const { length, upright } = at;
  const { width, shadow } = line;
  const drawn = (
    id: string,
    fill: string,
    along: number,
    beside: number,
    thick = width,
  ): StyleNode => {
    const from = `${(upright ? at.y : at.x) + length / 2 + along} - ${length / 2} * ${grown}`;
    const across = (upright ? at.x : at.y) - thick / 2 + beside;
    return {
      type: 'rect',
      id,
      x: upright ? across : from,
      y: upright ? from : across,
      width: upright ? thick : `${length} * ${grown}`,
      height: upright ? `${length} * ${grown}` : thick,
      fill,
    };
  };
  const { copies = [], ticks, point } = line;
  if (point !== undefined) return pointed(line, point, grown, at);
  if (shadow === undefined && copies.length === 0 && ticks === undefined) {
    return drawn('middle-divider', line.fill, 0, 0);
  }
  return {
    type: 'group',
    id: 'middle-divider',
    children: [
      ...(shadow === undefined
        ? []
        : [drawn('middle-divider-shadow', '#000000', shadow.along, shadow.beside)]),
      ...copies.map((copy) =>
        drawn(`middle-divider-${copy.id}`, copy.fill, 0, copy.beside, copy.width),
      ),
      drawn('middle-divider-line', line.fill, 0, 0),
      ...(ticks === undefined ? [] : tickMarks(ticks, line.fill, grown, at)),
    ],
  };
}

/**
 * A line whose two ends come to a point, grown from its middle. Its two heads keep their shape and
 * move apart, so that no picture of a shape is drawn again while it grows.
 */
function pointed(
  { width, fill }: PairOpeningLook['divider'],
  point: NonNullable<PairOpeningLook['divider']['point']>,
  grown: string,
  at: {
    readonly x: number;
    readonly y: number;
    readonly length: number;
    readonly upright: boolean;
  },
): StyleNode {
  const { length, upright } = at;
  const line = 2;
  const long = `${length} * ${grown}`;
  const from = `${(upright ? at.y : at.x) + length / 2} - ${length / 2} * ${grown}`;
  const across = (upright ? at.x : at.y) - width / 2;
  const place = (along: string, beside: number) => ({
    x: upright ? across + beside : along,
    y: upright ? along : across + beside,
  });
  const head = (id: string, along: string, tip: number, base: number): StyleNode => {
    const spot = (ahead: number, beside: number): number[] =>
      upright ? [beside, ahead] : [ahead, beside];
    return {
      type: 'polygon',
      id: `middle-divider-${id}`,
      ...place(along, 0),
      points: [spot(tip, width / 2), spot(base, 0), spot(base, width)],
      fill,
      stroke: { width: line, colour: point.outline, join: 'miter' },
    };
  };
  // From just inside one head to just inside the other, over the outline across its foot.
  const between = point.length - line / 2;
  const bar = (id: string, beside: number, thick: number, colour: string) => {
    const along = `${from} + ${between}`;
    const size = `max(0, ${long} - ${2 * between})`;
    return {
      type: 'rect',
      id: `middle-divider-${id}`,
      ...place(along, beside),
      width: upright ? thick : size,
      height: upright ? size : thick,
      fill: colour,
    } as const;
  };
  return {
    type: 'group',
    id: 'middle-divider',
    visible: `${long} >= ${2 * point.length}`,
    opacity: grown,
    children: [
      head('start', from, 0, point.length),
      head('end', `${from} + ${long} - ${point.length}`, point.length, 0),
      bar('shaft', 0, width, fill),
      bar('side', -line / 2, line, point.outline),
      bar('other-side', width - line / 2, line, point.outline),
    ],
  };
}

const DESCRIBES =
  'The song with its difficulty, mapper, stars, tempo and length, and the two players with their ranks and mods.';

/** The two shapes of the opening card of two plays in `look`. */
export function pairOpening(look: PairOpeningLook): {
  readonly horizontal: VerticalCardDrawing;
  readonly vertical: VerticalCardDrawing;
} {
  return {
    horizontal: {
      describes: DESCRIBES,
      nodes: (context) => [
        ...songPlate(context, look, {
          x: 300,
          y: 80,
          width: 1320,
          height: 320,
          title: 88,
          artist: 40,
          line: 32,
          facts: 40,
          chip: 52,
        }),
        ...SIDES.flatMap((side) => widePlayer(context, look, side)),
        divider(context, look, { x: 960, y: 550, length: 460, upright: true }),
      ],
    },
    vertical: {
      describes: DESCRIBES,
      nodes: (context) => [
        ...songPlate(context, look, {
          x: 192,
          y: 290,
          width: 696,
          height: 330,
          title: 66,
          artist: 34,
          line: 30,
          facts: 36,
          chip: 48,
          least: TALL.least,
        }),
        placed(
          'players',
          { x: 0, y: TALL.top, width: 1080, height: TALL.step + TALL.height },
          [
            {
              type: 'group',
              id: 'players-column',
              hug: true,
              height: TALL.step + TALL.height,
              children: SIDES.map((side) => tallPlayer(context, look, side)),
            },
          ],
          { extra: { layout: { direction: 'row', gap: 0, align: 'center' } } },
        ),
        divider(context, look, { x: 200, y: 1115, length: 680, upright: false }),
      ],
    },
  };
}
