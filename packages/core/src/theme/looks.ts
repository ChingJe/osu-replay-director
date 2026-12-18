/**
 * The built-in looks, in the order they are listed: the one list every other list of looks is
 * made from or checked against (`looks-complete.test.ts`). A look is a built-in theme, a set of
 * HUD styles, three cards, a thumbnail and a built-in layout preset, all named by its id.
 */

export const LOOK_IDS = ['arc', 'block', 'hairline', 'arcade', 'riso', 'visor', 'facet'] as const;
export type LookId = (typeof LOOK_IDS)[number];
