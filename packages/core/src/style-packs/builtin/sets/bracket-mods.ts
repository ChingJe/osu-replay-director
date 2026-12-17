/**
 * The marks of the mods element of a bracket set (`ModsBracket`): each mod's acronym in corner
 * brackets, in the colour of the mod's kind, and the badge of a mod the skin has no icon for.
 */

import type { StyleNode } from '../../types.ts';
import { brackets } from '../bracket-draw.ts';
import type { ModBadgeLook } from './mod-icons.ts';
import { setText } from './tokens.ts';
import type { ModsBracket } from './mods-tokens.ts';
import type { SetTokens } from './token-types.ts';

/** The colour of a mod's kind, as an expression of the mod's acronym `acronym`. */
export function modColour(shape: ModsBracket, acronym: string): string {
  const listed = shape.kinds.flatMap(({ mods, colour }) =>
    mods.map((mod) => `'${mod}', ${colour}`),
  );
  return `match(${acronym}, 'NM', ${shape.neutral}, ${listed.join(', ')}, ${shape.other})`;
}

/** How wide a mark is: its letters and the room at either side. */
export function bracketWidth(tokens: SetTokens, shape: ModsBracket): string {
  const letters = Math.round(tokens.mods.size * shape.letterWidth * 100) / 100;
  return `${letters} * length(item.acronym) + ${2 * shape.side}`;
}

/** The mark of one mod: a strut as wide as the mark and the gap before it, the brackets and the letters. */
export function bracketMark(tokens: SetTokens, shape: ModsBracket, suffix: string): StyleNode {
  const before = `(index > 0 ? ${shape.gap} : 0)`;
  const colour = modColour(shape, 'item.acronym');
  return {
    type: 'group',
    id: `mod${suffix}`,
    hug: true,
    children: [
      {
        type: 'rect',
        id: `mod-strut${suffix}`,
        x: 0,
        y: 0,
        width: `${bracketWidth(tokens, shape)} + ${before}`,
        height: 40,
      },
      brackets(`mod-frame${suffix}`, {
        x: `index > 0 ? ${shape.gap} : 0`,
        y: shape.top,
        width: bracketWidth(tokens, shape),
        height: shape.height,
        arm: shape.arm,
        stroke: 2,
        colour,
      }),
      setText(tokens, {
        id: `mod-text${suffix}`,
        text: '{item.acronym}',
        x: `${before} + ${shape.side}`,
        y: 20,
        size: tokens.mods.size,
        weight: tokens.mods.weight,
        colour,
        letterSpacing: 0,
      }),
    ],
  };
}

/** What a mod the skin has no icon for is: its acronym in brackets, in the colour of its kind. */
export function bracketBadge(tokens: SetTokens, shape: ModsBracket, height: number): ModBadgeLook {
  const colour = modColour(shape, 'item.acronym');
  return {
    plate: ({ id, width }) =>
      brackets(id, { width, height, arm: shape.badgeArm, stroke: 2, colour }),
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
