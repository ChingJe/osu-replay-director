/**
 * The marks of the mods element of a bracket set (`ModsBracket`): each mod's acronym in corner
 * brackets, in the colour of the mod's kind, and the badge of a mod the skin has no icon for.
 */

import type { StyleNode } from '../../types.ts';
import { brackets, cornerBrackets } from '../bracket-draw.ts';
import type { ModBadgeLook } from './mod-icons.ts';
import { SET_BOXES } from './geometry.ts';
import { setText, shadowWidth } from './tokens.ts';
import type { ModsBracket } from './mods-tokens.ts';
import type { SetTokens } from './token-types.ts';

const HEIGHT = SET_BOXES.mods.height;

/** The colour of a mod's kind, as an expression of the mod's acronym `acronym`. */
export function modColour(
  shape: Pick<ModsBracket, 'kinds' | 'neutral' | 'other'>,
  acronym: string,
): string {
  const listed = shape.kinds.flatMap(({ mods, colour }) =>
    mods.map((mod) => `'${mod}', ${colour}`),
  );
  return `match(${acronym}, 'NM', ${shape.neutral}, ${listed.join(', ')}, ${shape.other})`;
}

/**
 * The mark of one mod: a strut as high as the row and as wide as the gap before the mark, then
 * the letters in a group that hugs them with the room at either side, the brackets placed on the
 * group's box, so that they stand round the letters as measured in any font.
 */
export function bracketMark(tokens: SetTokens, shape: ModsBracket, suffix: string): StyleNode {
  const before = `(index > 0 ? ${shape.gap} : 0)`;
  const colour = modColour(shape, 'item.acronym');
  return {
    type: 'group',
    id: `mod${suffix}`,
    hug: true,
    children: [
      { type: 'rect', id: `mod-strut${suffix}`, x: 0, y: 0, width: before, height: HEIGHT },
      {
        type: 'group',
        id: `mod-frame${suffix}`,
        x: before,
        y: shape.top,
        hug: true,
        // A text is measured with its shadow's distance added to its width: the room after it is
        // that much less, so the brackets are as far from the last letter as from the first.
        padding: [0, Math.max(0, shape.side - shadowWidth(tokens)), 0, 0],
        children: [
          {
            type: 'rect',
            id: `mod-box${suffix}`,
            x: 0,
            y: 0,
            width: 0,
            height: shape.height,
          },
          setText(tokens, {
            id: `mod-text${suffix}`,
            text: '{item.acronym}',
            x: shape.side,
            y: HEIGHT / 2 - shape.top,
            size: tokens.mods.size,
            weight: tokens.mods.weight,
            colour,
            letterSpacing: 0,
          }),
          ...cornerBrackets(`mod-frame${suffix}`, { arm: shape.arm, stroke: shape.stroke, colour }),
        ],
      },
    ],
  };
}

/** What a mod the skin has no icon for is: its acronym in brackets, in the colour of its kind. */
export function bracketBadge(tokens: SetTokens, shape: ModsBracket, height: number): ModBadgeLook {
  const colour = modColour(shape, 'item.acronym');
  return {
    plate: ({ id, width }) =>
      brackets(id, { width, height, arm: shape.badgeArm, stroke: shape.stroke, colour }),
    text: (spec) =>
      setText(tokens, {
        ...spec,
        align: 'center',
        size: tokens.mods.size,
        weight: tokens.mods.weight,
        shrink: 'both',
        colour,
      }),
  };
}
