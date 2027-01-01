/** The parts of the cards of two plays that stand on their own, without a plate. */

import { cutChip } from '../../cut-draw.ts';
import type { Side } from '../../sets/pair/compare-vars.ts';
import { FLAG_FRAMES, codeShown, flagShown, flagUnit } from '../../flag-draw.ts';
import { brackets } from '../../bracket-draw.ts';
import { CLEAR, ONE_LINE_FLOOR, READABLE_SHRINK, onChip, starPoints } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { ACCENT, cornerRadius, lengthOf, num, present } from '../expr.ts';
import type { Timing } from '../motion.ts';
import { cardText, label, linesHeight, modChips, placed, strut } from '../parts/index.ts';
import { drawsPlainStars } from '../parts/stars.ts';
import type { CardTextSpec, PartContext } from '../parts/index.ts';
import { cutFloor } from '../vertical/drawing.ts';
import { BOTH_FAILED, LABEL, otherSide, playFailed } from './compared.ts';
import type { ComparedRow } from './compared.ts';
import type { PairLook, ValueLook } from './style.ts';

/** How strong the row of the table of a play that failed is: it stopped. */
const STOPPED_ROW = 0.6;

/** Half the height of a capital, as a share of the size of its text. */
export const HALF_CAPITAL = 0.355;

const baselineOf = (middle: number, size: number): number =>
  Math.round(middle + size * HALF_CAPITAL);

/** The rating as a look without plates writes it: a star and the number over a line in their colour. */
function underlinedStars(context: PartContext, height: number): StyleNode {
  const size = Math.round(height * 0.76);
  return {
    type: 'group',
    id: 'stars',
    visible: 'beatmap.stars.text != null',
    hug: true,
    children: [
      strut('stars-strut', 1, height),
      {
        type: 'polygon',
        id: 'stars-star',
        x: Math.round(height * 0.36),
        y: height / 2,
        points: starPoints(height * 0.3),
        fill: 'theme.text',
      },
      cardText(context, {
        id: 'stars-number',
        text: '{beatmap.stars.text}',
        x: Math.round(height * 0.9),
        y: baselineOf(height / 2, size),
        valign: 'baseline',
        size,
        weight: 500,
        colour: 'theme.text',
        font: 'numbers',
        flat: true,
      }),
      {
        type: 'rect',
        id: 'stars-line',
        y: height - 3,
        width: '100%',
        height: 3,
        fill: 'beatmap.stars.colour',
      },
    ],
  };
}

/** The rating after a diamond, on a chip with two cut corners. */
function cutStarChip(
  context: PartContext,
  height: number,
  cut: number,
  { fill, ink }: { readonly fill: string; readonly ink: string },
): StyleNode {
  const size = Math.round(height * 0.66);
  const side = Math.round(size * 0.62);
  return {
    type: 'group',
    id: 'stars',
    visible: 'beatmap.stars.text != null',
    hug: true,
    children: [
      cutChip('stars-plate', {
        height,
        cut,
        pad: Math.round(height * 0.35),
        fill,
        children: [
          {
            type: 'polygon',
            id: 'stars-diamond',
            y: height / 2,
            points: [
              [side / 2, -side / 2],
              [side, 0],
              [side / 2, side / 2],
              [0, 0],
            ],
            stroke: { width: Math.max(2, Math.round(size / 14)), colour: ink, join: 'miter' },
          },
          onChip(
            cardText(context, {
              id: 'stars-number',
              text: '{beatmap.stars.text}',
              x: side + Math.round(size * 0.3),
              y: height / 2,
              valign: 'middle',
              size,
              weight: 800,
              colour: ink,
              font: 'numbers',
              flat: true,
            }),
          ),
        ],
      }),
    ],
  };
}

/** The rating on a chip in the colour of the stars, or over a line of it where the look has no chips. */
export function starChip(
  context: PartContext,
  height: number,
  plate?: PairLook['starPlate'],
): StyleNode {
  if (plate === undefined && drawsPlainStars(context.tokens)) {
    return underlinedStars(context, height);
  }
  const fill = plate?.fill ?? 'beatmap.stars.colour';
  const ink = plate?.ink ?? 'beatmap.stars.textColour';
  const size = Math.round(height * 0.66);
  if (plate?.cut !== undefined) return cutStarChip(context, height, plate.cut, { fill, ink });
  return {
    type: 'group',
    id: 'stars',
    visible: 'beatmap.stars.text != null',
    hug: true,
    padding: [0, Math.round(height * 0.45), 0, 0],
    children: [
      {
        type: 'rect',
        id: 'stars-plate',
        width: '100%',
        height: '100%',
        radius: cornerRadius(context.tokens),
        fill,
      },
      ...(plate?.brackets === undefined
        ? []
        : [
            brackets('stars-frame', {
              width: '100%',
              height: '100%',
              arm: Math.round(height * 0.2),
              colour: plate.brackets,
            }),
          ]),
      strut('stars-strut', 1, height),
      {
        type: 'polygon',
        id: 'stars-star',
        x: Math.round(height * 0.55),
        y: height / 2,
        points: starPoints(height * 0.27),
        fill: ink,
      },
      onChip(
        cardText(context, {
          id: 'stars-number',
          text: '{beatmap.stars.text}',
          x: Math.round(height * 0.95),
          y: baselineOf(height / 2, size),
          valign: 'baseline',
          size,
          weight: 800,
          colour: ink,
          font: 'numbers',
          flat: true,
        }),
      ),
    ],
  };
}

/** The width of a letter as a share of its size. */
const LETTER = 0.58;
/** The same of the widest capitals, of a word in capitals, and of the two brackets of a difficulty. */
const CAPITAL = 0.95;
const CAPITALS = 0.85;
const BRACKETS = 0.7;
/** With room for fewer letters of the difficulty, its brackets and “…” included, the mapper stands under it. */
const LEAST_LETTERS = 12;
const MAPPED_BY = 'mapped by ';

/**
 * How a line of `room` px is shared: the mapper's name is whole, the difficulty has what it
 * leaves and is cut there.
 */
export function creditRooms(
  context: PartContext,
  at: {
    readonly room: number | string;
    readonly size: number;
    /** The least the difficulty is written at, px. */
    readonly least: number;
    readonly gap: number;
    /** The names have room in capitals too: the line may get no smaller for the mapper, nor a short difficulty be cut. */
    readonly capitals?: boolean;
    /** The line has more than the two, which a long name leaves to it without a difficulty too. */
    readonly shared?: boolean;
  },
): { readonly mapperBelow: string; readonly version: string } {
  const { tests } = context;
  const alone = tests.named('versionAlone', `${at.room}`);
  const named = num((at.capitals === true ? CAPITAL : LETTER) * at.size);
  const mapper = `${num(MAPPED_BY.length * LETTER * at.size)} + length(beatmap.creator.text) * ${named}`;
  const beside = tests.named(
    'versionBeside',
    `${present('beatmap.creator.text')} ? ${alone} - ${at.gap} - (${mapper}) : ${alone}`,
  );
  const version = present('beatmap.version.text');
  const letters = `length(beatmap.version.text ?? '')`;
  const needed =
    at.capitals === true
      ? `${num(BRACKETS * at.least)} + min(${LEAST_LETTERS}, ${letters}) * ${num(CAPITALS * at.least)}`
      : `min(${LEAST_LETTERS}, ${letters} + 2) * ${num(LETTER * at.least)}`;
  const mapperBelow = tests.named(
    'mapperBelow',
    at.shared === true
      ? `${beside} < (${version} ? ${needed} : 0)`
      : `${version} and ${beside} < ${needed}`,
  );
  return { mapperBelow, version: `${mapperBelow} ? ${alone} : ${beside}` };
}

/** The least share of its size a title that is kept whole is written at: down to 28 px, and readably. */
export const wholeFloor = (size: number): number => Math.max(READABLE_SHRINK, 28 / size);

/** The song over its difficulty, stars and mapper, in the middle of `width`. */
export function songHead(
  context: PartContext,
  at: {
    readonly width: number;
    readonly size: number;
    /** The widest a line of the title gets. */
    readonly room: number;
    readonly lineRoom: number;
    readonly chip: number;
    readonly weight: number;
    readonly colour: string;
    /** The mapper always has a line of its own, however short the difficulty. */
    readonly mapperBelow?: boolean;
    readonly balanced?: boolean;
    readonly whole?: boolean;
    readonly starPlate?: PairLook['starPlate'];
    /** The least the line under the title is written at, px; it is drawn smaller as a whole down to that. */
    readonly least?: number;
    /** The line under the title keeps clear of both sides of a plate as wide as it. */
    readonly padded?: boolean;
  },
): StyleNode {
  const { width, size, room, chip, lineRoom } = at;
  const small = Math.round(size * 0.6);
  const floor = at.whole === true ? wholeFloor(size) : ONE_LINE_FLOOR;
  const gap = 18;
  const whole = at.least !== undefined;
  const { minShrink } = whole ? { minShrink: 1 } : cutFloor(small);
  const written = at.least === undefined ? lineRoom : (lineRoom * small) / at.least;
  const stars = `${num(chip)} + ${lengthOf('beatmap.stars.text')} * ${num(chip * 0.44)}`;
  const beside = `${num(written - gap)} - (${stars})`;
  const shared =
    at.mapperBelow === true
      ? undefined
      : creditRooms(context, {
          room: beside,
          size: small,
          least: small * minShrink,
          gap,
          capitals: whole,
          shared: whole,
        });
  const word = (
    id: string,
    text: string,
    when: string,
    middle: number,
    extra: Partial<CardTextSpec> = {},
  ): StyleNode =>
    cardText(context, {
      id,
      visible: when,
      text,
      y: baselineOf(middle, small),
      valign: 'baseline',
      size: small,
      weight: at.weight,
      colour: at.colour,
      ...extra,
    });
  const mapper = (id: string, when: string, middle: number): StyleNode =>
    word(
      id,
      `${MAPPED_BY}{beatmap.creator.text}`,
      `${present('beatmap.creator.text')} and ${when}`,
      middle,
    );
  const under = Math.round(small * 1.1);
  // A row's gap stands beside each, however the row is scaled to its room.
  const clear = (id: string): StyleNode[] => (at.padded === true ? [strut(id, 0, chip)] : []);
  return {
    type: 'group',
    id: 'song',
    width,
    layout: { direction: 'column', gap: Math.round(size * 0.12) },
    children: [
      // A row of a column is as high as its box, which a text that wraps opens in a group.
      {
        type: 'group',
        id: 'title-lines',
        visible: present('beatmap.title.text'),
        hug: true,
        children: [
          cardText(context, {
            id: 'title',
            text: '{beatmap.title.text}',
            x: (width - room) / 2,
            width: room,
            align: 'center',
            size,
            weight: 900,
            colour: 'theme.text',
            font: 'display',
            wrapped: { floor, maxHeight: linesHeight(size, 2, ONE_LINE_FLOOR) },
            ...(at.balanced === true ? { extra: { balance: true } } : {}),
          }),
        ],
      },
      centredRow('song-line', { width, height: chip, room: lineRoom, gap }, [
        ...clear('song-clear-left'),
        word('version', '[{beatmap.version.text}]', present('beatmap.version.text'), chip / 2, {
          cut: shared?.version ?? beside,
          extra: { minShrink },
        }),
        starChip(context, chip, at.starPlate),
        ...(shared === undefined
          ? []
          : [mapper('mapper', `not (${shared.mapperBelow})`, chip / 2)]),
        ...clear('song-clear-right'),
      ]),
      {
        ...centredRow('mapper-line', { width, height: under, room: lineRoom, gap: 0 }, [
          mapper('mapper-below', shared?.mapperBelow ?? 'true', under / 2),
        ]),
        ...(shared === undefined ? {} : { visible: shared.mapperBelow }),
      },
    ],
  };
}

/** `children` in a row in the middle of `width`, drawn smaller where they are wider than `room`. */
export function centredRow(
  id: string,
  at: {
    readonly width: number;
    readonly height: number;
    readonly room: number;
    readonly gap: number;
    readonly align?: 'center' | 'start' | 'end';
  },
  children: readonly StyleNode[],
): StyleNode {
  const { align = 'center' } = at;
  const origin = { start: 0, center: '50%', end: '100%' }[align];
  return {
    type: 'group',
    id,
    width: at.width,
    height: at.height,
    layout: { direction: 'row', gap: 0, align },
    children: [fittedRow(`${id}-fit`, { ...at, origin }, children)],
  };
}

/** `children` in a row as wide as they are, drawn smaller where they are wider than `room`. */
function fittedRow(
  id: string,
  at: {
    readonly height: number;
    readonly room: number;
    readonly gap: number;
    readonly origin: number | string;
  },
  children: readonly StyleNode[],
): StyleNode {
  return {
    type: 'group',
    id,
    hug: true,
    height: at.height,
    fitWidth: at.room,
    origin: [at.origin, '50%'],
    layout: { direction: 'row', gap: at.gap },
    children: [...children],
  };
}

/** The shadow of `node`, if it has one, in another colour. */
export function shadowOf(node: StyleNode, colour: (own: string) => string): Partial<StyleNode> {
  const shadow = node.shadow as { readonly colour: string } | undefined;
  return shadow === undefined ? {} : { shadow: { ...shadow, colour: colour(shadow.colour) } };
}

/** The name of the player on `side`, as large as the longer name of the two can be in `room`. */
export function pairName(
  context: PartContext,
  side: Side,
  at: {
    readonly id?: string;
    readonly x?: number;
    readonly y: number;
    readonly size: number;
    readonly room: number;
    readonly align?: 'start' | 'center' | 'end';
    readonly weight: number;
    readonly plate?: PairLook['namePlate'];
    /** The least a name is written at, px: a longer one is cut. */
    readonly least?: number;
  },
): StyleNode {
  const { id = 'name', size, align = 'start', plate, least } = at;
  const pad = plate === undefined ? 0 : Math.round(size * 0.32);
  const room = at.room - 2 * pad;
  const written = (own: string, player: string): StyleNode =>
    cardText(context, {
      id: own,
      text: `{${player}.name}`,
      ...(align === 'start' ? {} : { align: align === 'end' ? 'right' : 'center' }),
      valign: 'middle',
      size,
      weight: at.weight,
      colour: 'theme.text',
      font: 'display',
      ...(least === undefined ? {} : { cut: num((room * size) / least) }),
      extra: { textEdge: 'cap', ...(least === undefined ? {} : { minShrink: 1 }) },
    });
  /** `node` on the look's plate, with the plate in the side's ink slipped under it. */
  const plated = (node: StyleNode): StyleNode[] => {
    if (plate === undefined) return [node];
    const box = (fill: string) => ({
      fill,
      radius: 0,
      padding: [pad, 0],
      height: Math.round(size * 1.32),
    });
    const slip = side === 'left' ? -plate.slip : plate.slip;
    const { shadow: _shadow, ...copy } = node;
    return [
      {
        ...copy,
        id: `${String(node.id)}-ink`,
        colour: CLEAR,
        translate: [slip, plate.slip],
        plate: box(plate.inks[side]),
      },
      { ...node, plate: box(plate.fill) },
    ];
  };
  const other = written(`${id}-other`, `${otherSide(side)}.player`);
  const fitted: StyleNode = {
    type: 'group',
    id: `${id}-fit`,
    hug: true,
    fitWidth: room,
    origin: [{ start: 0, center: '50%', end: '100%' }[align], '50%'],
    children: [
      ...plated(written(id, 'player')),
      // Not seen: it makes the group as wide as the longer name, so both are drawn at one size.
      { ...other, colour: CLEAR, ...shadowOf(other, () => CLEAR) },
    ],
  };
  return {
    type: 'group',
    id: `${id}-at`,
    ...(at.x === undefined && pad === 0
      ? {}
      : { x: (at.x ?? 0) + { start: pad, center: 0, end: -pad }[align] }),
    y: at.y,
    // What is drawn smaller is still as wide as before to the row it stands in.
    hug: true,
    maxWidth: room,
    children: [fitted],
  };
}

/** The mods of a play and the day of it, which a row without the room for both leaves out. */
export function modsAndDate(
  context: PartContext,
  at: {
    readonly id: string;
    readonly x?: number;
    readonly y: number;
    readonly width: number;
    readonly size: number;
    readonly dateSize: number;
    readonly align: 'center' | 'start' | 'end';
    readonly colour: string;
  },
): StyleNode {
  const { id, width, size, align } = at;
  const height = Math.round(size * 1.4);
  const mods: StyleNode = {
    type: 'group',
    id: `${id}-mods`,
    visible: 'var(--showMods) and length(play.modBadges) > 0',
    hug: true,
    children: modChips(context, { id, size, width, align: 'start', fitsWidth: true, hugs: true }),
  };
  const date: StyleNode = {
    ...cardText(context, {
      id: `${id}-date`,
      visible: 'player.playedAt.text != null',
      text: '{player.playedAt.text}',
      y: height / 2,
      valign: 'middle',
      size: at.dateSize,
      weight: 700,
      colour: at.colour,
      extra: { textEdge: 'cap' },
    }),
    optional: true,
  };
  return {
    ...centredRow(
      `${id}-line`,
      { width, height, room: width, gap: 18, align },
      align === 'end' ? [date, mods] : [mods, date],
    ),
    ...(at.x === undefined ? {} : { x: at.x }),
    y: at.y,
  };
}

/** The global rank and the country of a player, or the day of the play where the website gives neither. */
export function rankOrDay(
  context: PartContext,
  at: {
    readonly size: number;
    readonly room: number;
    readonly align: 'center' | 'start';
    readonly colour: string;
    /** The least the code of the country is written at. */
    readonly least?: number;
  },
): StyleNode {
  const { tokens } = context;
  const { size, room } = at;
  const height = Math.round(size * 1.4);
  const known = 'player.globalRank.text != null or player.country.text != null';
  const word = (id: string, text: string, visible: string): StyleNode =>
    cardText(context, {
      id,
      visible,
      text,
      y: height / 2,
      valign: 'middle',
      size,
      weight: 800,
      colour: at.colour,
      font: 'numbers',
      extra: { textEdge: 'cap' },
    });
  const flag = flagUnit({
    frame: FLAG_FRAMES[tokens.id],
    height: Math.round(size * 0.85),
    scale: 2,
    of: 'player',
    accent: ACCENT,
    visible: flagShown('player'),
  });
  const codeSize = Math.max(at.least ?? 0, Math.round(size * 0.72));
  const code = label(context, {
    id: 'country',
    value: 'player.country.text',
    size: codeSize,
    weight: 800,
    fill: tokens.inks.country.fill,
    ink: tokens.inks.country.ink,
    // A look with brackets writes a small label at a size of its own.
    ...(at.least !== undefined && tokens.label.kind === 'bracket'
      ? { brackets: { ...tokens.label.small, size: codeSize } }
      : {}),
  });
  const row = { height, room, gap: Math.round(size * 0.45) };
  const children = [
    word('rank', '{player.globalRank.text}', 'player.globalRank.text != null'),
    { ...flag.node, y: (height - flag.height) / 2 },
    {
      ...code,
      visible: `player.country.text != null and (${codeShown('player')})`,
      y: (height - Math.round(codeSize * 1.4)) / 2,
    },
    word(
      'played',
      'played {player.playedAt.text}',
      `not (${known}) and player.playedAt.text != null`,
    ),
  ];
  return at.align === 'center'
    ? centredRow('standing', { width: room, ...row }, children)
    : fittedRow('standing', { ...row, origin: 0 }, children);
}

/**
 * What a play has of a row of the table: bright and heavy where it is the better, or level. One
 * that failed has it drawn weaker, in the quiet colour or at part of its strength and never both.
 */
export function rowValue(
  context: PartContext,
  row: ComparedRow,
  side: Side,
  at: {
    readonly y: number;
    readonly size: number;
    readonly align: 'start' | 'center' | 'end';
    readonly counting: Timing;
    readonly look: ValueLook;
    /** The look's mark under the better value, which comes in by this timing. */
    readonly marked?: Timing;
  },
): StyleNode {
  const { tests, motions } = context;
  const id = `${side}-${row.id}`;
  // Two plays that failed have no better one.
  const quiet = tests.use(`(${row.better(otherSide(side))}) or (${BOTH_FAILED})`);
  const value = row.text(side);
  const { look, marked } = at;
  const template = `{${value} == null ? '—' : countUp(${value}, ${motions.progress(at.counting)})}`;
  const reach = Math.round(at.size * 0.8);
  const ink =
    look.best === undefined
      ? 'theme.text'
      : `${tests.use(`(${row.better(side)}) and not (${BOTH_FAILED})`)} ? ${look.best} : theme.text`;
  return {
    type: 'group',
    id: `${id}-value`,
    hug: true,
    children: [
      { ...strut(`${id}-strut`, 1, 2 * reach), y: at.y - reach },
      cardText(context, {
        id,
        text: template,
        y: baselineOf(at.y, at.size),
        ...(at.align === 'center' ? { align: 'center' as const } : {}),
        valign: 'baseline',
        size: at.size,
        weight: look.strong,
        colour: `${quiet} ? theme.muted : ${ink}`,
        font: 'numbers',
        flat: true,
        extra: {
          weight: `${quiet} ? ${look.weak} : ${look.strong}`,
          opacity: `${playFailed(side)} and not (${quiet}) ? ${STOPPED_ROW} : 1`,
        },
      }),
      ...(marked === undefined
        ? []
        : look.mark(context, {
            id: `${id}-better`,
            side,
            template,
            middle: at.y,
            reach,
            size: at.size,
            align: at.align,
            visible: tests.use(`(${row.better(side)}) and not (${BOTH_FAILED})`),
            opacity: `${motions.progress(marked)} * (${playFailed(side)} ? ${STOPPED_ROW} : 1)`,
          })),
    ],
  };
}

export function rowLabel(
  context: PartContext,
  row: ComparedRow,
  at: {
    readonly x?: number;
    readonly y: number;
    readonly size: number;
    readonly room: number;
    readonly weight: number;
    readonly spacing?: number;
    /** The ink of a label in a colour, which then stands on a chip of the colour. */
    readonly chip?: string | undefined;
  },
): StyleNode {
  const chip = at.chip !== undefined && row.colour !== LABEL ? at.chip : undefined;
  return cardText(context, {
    id: `${row.id}-label`,
    text: row.label,
    ...(at.x === undefined ? {} : { x: at.x }),
    y: baselineOf(at.y, at.size),
    align: 'center',
    valign: 'baseline',
    size: at.size,
    weight: at.weight,
    colour: chip ?? row.colour,
    caption: true,
    evenFit: at.room,
    flat: true,
    extra: {
      ...(at.spacing === undefined ? {} : { letterSpacing: at.spacing * at.size }),
      ...(chip === undefined
        ? {}
        : {
            plate: {
              fill: row.colour,
              radius: 0,
              padding: [12, 0],
              height: Math.round(at.size * 1.36),
            },
          }),
    },
  });
}

/** A group of a part's nodes with their entrance. */
export const entering = (
  id: string,
  place: Parameters<typeof placed>[1],
  motion: Record<string, unknown>,
  children: readonly StyleNode[],
): StyleNode => placed(id, place, children, { motion });
