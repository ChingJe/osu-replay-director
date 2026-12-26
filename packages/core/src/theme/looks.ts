/**
 * The built-in looks, in the order they are listed: the one list every other list of looks is made
 * from or checked against (`looks-complete.test.ts`). A look's parts are named by its id.
 */

export const LOOK_IDS = ['arc', 'block', 'hairline', 'arcade', 'riso', 'visor', 'facet'] as const;
export type LookId = (typeof LOOK_IDS)[number];

// A released theme keeps its values, so a look that changes its colours gets a theme of a new id.
const LATER_THEMES = { riso: 'riso-2' } as const satisfies Partial<Record<LookId, string>>;

export type LookThemeId = LookId | (typeof LATER_THEMES)[keyof typeof LATER_THEMES];

/** The id of the built-in theme that the styles of the look `look` come with. */
export function themeIdOfLook(look: LookId): LookThemeId {
  return (LATER_THEMES as Partial<Record<LookId, LookThemeId>>)[look] ?? look;
}

/**
 * The names of the optional styles a look's set may have beside its own: a style of a set is named
 * by the look's id alone (`builtin:combo.arc`) or followed by one of these (`builtin:combo.arc-track`).
 */
export const LOOK_STYLE_VARIANTS = [
  'track',
  'chase',
  'badge',
  'histogram',
  'vertical',
  'pair',
  'pair-vertical',
] as const;
export type LookStyleVariant = (typeof LOOK_STYLE_VARIANTS)[number];
