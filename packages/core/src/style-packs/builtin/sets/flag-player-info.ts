/** The flag in the player element's sets, in place of the country code: what shows when, and Arcade's tab. */

import type { StyleNode } from '../../types.ts';
import type { LookId } from '../../../theme/looks.ts';
import { FLAG_FRAMES, codeShown, flagEdge, flagShown, flagUnit } from '../flag-draw.ts';
import type { FlagUnit } from '../flag-draw.ts';
import { onChip } from '../shared.ts';
import { inkText, platePalette, setText, slantedPlate } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { PlayerRing } from './player-token-types.ts';

const HEIGHTS: Readonly<Record<LookId, number>> = Object.freeze({
  arc: 20,
  block: 20,
  hairline: 18,
  arcade: 20,
  riso: 19,
  visor: 18,
  facet: 19,
});

/** True where the element writes the country's code. */
export const CODE_ON = `var(--country) and player.country != null and (${codeShown('player')})`;

/** True where the element draws the country's flag. */
export const FLAG_ON = `var(--country) and ${flagShown('player')}`;

export function playerFlag(tokens: SetTokens): FlagUnit {
  return flagUnit({
    frame: FLAG_FRAMES[tokens.id],
    height: HEIGHTS[tokens.id],
    scale: 1,
    of: 'player',
    accent: 'theme.accent',
    ink: inkText(tokens),
    visible: FLAG_ON,
  });
}

/** The flag's unit, its middle at `middle`. */
export function flagAt(unit: FlagUnit, middle: number): StyleNode {
  return { ...unit.node, y: middle - unit.height / 2 };
}

/** `shown` px of room where the code is written, `room` px less the flag's unit where it is drawn. */
export function roomBeside(unit: FlagUnit, room: number, shown: number): string {
  return `${FLAG_ON} ? ${room} - (${unit.width}) : ${shown}`;
}

/** How wide the tab of Arcade's country rank is that the flag stands on, past the flag itself. */
const TAB_PAST = 15;
/** How wide the block of the flag and the rank is: longer than the rank's own. */
const TAB_BLOCK = 128;

/** Arcade's country rank with the flag: the flag on a dark slanted tab at the start of a longer block. */
export function ringFlagRank(
  tokens: SetTokens,
  shape: PlayerRing,
  spec: { readonly visible: string; readonly text: string },
): StyleNode {
  const { height, y, lean, size } = shape.rank;
  const flagHeight = HEIGHTS[tokens.id];
  const flagWidth = `${flagHeight} * player.flag.ratio`;
  const tab = `${flagWidth} + ${TAB_PAST}`;
  const at = { x: Math.round((lean + TAB_PAST) / 2) + 1, y: (height - flagHeight) / 2 };
  return {
    type: 'group',
    id: 'country-flag-rank',
    visible: spec.visible,
    x: 0,
    y: y - height / 2,
    width: TAB_BLOCK,
    height,
    children: [
      slantedPlate(tokens, {
        id: 'country-flag-rank-block',
        side: 'left',
        width: TAB_BLOCK,
        height,
        fill: 'theme.text',
        lean,
      }),
      {
        type: 'polygon',
        id: 'country-flag-tab',
        points: [
          [lean, 0],
          [`${flagWidth} + ${TAB_PAST + lean}`, 0],
          [tab, height],
          [0, height],
        ],
        fill: 'theme.surfaceSolid',
      },
      {
        type: 'polygon',
        id: 'country-flag-tab-edge',
        points: [
          [lean, 0],
          [lean + 3, 0],
          [3, height],
          [0, height],
        ],
        fill: 'theme.accent',
      },
      {
        type: 'image',
        id: 'flag',
        src: 'player.flag',
        ...at,
        width: flagWidth,
        height: flagHeight,
        fit: 'fill',
      },
      flagEdge('player', { id: 'flag-edge', ...at, height: flagHeight }, 'alpha(theme.muted, 0.6)'),
      onChip(
        setText(tokens, {
          id: 'country-flag-rank-text',
          text: spec.text,
          x: `(${tab} + ${4 + TAB_BLOCK - 3}) / 2`,
          y: height / 2 + 0.5,
          align: 'center',
          size,
          weight: 900,
          colour: platePalette(tokens).onLight,
          maxWidth: `${TAB_BLOCK - TAB_PAST - 16} - ${flagWidth}`,
          shrink: 'both',
          shadow: false,
        }),
      ),
    ],
  };
}
