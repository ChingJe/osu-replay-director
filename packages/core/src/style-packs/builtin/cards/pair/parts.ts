/** The parts of the cards of two plays that stand on their own, without a plate. */

import { PP_ONLY, SCORED, leads } from '../../sets/pair/compare-vars.ts';
import type { Side } from '../../sets/pair/compare-vars.ts';
import { FLAG_FRAMES, codeShown, flagShown, flagUnit } from '../../flag-draw.ts';
import { CLEAR, ONE_LINE_FLOOR, SECONDARY_TEXT, onChip, starPoints } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { ACCENT, cornerRadius, inkOn, lengthOf, num, present } from '../expr.ts';
import type { Timing } from '../motion.ts';
import { cardText, label, linesHeight, modChips, placed, strut } from '../parts/index.ts';
import type { CardTextSpec, PartContext } from '../parts/index.ts';
import { gradeDisc, gradeLetter } from '../vertical/results-parts.ts';
import { cutFloor } from '../vertical/drawing.ts';
import { APART, BOTH_FAILED, countedDifference, LEVEL, otherSide, playFailed } from './compared.ts';
import type { ComparedRow } from './compared.ts';

/** How strong the pp or score of a play that failed is, and its row in the table: they stopped. */
const STOPPED = 0.55;
const STOPPED_ROW = 0.6;

/** Half the height of a capital, as a share of the size of its text. */
const HALF_CAPITAL = 0.355;

const baselineOf = (middle: number, size: number): number =>
  Math.round(middle + size * HALF_CAPITAL);

/** The rating on a chip in the colour of the stars. */
export function starChip(context: PartContext, height: number): StyleNode {
  const size = Math.round(height * 0.66);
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
        fill: 'beatmap.stars.colour',
      },
      strut('stars-strut', 1, height),
      {
        type: 'polygon',
        id: 'stars-star',
        x: Math.round(height * 0.55),
        y: height / 2,
        points: starPoints(height * 0.27),
        fill: 'beatmap.stars.textColour',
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
          colour: 'beatmap.stars.textColour',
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
    /** The least the line under the title is written at, px; it is drawn smaller as a whole down to that. */
    readonly least?: number;
  },
): StyleNode {
  const { width, size, room, chip, lineRoom } = at;
  const small = Math.round(size * 0.6);
  const gap = 18;
  const whole = at.least !== undefined;
  const { minShrink } = whole ? { minShrink: 1 } : cutFloor(small);
  const written = at.least === undefined ? lineRoom : (lineRoom * small) / at.least;
  const stars = `${num(chip)} + ${lengthOf('beatmap.stars.text')} * ${num(chip * 0.44)}`;
  const { mapperBelow, version } = creditRooms(context, {
    room: `${num(written - gap)} - (${stars})`,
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
      colour: SECONDARY_TEXT,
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
            wrapped: { floor: ONE_LINE_FLOOR, maxHeight: linesHeight(size, 2, ONE_LINE_FLOOR) },
          }),
        ],
      },
      centredRow('song-line', { width, height: chip, room: lineRoom, gap }, [
        word('version', '[{beatmap.version.text}]', present('beatmap.version.text'), chip / 2, {
          cut: version,
          extra: { minShrink },
        }),
        starChip(context, chip),
        mapper('mapper', `not (${mapperBelow})`, chip / 2),
      ]),
      {
        ...centredRow('mapper-line', { width, height: under, room: lineRoom, gap: 0 }, [
          mapper('mapper-below', mapperBelow, under / 2),
        ]),
        visible: mapperBelow,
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
function shadowOf(node: StyleNode, colour: (own: string) => string): Partial<StyleNode> {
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
  },
): StyleNode {
  const { id = 'name', size, room, align = 'start' } = at;
  const written = (own: string, player: string): StyleNode =>
    cardText(context, {
      id: own,
      text: `{${player}.name}`,
      ...(align === 'start' ? {} : { align: align === 'end' ? 'right' : 'center' }),
      valign: 'middle',
      size,
      weight: 800,
      colour: 'theme.text',
      font: 'display',
      extra: { textEdge: 'cap' },
    });
  const other = written(`${id}-other`, `${otherSide(side)}.player`);
  const fitted: StyleNode = {
    type: 'group',
    id: `${id}-fit`,
    hug: true,
    fitWidth: room,
    origin: [{ start: 0, center: '50%', end: '100%' }[align], '50%'],
    children: [
      written(id, 'player'),
      // Not seen: it makes the group as wide as the longer name, so both are drawn at one size.
      { ...other, colour: CLEAR, ...shadowOf(other, () => CLEAR) },
    ],
  };
  return {
    type: 'group',
    id: `${id}-at`,
    ...(at.x === undefined ? {} : { x: at.x }),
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
      colour: SECONDARY_TEXT,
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
      colour: SECONDARY_TEXT,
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

/** The grade on the beatmap's picture in a ring: the accent's for the play that leads. */
export function ringedGrade(context: PartContext, side: Side, size: number): StyleNode[] {
  const line = 12;
  const quiet = 'mix(theme.surfaceSolid, theme.text, 0.3)';
  const failed = 'mix(theme.surfaceSolid, theme.judgement.miss, 0.5)';
  return [
    gradeDisc(line, size / 2 - line),
    {
      type: 'ellipse',
      id: 'grade-ring',
      width: size,
      height: size,
      stroke: {
        width: line,
        colour: `${playFailed(side)} ? ${failed} : ${leads(side)} ? ${ACCENT} : ${quiet}`,
        align: 'inside',
      },
    },
    gradeLetter(context, {
      x: size / 2,
      y: size / 2,
      size: Math.round(size * 0.58),
      ssSize: Math.round(size * 0.43),
    }),
  ];
}

/** The pp or the score of a side, on a block of the accent for the play that leads. */
export function figureBlock(
  context: PartContext,
  side: Side,
  at: {
    readonly width: number;
    readonly height: number;
    /** An expression of the size of the figure while it stands alone in the block. */
    readonly size: string;
    readonly smallSize: number;
    readonly counting: Timing;
    /** The difference is written here too: beside the figure, or under it beside the pp. */
    readonly withDifference?: true;
  },
): StyleNode[] {
  const { width, height, smallSize } = at;
  const { tests, motions, tokens } = context;
  const out = playFailed(side);
  const figure = `var(--${side}Figure)`;
  const size = tests.named(
    'size',
    `${out} ? ${num(height * 0.54)} : ${SCORED} ? ${num(height * 0.52)} : ${at.size}`,
  );
  const middle = `(${out} ? ${num(height * 0.34)} : ${SCORED} ? ${num(height * 0.31)} : ${num(height / 2 + 2)})`;
  const baseline = `${middle} + ${size} * ${HALF_CAPITAL}`;
  const plate = leads(side);
  const ink = `${plate} ? ${inkOn(ACCENT)} : theme.text`;
  const soft = `${plate} ? ${inkOn(ACCENT)} : ${SECONDARY_TEXT}`;
  const text = (spec: Omit<CardTextSpec, 'valign'>): StyleNode => {
    const node = cardText(context, { ...spec, valign: 'baseline' });
    return {
      ...node,
      onChip: plate,
      ...shadowOf(node, (colour) => `${plate} ? ${CLEAR} : ${colour}`),
    };
  };
  const stopped = `${out} ? ${STOPPED} : 1`;
  const ownDifference = side === 'left' ? leads(side) : `(${leads(side)} or ${LEVEL})`;
  const counted =
    at.withDifference === true
      ? countedDifference(tests, motions.progress(at.counting))
      : undefined;
  const difference = (id: string, when: string, y: number | string, big: string): StyleNode[] =>
    counted === undefined
      ? []
      : [
          text({
            id,
            visible: `${APART} and ${when} and ${ownDifference}`,
            text: counted.text,
            y,
            size: big,
            weight: 900,
            colour: ink,
            font: 'numbers',
            extra: { opacity: counted.opacity },
          }),
        ];
  const room = width - 36;
  const small = { y: Math.round(height * 0.8 + smallSize * HALF_CAPITAL), size: smallSize };
  return [
    {
      type: 'rect',
      id: 'figure-plate',
      visible: plate,
      width,
      height,
      radius: cornerRadius(tokens),
      fill: ACCENT,
    },
    centredRow('figure-row', { width, height, room, gap: 8 }, [
      text({
        id: 'figure',
        text: `{${figure} == null ? '—' : countUp(thousands(${figure}), ${motions.progress(at.counting)})}`,
        y: baseline,
        size,
        weight: 900,
        colour: ink,
        font: 'numbers',
        extra: { opacity: stopped },
      }),
      text({
        id: 'figure-unit',
        visible: `${PP_ONLY} and ${figure} != null`,
        text: 'pp',
        y: baseline,
        size: `max(${smallSize}, ${size} * 0.42)`,
        weight: 800,
        colour: soft,
        font: 'numbers',
        extra: { opacity: stopped },
      }),
      ...difference('figure-lead', PP_ONLY, baseline, `max(${smallSize}, ${size} * 0.46)`).map(
        (node): StyleNode => ({
          type: 'group',
          id: 'figure-lead-at',
          visible: String(node.visible),
          hug: true,
          padding: [0, 0, 0, 14],
          children: [node],
        }),
      ),
    ]),
    centredRow('under-figure', { width, height, room, gap: 26 }, [
      text({
        id: 'failed',
        visible: out,
        text: `Failed {${side}.play.failedAt.text}`,
        ...small,
        weight: 800,
        colour: 'theme.judgement.miss',
      }),
      text({
        id: 'figure-pp',
        visible: `${SCORED} and not (${out}) and ${side}.pp != null`,
        text: `{thousands(round(${side}.pp))}pp`,
        ...small,
        weight: 800,
        colour: soft,
        font: 'numbers',
      }),
      ...difference('score-lead', SCORED, small.y, String(smallSize + 2)),
    ]),
  ];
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
    /** A line of the accent under the better value, this far below its middle. */
    readonly line?: { readonly y: number; readonly height: number; readonly enter: Timing };
  },
): StyleNode {
  const { tests, motions } = context;
  const id = `${side}-${row.id}`;
  // Two plays that failed have no better one.
  const quiet = tests.use(`(${row.better(otherSide(side))}) or (${BOTH_FAILED})`);
  const value = row.text(side);
  const { line } = at;
  const reach = Math.round(at.size * 0.8);
  return {
    type: 'group',
    id: `${id}-value`,
    hug: true,
    children: [
      { ...strut(`${id}-strut`, 1, 2 * reach), y: at.y - reach },
      cardText(context, {
        id,
        text: `{${value} == null ? '—' : countUp(${value}, ${motions.progress(at.counting)})}`,
        y: baselineOf(at.y, at.size),
        ...(at.align === 'center' ? { align: 'center' as const } : {}),
        valign: 'baseline',
        size: at.size,
        weight: 900,
        colour: `${quiet} ? theme.muted : theme.text`,
        font: 'numbers',
        flat: true,
        extra: {
          weight: `${quiet} ? 700 : 900`,
          opacity: `${playFailed(side)} and not (${quiet}) ? ${STOPPED_ROW} : 1`,
        },
      }),
      ...(line === undefined
        ? []
        : [
            {
              type: 'rect',
              id: `${id}-better`,
              visible: tests.use(`(${row.better(side)}) and not (${BOTH_FAILED})`),
              // Measured from the box that the strut opens.
              y: reach + line.y,
              width: '100%',
              height: line.height,
              fill: ACCENT,
              opacity: `${motions.progress(line.enter)} * (${playFailed(side)} ? ${STOPPED_ROW} : 1)`,
            } satisfies StyleNode,
          ]),
    ],
  };
}

export function rowLabel(
  context: PartContext,
  row: ComparedRow,
  at: { readonly x?: number; readonly y: number; readonly size: number; readonly room: number },
): StyleNode {
  return cardText(context, {
    id: `${row.id}-label`,
    text: row.label,
    ...(at.x === undefined ? {} : { x: at.x }),
    y: baselineOf(at.y, at.size),
    align: 'center',
    valign: 'baseline',
    size: at.size,
    weight: 800,
    colour: row.colour,
    caption: true,
    evenFit: at.room,
    flat: true,
  });
}

/** A group of a part's nodes with their entrance. */
export const entering = (
  id: string,
  place: Parameters<typeof placed>[1],
  motion: Record<string, unknown>,
  children: readonly StyleNode[],
): StyleNode => placed(id, place, children, { motion });
