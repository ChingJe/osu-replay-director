/**
 * The built-in looks, in the order they are listed: the one list every other list of looks is
 * made from or checked against (`looks-complete.test.ts`). A look is a built-in theme, a set of
 * HUD styles, three cards, a thumbnail and a built-in layout preset, all named by its id.
 */

export const LOOK_IDS = ['arc', 'block', 'hairline', 'arcade', 'riso', 'visor', 'facet'] as const;
export type LookId = (typeof LOOK_IDS)[number];

/**
 * The names of the optional styles a look's set may have beside its own: a style of a set is named
 * by the look's id alone (`builtin:combo.arc`) or followed by one of these (`builtin:combo.arc-track`).
 */
export const LOOK_STYLE_VARIANTS = ['track', 'chase', 'badge', 'histogram', 'vertical'] as const;
export type LookStyleVariant = (typeof LOOK_STYLE_VARIANTS)[number];
