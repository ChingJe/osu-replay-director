/**
 * The mods of a play as a row of chips, each in the colour of its kind, and the colours the
 * kinds have (the top plays' rows write a mod in its colour too).
 */

import { onChip } from '../../shared.ts';
import { STYLE_PACK_LIMITS } from '../../../../styles/style-pack-limits.ts';
import type { StyleNode } from '../../../types.ts';
import { cornerBrackets } from '../../bracket-draw.ts';
import type { BracketLine } from '../../bracket-draw.ts';
import { inkRect } from '../../paper-draw.ts';
import { cornerRadius, num } from '../expr.ts';
import { cardText, strut, unhandled } from './common.ts';
import type { PartContext } from './common.ts';

/** The colour of the mods of each kind, and of one that has no kind. */
const MOD_COLOURS: readonly (readonly [readonly string[], string])[] = [
  [['HD', 'FL', 'FI', 'BL'], '#ffd36e'],
  [['HR', 'SD', 'PF'], '#ff7a6e'],
  [['DT', 'NC', 'DA'], '#c79cff'],
  [['EZ', 'NF', 'HT', 'DC'], '#8fe3a5'],
  [['RX', 'AP', 'AT', 'SO', 'CN'], '#7cc4ff'],
];
const NO_MOD_COLOUR = '#8d93a0';
const OTHER_MOD_COLOUR = '#b4bccb';
/** The ink on a chip. */
const CHIP_INK = '#141414';

/** The expression of the colour of the mod whose acronym `acronym` (an expression) is. */
export function modColour(acronym: string): string {
  const pairs = MOD_COLOURS.flatMap(([acronyms, colour]) =>
    acronyms.map((name) => `'${name}', ${colour}`),
  );
  return `match(${acronym}, 'NM', ${NO_MOD_COLOUR}, ${pairs.join(', ')}, ${OTHER_MOD_COLOUR})`;
}

export interface ModChipsSpec {
  readonly id: string;
  /** The size of the text; a chip is 1.4 times as high. */
  readonly size: number;
  /** The row's width and which end of it the chips stand at. */
  readonly width: number;
  readonly align: 'start' | 'center' | 'end';
  /**
   * A colour expression to fill the outlined chips with, for a row set over a line or a picture
   * that would otherwise show through them. The other kinds of chip are filled already.
   */
  readonly backing?: string;
  /**
   * The plain chips are drawn smaller as a whole when they come out wider than the estimate of
   * `modChipsWidth` (a little more, `CHIPS_SLACK`), so a name given the room that is left of it
   * is never reached.
   */
  readonly fitsWidth?: boolean;
  /** The row is as wide as its icons, for one that others follow in a row. */
  readonly hugs?: true;
  /** Brackets of this line instead of the look's. */
  readonly brackets?: BracketLine;
}

/** What a chip takes up of a row, as a share of the text's size, for the size that fits many. */
const CHIP_SHARE = 2.7;
/** The least size the text of a chip gets (18.27.1's smallest text), and so how many chips are drawn. */
const LEAST_SIZE = 17;

/** The width of a row of `play.modBadges`, as an expression: each chip `CHIP_SHARE` times the size, at most the row's width. */
function badgesWidth(spec: { readonly size: number; readonly width: number }): string {
  return `min(${num(spec.width)}, max(1, length(play.modBadges)) * ${num(CHIP_SHARE * spec.size)})`;
}

/**
 * How wide the row of `modChips` is estimated to be, as an expression: each chip takes
 * `CHIP_SHARE` times the size, at most the row's width (the chips get smaller to stay within it).
 * A play with no mods shows one chip (`NM`); a row that is not drawn (`Show mods` off, or every
 * mod of the play hidden) takes no room.
 */
export function modChipsWidth(spec: { readonly size: number; readonly width: number }): string {
  return `(var(--showMods) and length(play.modBadges) > 0 ? ${badgesWidth(spec)} : 0)`;
}

/**
 * How much wider than the estimate of `modChipsWidth` a row of chips drawn with `fitsWidth` may come out: the
 * estimate takes a chip as wide as two capitals, and the real acronyms (three letters for `SV2`)
 * in the look's own fonts are within 4 % of it, as the widest two-letter ones are in Newsreader.
 */
export const CHIPS_SLACK = 1.04;

/** Where along a row the chips stand, as the share of its width a smaller row is drawn about. */
const ROW_ORIGIN: Readonly<Record<ModChipsSpec['align'], number | string>> = {
  start: 0,
  center: '50%',
  end: '100%',
};

/** How high a skin's icon is drawn in a row of chips, as a share of the chips' text size (64 for a text of 40). */
const ICON_SHARE = 1.6;

/**
 * The chips of `play.modBadges` (`NM` for a play with none), in a row of `spec.width`. A play
 * with so many mods that the row would be wider than that gets smaller chips, so that the row
 * stays within its width, down to the least size; the chips that would not fit then are left
 * out. The row cannot measure its chips, so the estimate takes a chip as wide as two capitals
 * and the padding: the acronyms of the mods are two (rarely three) capitals and digits, so the
 * row may be a little wider than its width in no case but one with unusually wide letters.
 */
export function modChips(context: PartContext, spec: ModChipsSpec): StyleNode[] {
  const style = context.tokens.mod;
  const rowHeight = Math.round(spec.size * 1.4);
  const size = context.tests.use(
    `max(${LEAST_SIZE}, min(${num(spec.size)}, ${num(spec.width)} / (${CHIP_SHARE} * max(1, length(play.modBadges)))))`,
  );
  // At the least size this many chips fit; a play with more shows the first ones.
  const fitting = Math.floor(spec.width / (CHIP_SHARE * LEAST_SIZE));
  const chipHeight = `${size} * 1.4`;
  const colour = modColour('item.acronym');
  /** The chip of one mod, its nodes named under `id` (a pack's node ids are unique). */
  const chipOf = (id: string): StyleNode => {
    const text = (ink: string, plate?: Record<string, unknown>): StyleNode =>
      cardText(context, {
        id: `${id}-text`,
        text: '{item.acronym}',
        x: 0,
        y: `${size} * 0.7`,
        valign: 'middle',
        size,
        weight: 900,
        colour: ink,
        font: 'body',
        flat: true,
        ...(plate === undefined ? {} : { extra: { plate } }),
      });
    const chip = (padding: string, children: StyleNode[]): StyleNode => ({
      type: 'group',
      id: `${id}-chip`,
      visible: `index < ${fitting}`,
      y: `(${rowHeight} - ${size} * 1.4) / 2`,
      hug: true,
      padding: [0, padding, 0, padding],
      children,
    });
    let item: StyleNode;
    switch (style.kind) {
      case 'chip':
      case 'paperChip':
        item = chip(`${size} * 0.4`, [
          ...(style.kind === 'paperChip'
            ? [
                inkRect(
                  `${id}-ink`,
                  { width: '100%', height: '100%' },
                  style.secondInk,
                  style.off,
                  {},
                  'translate',
                ),
              ]
            : []),
          {
            type: 'rect',
            id: `${id}-plate`,
            width: '100%',
            height: '100%',
            radius: cornerRadius(context.tokens, style.radiusCap),
            fill: colour,
          },
          strut(`${id}-strut`, 0, chipHeight),
          onChip(text(CHIP_INK)),
        ]);
        break;
      case 'outline':
        // Only the colour of the kind: as an outline and as the text.
        item = chip(`${size} * 0.4`, [
          {
            type: 'rect',
            id: `${id}-plate`,
            width: '100%',
            height: '100%',
            ...(spec.backing === undefined ? {} : { fill: spec.backing }),
            stroke: { width: 1.5, colour, align: 'inside' },
          },
          strut(`${id}-strut`, 0, chipHeight),
          text(colour),
        ]);
        break;
      case 'bracket': {
        const { arm, stroke } = spec.brackets ?? style;
        item = chip(`${size} * 0.4`, [
          ...(spec.backing === undefined
            ? []
            : [
                {
                  type: 'rect',
                  id: `${id}-plate`,
                  width: '100%',
                  height: '100%',
                  fill: spec.backing,
                } as StyleNode,
              ]),
          strut(`${id}-strut`, 0, chipHeight),
          ...cornerBrackets(`${id}-br`, {
            arm,
            stroke,
            padLeft: `${size} * 0.4`,
            colour,
            height: chipHeight,
          }),
          text(colour),
        ]);
        break;
      }
      case 'slanted': {
        // A parallelogram: the text's own plate with a slant, drawn as one shape (a rectangle with a
        // triangle at each end leaves a seam where they meet).
        const lean = `${size} * 0.35`;
        item = chip(lean, [
          strut(`${id}-strut`, 0, chipHeight),
          onChip(
            text(CHIP_INK, {
              fill: colour,
              radius: 0,
              padding: [lean, 0],
              height: chipHeight,
              slant: lean,
            }),
          ),
        ]);
        break;
      }
      default:
        return unhandled('mods', style);
    }
    return item;
  };
  const each = 'play.modBadges';
  const row = (id: string, visible: string | undefined, content: StyleNode): StyleNode => ({
    type: 'repeat',
    id,
    ...(visible === undefined ? {} : { visible }),
    each,
    max: STYLE_PACK_LIMITS.mods,
    x: 0,
    y: 0,
    width: spec.width,
    height: rowHeight,
    layout: { direction: 'row', gap: Math.round(spec.size * 0.15), align: spec.align },
    item: content,
  });
  // The chips as ever; a play with no mod the skin has an icon for is drawn only by this. With
  // `fitsWidth`, chips that come out wider than the estimate says (letters wider than two capitals
  // of the look's font) are drawn smaller as a whole, towards the end of the row they stand at,
  // so that the row never takes more than its width.
  const chips: StyleNode =
    spec.fitsWidth === true
      ? {
          type: 'group',
          id: `${spec.id}-fit`,
          visible: 'play.hasModIcons != true',
          hug: true,
          fitWidth: `${badgesWidth(spec)} * ${CHIPS_SLACK}`,
          origin: [ROW_ORIGIN[spec.align], '50%'],
          children: [row(spec.id, undefined, chipOf(spec.id))],
        }
      : row(spec.id, 'play.hasModIcons != true', chipOf(spec.id));
  return [chips, iconRow(spec, { size, fitting, rowHeight, chip: chipOf(`${spec.id}-badge`) })];
}

/**
 * The row of `play.modBadges` when the card's skin has an icon for some of the mods: each mod is
 * its icon (`ICON_SHARE` times the text's size high, as wide as the picture) or, for a mod with
 * none (and `NM`), its chip as in the plain row. The row stands at the start, middle or end of
 * `spec.width` and is drawn smaller as a whole when it is wider than that; the size and the
 * number of mods drawn follow the plain row's rule.
 */
function iconRow(
  spec: ModChipsSpec,
  built: {
    readonly size: string;
    readonly fitting: number;
    readonly rowHeight: number;
    readonly chip: StyleNode;
  },
): StyleNode {
  const { size, fitting, rowHeight } = built;
  const high = `${size} * ${ICON_SHARE}`;
  const chip: StyleNode = { ...built.chip, visible: `item.icon == null and index < ${fitting}` };
  return {
    type: 'group',
    id: `${spec.id}-icons`,
    visible: 'play.hasModIcons',
    x: 0,
    y: 0,
    ...(spec.hugs === true ? { hug: true } : { width: spec.width }),
    height: rowHeight,
    layout: { direction: 'row', gap: 0, align: spec.align },
    children: [
      {
        type: 'group',
        id: `${spec.id}-icons-fit`,
        hug: true,
        y: `(${rowHeight} - ${high}) / 2`,
        fitWidth: spec.width,
        origin: ['50%', '50%'],
        children: [
          {
            type: 'repeat',
            id: `${spec.id}-icons-list`,
            each: 'play.modBadges',
            max: STYLE_PACK_LIMITS.mods,
            x: 0,
            y: 0,
            width: 0,
            height: high,
            layout: { direction: 'row', gap: Math.round(spec.size * 0.15) },
            item: {
              type: 'group',
              id: `${spec.id}-slot`,
              hug: true,
              children: [
                {
                  type: 'image',
                  id: `${spec.id}-icon`,
                  visible: `item.icon != null and index < ${fitting}`,
                  src: 'item.icon',
                  width: `${high} * item.icon.aspect`,
                  height: high,
                  fit: 'contain',
                },
                // The chip is `rowHeight` high in the plain row; here it is centred on the icons.
                { ...chip, y: `(${high} - ${size} * 1.4) / 2` },
              ],
            },
          },
        ],
      },
    ],
  };
}
