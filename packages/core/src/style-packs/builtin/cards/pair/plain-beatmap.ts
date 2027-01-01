/** Arc's opening of two plays: the song on a banner over its facts, and the two players under it. */

import { SIDES } from '../../sets/pair/compare-vars.ts';
import type { Side } from '../../sets/pair/compare-vars.ts';
import { SECONDARY_TEXT } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { present } from '../expr.ts';
import { avatar, banner, cardText, linesHeight, modChips, panel, placed } from '../parts/index.ts';
import type { CardTextSpec, PartContext } from '../parts/index.ts';
import { cutFloor } from '../vertical/drawing.ts';
import type { VerticalCardDrawing } from '../vertical/drawing.ts';
import { centredRow, creditRooms, entering, pairName, rankOrDay, starChip } from './parts.ts';
import { sided } from './sided.ts';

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
/** The least share of its size a title of two lines is written at, clear of the artist under it. */
const TITLE_FLOOR = 0.62;
/** What a text on the banner leaves free of its width. */
const SIDE_ROOM = 64;

/** The song on its picture, and the stars, the tempo and the length on a panel under it. */
function songPlate(context: PartContext, at: SongPlate): StyleNode[] {
  const { motions } = context;
  const { width, height, facts } = at;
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
      colour: SECONDARY_TEXT,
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
      colour: SECONDARY_TEXT,
      cut: room,
      extra: { textEdge: 'cap', ...floorOf(size) },
    });
  const figure = (id: string, text: string, when: string): StyleNode =>
    cardText(context, {
      id,
      visible: when,
      text,
      y: FACTS_HEIGHT / 2,
      valign: 'middle',
      size: facts,
      weight: 800,
      colour: 'theme.text',
      font: 'numbers',
      flat: true,
      extra: { textEdge: 'cap' },
    });
  const mapper = present('beatmap.creator.text');
  const mappedBy = 'mapped by {beatmap.creator.text}';
  return [
    placed('banner-box', { x: at.x, y: at.y, width, height }, [
      banner(context, {
        id: 'banner',
        x: 0,
        y: 0,
        width,
        height,
        image: 'beatmap.background',
        wipe: { delay: 0, duration: 560 },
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
          colour: 'theme.text',
          font: 'display',
          wrapped: { floor: TITLE_FLOOR, maxHeight: linesHeight(at.title, 2, TITLE_FLOOR) },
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
    panel(context, {
      id: 'panel',
      x: at.x,
      y: at.y + height,
      width,
      padding: { top: 0, bottom: 0 },
      gap: 0,
      rows: [
        {
          height: FACTS_HEIGHT,
          visible: null,
          node: placed(
            'facts-row',
            { x: 0, y: 0, width, height: FACTS_HEIGHT },
            [
              centredRow('facts', { width, height: FACTS_HEIGHT, room, gap: 44 }, [
                { ...starChip(context, at.chip), y: (FACTS_HEIGHT - at.chip) / 2 },
                figure('bpm', '{beatmap.bpm.text} bpm', 'beatmap.bpm.text != null'),
                figure('length', '{beatmap.length.text}', 'beatmap.length.text != null'),
              ]),
            ],
            { motion: { opacity: motions.progress({ delay: 620, duration: 320 }) } },
          ),
        },
      ],
      unfold: { delay: 420, duration: 400 },
    }),
  ];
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

function widePlayer(context: PartContext, side: Side): StyleNode[] {
  const { centre, top, picture, room, name, standing, mods } = WIDE;
  return sided(context, side, (own) => [
    entering(
      'player',
      { x: centre[side], y: top },
      own.motions.from(side === 'left' ? -44 : 44, 0, { delay: 480, duration: 520 }),
      [
        placed('avatar-at', { x: -picture / 2, y: 0, width: picture, height: picture }, [
          ...avatar(own, 'avatar', picture, { kind: 'none' }),
        ]),
        pairName(own, side, { x: 0, y: name.y, align: 'center', size: name.size, room }),
        {
          ...rankOrDay(own, { size: standing.size, room, align: 'center' }),
          x: -room / 2,
          y: standing.y - standing.size * 0.7,
        },
        modsOf(own, { ...mods, x: -room / 2, width: room }, 'center'),
      ],
    ),
  ]);
}

/** The player in a column with the other: both as wide as the wider, in the middle of the frame. */
function tallPlayer(context: PartContext, side: Side): StyleNode {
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
          children: avatar(own, 'avatar', picture, { kind: 'none' }),
        },
        pairName(own, side, { x: text, y: name.y, size: name.size, room }),
        {
          ...rankOrDay(own, { size: standing.size, room, align: 'start', least: TALL.least }),
          x: text,
          y: standing.y - standing.size * 0.7,
        },
        modsOf(own, { ...mods, x: text }, 'start'),
      ],
    },
  ]);
  return player!;
}

/** The line between the players, in the quieter of the two colours of text. */
const divider = (
  context: PartContext,
  at: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): StyleNode => {
  const grown = context.motions.progress({ delay: 620, duration: 520 });
  const upright = at.height > at.width;
  return {
    type: 'rect',
    id: 'middle-divider',
    x: upright ? at.x : `${at.x + at.width / 2} - ${at.width / 2} * ${grown}`,
    y: upright ? `${at.y + at.height / 2} - ${at.height / 2} * ${grown}` : at.y,
    width: upright ? at.width : `${at.width} * ${grown}`,
    height: upright ? `${at.height} * ${grown}` : at.height,
    fill: SECONDARY_TEXT,
  };
};

const DESCRIBES =
  'The song with its difficulty, mapper, stars, tempo and length, and the two players with their ranks and mods.';

export const PLAIN_PAIR_BEATMAP: VerticalCardDrawing = {
  describes: DESCRIBES,
  nodes: (context) => [
    ...songPlate(context, {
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
    ...SIDES.flatMap((side) => widePlayer(context, side)),
    divider(context, { x: 958, y: 550, width: 4, height: 460 }),
  ],
};

export const PLAIN_PAIR_VERTICAL_BEATMAP: VerticalCardDrawing = {
  describes: DESCRIBES,
  nodes: (context) => [
    ...songPlate(context, {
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
          children: SIDES.map((side) => tallPlayer(context, side)),
        },
      ],
      { extra: { layout: { direction: 'row', gap: 0, align: 'center' } } },
    ),
    divider(context, { x: 200, y: 1113, width: 680, height: 4 }),
  ],
};
