/**
 * The mods of a play as a row of chips, each in the colour of its kind, and the colours the
 * kinds have (the top plays' rows write a mod in its colour too).
 */

import { STYLE_PACK_LIMITS } from '../../../limits.ts';
import type { StyleNode } from '../../../types.ts';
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
}

/** What a chip takes up of a row, as a share of the text's size, for the size that fits many. */
const CHIP_SHARE = 2.7;
/** The least size the text of a chip gets (18.27.1's smallest text), and so how many chips are drawn. */
const LEAST_SIZE = 17;

/**
 * The chips of `play.modBadges` (`NM` for a play with none), in a row of `spec.width`. A play
 * with so many mods that the row would be wider than that gets smaller chips, so that the row
 * stays within its width, down to the least size; the chips that would not fit then are left
 * out. The row cannot measure its chips, so the estimate takes a chip as wide as two capitals
 * and the padding: the acronyms of the mods are two (rarely three) capitals and digits, so the
 * row may be a little wider than its width in no case but one with unusually wide letters.
 */
export function modChips(context: PartContext, spec: ModChipsSpec): StyleNode {
  const style = context.tokens.mod;
  switch (style.kind) {
    case 'chip': {
      const rowHeight = Math.round(spec.size * 1.4);
      const size = context.tests.use(
        `max(${LEAST_SIZE}, min(${num(spec.size)}, ${num(spec.width)} / (${CHIP_SHARE} * length(play.modBadges))))`,
      );
      // At the least size this many chips fit; a play with more shows the first ones.
      const fitting = Math.floor(spec.width / (CHIP_SHARE * LEAST_SIZE));
      const side = `${size} * 0.4`;
      return {
        type: 'repeat',
        id: spec.id,
        each: 'play.modBadges',
        max: STYLE_PACK_LIMITS.mods,
        x: 0,
        y: 0,
        width: spec.width,
        height: rowHeight,
        layout: { direction: 'row', gap: Math.round(spec.size * 0.15), align: spec.align },
        item: {
          type: 'group',
          id: `${spec.id}-chip`,
          visible: `index < ${fitting}`,
          y: `(${rowHeight} - ${size} * 1.4) / 2`,
          hug: true,
          padding: [0, side, 0, side],
          children: [
            {
              type: 'rect',
              id: `${spec.id}-plate`,
              width: '100%',
              height: '100%',
              radius: cornerRadius(context.tokens, style.radiusCap),
              fill: modColour('item.acronym'),
            },
            strut(`${spec.id}-strut`, 0, `${size} * 1.4`),
            cardText(context, {
              id: `${spec.id}-text`,
              text: '{item.acronym}',
              x: 0,
              y: `${size} * 0.7`,
              valign: 'middle',
              size,
              weight: 900,
              colour: CHIP_INK,
              font: 'body',
              flat: true,
            }),
          ],
        },
      };
    }
    default:
      return unhandled('mods', style.kind);
  }
}
