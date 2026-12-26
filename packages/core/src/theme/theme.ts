/**
 * The component theme: how the video's own graphics look (the widgets, the scene cards, the
 * default text of thumbnails), as the viewers see it. It belongs to the video
 * and to layout presets, not to the application: the interface theme the user picks for the
 * program itself never changes a video.
 *
 * Colours are `#rrggbb` in lower case. Options of styles that take a colour store a
 * {@link ColourValue}: a fixed colour, or a role of the theme, so that changing the theme's
 * accent recolours every element that follows it.
 */

import {
  type Fields,
  HEX_COLOUR_OPACITY,
  boolean,
  copyData,
  hexColour,
  integer,
  number,
  object,
  oneOf,
  pattern,
} from '../field-checks.ts';
import { LOOK_IDS, themeIdOfLook } from './looks.ts';
import type { LookThemeId } from './looks.ts';

/** The fonts shipped with the application (SIL Open Font License); no others can be chosen. */
export const FONT_IDS = [
  'inter',
  'outfit',
  'saira-semi-condensed',
  'nunito',
  'newsreader',
  'jetbrains-mono',
] as const;
export type FontId = (typeof FONT_IDS)[number];

/**
 * The fonts of a theme by role: `display` for titles, `body` for labels and text, `numbers`
 * for scores and counters.
 */
export const FONT_ROLES = ['display', 'body', 'numbers'] as const;
export type FontRole = (typeof FONT_ROLES)[number];

/** The colours of a theme that options can follow. */
export const COLOUR_ROLES = ['accent', 'text', 'muted', 'surface'] as const;
export type ColourRole = (typeof COLOUR_ROLES)[number];

/** A colour option's value: a role of the theme, or a fixed `#rrggbb`. */
export type ColourValue = ColourRole | `#${string}`;

/** How things enter: the curve of their movement and fade. */
export const EASINGS = ['linear', 'out-cubic', 'out-back', 'out-elastic'] as const;
export type Easing = (typeof EASINGS)[number];

/** A plate (the box behind a widget or card): filled, only outlined, or none. */
export const PLATES = ['solid', 'outline', 'none'] as const;
export type Plate = (typeof PLATES)[number];

/**
 * The groups an outline is set for, by the theme colour the style draws the letters in; `others`
 * are the letters in any other colour.
 */
export const OUTLINE_GROUPS = ['text', 'accent', 'muted', 'others'] as const;
export type OutlineGroup = (typeof OUTLINE_GROUPS)[number];

export const OUTLINE_GROUP_NAMES: Readonly<Record<OutlineGroup, string>> = {
  text: 'Text',
  accent: 'Accent',
  muted: 'Muted',
  others: 'Others',
};

/** The shadow a theme sets on the letters, every part filled in. */
export interface ThemeShadow {
  /** 0–1. */
  readonly opacity: number;
  /** A share of the letter height, as `blur` is. */
  readonly distance: number;
  readonly blur: number;
  /** Degrees, 0 to the right, clockwise. */
  readonly angle: number;
  /** `#rrggbb`. */
  readonly colour: string;
}

/** What the parts of a set shadow are where a theme does not have them. */
export const THEME_SHADOW_DEFAULTS: Readonly<Omit<ThemeShadow, 'opacity'>> = Object.freeze({
  distance: 0.08,
  blur: 0.15,
  angle: 45,
  colour: '#000000',
});

/** What one group of letters has of its own; what is absent follows `outline` and `outlineColour`. */
export interface OutlineGroupStyle {
  width?: number;
  colour?: string;
}

export interface ComponentTheme {
  /**
   * The built-in theme it started from (`classic` and those that come with later styles); the
   * other fields are the complete values, so that a theme stays as it was when a built-in theme
   * changes.
   */
  baseId: string;
  /** Shared by the widgets, the scenes and the thumbnail. */
  accent: string;
  colours: {
    text: string;
    muted: string;
    /** The plates of widgets and cards, and their opacity (0–1). */
    surface: string;
    surfaceAlpha: number;
    border: string;
    borderAlpha: number;
    /** The colours of the judgements. */
    judgement: { great: string; ok: string; meh: string; miss: string };
  };
  fonts: Record<FontRole, FontId>;
  /** The plate behind widgets. */
  plate: Plate;
  card: {
    /** Corner radius, reference pixels (0–64). */
    radius: number;
    plate: Plate;
    /** Strength of the cards' shadow, 0–1. */
    shadow: number;
  };
  text: {
    /** Strength of the soft shadow of the Classic styles, 0–1. */
    shadow: number;
    /** Extra space between letters of labels, in ems (-0.1–0.5). */
    letterSpacing: number;
    uppercaseLabels: boolean;
    /** Width of the outline round the letters, a share of their height (0–0.12); absent: the style's own. */
    outline?: number;
    /** `#rrggbb`; absent: the surface colour, or black or white where that is too close to the text's. */
    outlineColour?: string;
    outlineGroups?: Partial<Record<OutlineGroup, OutlineGroupStyle>>;
    /** Strength of the shadow cast by the letters, 0–1; absent: each style's own shadow. */
    shadowOpacity?: number;
    /** A share of the letter height (0–0.25), as `shadowBlur` is (0–0.4). */
    shadowDistance?: number;
    shadowBlur?: number;
    /** Whole degrees from 0 to 359, 0 to the right, clockwise. */
    shadowAngle?: number;
    /** `#rrggbb`. */
    shadowColour?: string;
  };
  motion: {
    /** How long an element takes to enter, ms (0–3,000). */
    enterMs: number;
    /** Multiplies the delays between elements of a scene (0–2; 0: all at once). */
    stagger: number;
    easing: Easing;
  };
}

/**
 * The look the application had before themes: the accent of the widgets and cards (Sky), the
 * cards' dark glass, the design system's judgement colours, Outfit for titles and Inter for the
 * rest.
 */
export const CLASSIC_THEME: Readonly<ComponentTheme> = Object.freeze({
  baseId: 'classic',
  accent: '#7cc4ff',
  colours: Object.freeze({
    text: '#f3f5f9',
    muted: '#a9b1c2',
    surface: '#14171f',
    surfaceAlpha: 0.62,
    border: '#ffffff',
    borderAlpha: 0.1,
    judgement: Object.freeze({ great: '#62b8ff', ok: '#7fdc8a', meh: '#efc659', miss: '#ff6b78' }),
  }),
  fonts: Object.freeze({ display: 'outfit', body: 'inter', numbers: 'inter' }),
  plate: 'solid',
  card: Object.freeze({ radius: 32, plate: 'solid', shadow: 0.35 }),
  text: Object.freeze({ shadow: 0.35, letterSpacing: 0, uppercaseLabels: false }),
  motion: Object.freeze({ enterMs: 450, stagger: 1, easing: 'out-cubic' }),
}) as Readonly<ComponentTheme>;

/**
 * A flat, dense look for showcase overlays: near-black plates with a thin grey rule, neutral grey
 * text, a periwinkle accent used sparingly, Saira Semi Condensed for everything (titles, numbers,
 * text and labels, which are in spaced capitals like a broadcast's), and no shadows.
 */
export const DIRECTOR_THEME: Readonly<ComponentTheme> = Object.freeze({
  baseId: 'director',
  accent: '#8e9aff',
  colours: Object.freeze({
    text: '#ededf0',
    muted: '#93939d',
    surface: '#141416',
    surfaceAlpha: 0.86,
    border: '#2f2f35',
    borderAlpha: 1,
    judgement: CLASSIC_THEME.colours.judgement,
  }),
  fonts: Object.freeze({
    display: 'saira-semi-condensed',
    body: 'saira-semi-condensed',
    numbers: 'saira-semi-condensed',
  }),
  plate: 'solid',
  card: Object.freeze({ radius: 4, plate: 'solid', shadow: 0 }),
  text: Object.freeze({ shadow: 0, letterSpacing: 0.08, uppercaseLabels: true }),
  motion: CLASSIC_THEME.motion,
}) as Readonly<ComponentTheme>;

/**
 * The colours of the judgements in every set of styles. The sets share them so that a layout that
 * mixes the packs of two sets reads one way, and a set's own theme need not repeat them.
 */
const SET_JUDGEMENT: ComponentTheme['colours']['judgement'] = Object.freeze({
  great: '#62b8ff',
  ok: '#7fdc8a',
  meh: '#e8c23a',
  miss: '#ff6b6b',
});

/**
 * The theme of the Arc set of styles: near-black plates, a blue accent, Nunito for everything,
 * labels in spaced lower case, and no theme shadows (the set's own packs draw a short hard shadow
 * under their text).
 */
export const ARC_THEME: Readonly<ComponentTheme> = Object.freeze({
  baseId: 'arc',
  accent: '#4aa3df',
  colours: Object.freeze({
    text: '#f0f0f0',
    muted: '#9aa0a6',
    surface: '#16181b',
    surfaceAlpha: 0.92,
    border: DIRECTOR_THEME.colours.border,
    borderAlpha: DIRECTOR_THEME.colours.borderAlpha,
    judgement: SET_JUDGEMENT,
  }),
  fonts: Object.freeze({ display: 'nunito', body: 'nunito', numbers: 'nunito' }),
  plate: 'solid',
  card: Object.freeze({ radius: 4, plate: 'solid', shadow: 0 }),
  text: Object.freeze({ shadow: 0, letterSpacing: 0.06, uppercaseLabels: false }),
  motion: DIRECTOR_THEME.motion,
}) as Readonly<ComponentTheme>;

/**
 * The theme of the Block set of styles: square black blocks, a yellow accent, Saira Semi
 * Condensed for everything, labels in spaced capitals, no rounding and no theme shadows.
 */
export const BLOCK_THEME: Readonly<ComponentTheme> = Object.freeze({
  baseId: 'block',
  accent: '#ffd200',
  colours: Object.freeze({
    text: '#f4f4f0',
    muted: '#8d8d93',
    surface: '#0b0b0c',
    surfaceAlpha: 1,
    border: DIRECTOR_THEME.colours.border,
    borderAlpha: DIRECTOR_THEME.colours.borderAlpha,
    judgement: SET_JUDGEMENT,
  }),
  fonts: Object.freeze({
    display: 'saira-semi-condensed',
    body: 'saira-semi-condensed',
    numbers: 'saira-semi-condensed',
  }),
  plate: 'solid',
  card: Object.freeze({ radius: 0, plate: 'solid', shadow: 0 }),
  text: Object.freeze({ shadow: 0, letterSpacing: 0.12, uppercaseLabels: true }),
  motion: DIRECTOR_THEME.motion,
}) as Readonly<ComponentTheme>;

/**
 * The theme of the Hairline set of styles: no plates under the elements, a vermilion accent, a
 * serif (Newsreader) for names and ranks and Outfit for the rest, labels in widely spaced
 * capitals, no rounding and no theme shadows. The text colour is the set's ink: on a light
 * background it is set dark.
 */
export const HAIRLINE_THEME: Readonly<ComponentTheme> = Object.freeze({
  baseId: 'hairline',
  accent: '#ff4f1f',
  colours: Object.freeze({
    text: '#f2efe8',
    muted: '#a8a59f',
    surface: '#000000',
    surfaceAlpha: 0,
    border: DIRECTOR_THEME.colours.border,
    borderAlpha: DIRECTOR_THEME.colours.borderAlpha,
    judgement: SET_JUDGEMENT,
  }),
  fonts: Object.freeze({ display: 'newsreader', body: 'outfit', numbers: 'outfit' }),
  plate: 'none',
  card: Object.freeze({ radius: 0, plate: 'solid', shadow: 0 }),
  text: Object.freeze({ shadow: 0, letterSpacing: 0.2, uppercaseLabels: true }),
  motion: DIRECTOR_THEME.motion,
}) as Readonly<ComponentTheme>;

/**
 * The theme of the Arcade set of styles: slanted black plates, a lime accent, Nunito for
 * everything, labels in lightly spaced lower case, no rounding and no theme shadows (the set's own
 * packs draw a hard shadow under their text).
 */
export const ARCADE_THEME: Readonly<ComponentTheme> = Object.freeze({
  baseId: 'arcade',
  accent: '#c6f432',
  colours: Object.freeze({
    text: '#ffffff',
    muted: '#cfcfcf',
    surface: '#111111',
    surfaceAlpha: 1,
    border: DIRECTOR_THEME.colours.border,
    borderAlpha: DIRECTOR_THEME.colours.borderAlpha,
    judgement: SET_JUDGEMENT,
  }),
  fonts: Object.freeze({ display: 'nunito', body: 'nunito', numbers: 'nunito' }),
  plate: 'solid',
  card: Object.freeze({ radius: 0, plate: 'solid', shadow: 0 }),
  text: Object.freeze({ shadow: 0, letterSpacing: 0.04, uppercaseLabels: false }),
  motion: DIRECTOR_THEME.motion,
}) as Readonly<ComponentTheme>;

/** The first theme of Riso, on cream paper: kept for what was saved with it. */
const RISO_CREAM_THEME: Readonly<ComponentTheme> = Object.freeze({
  baseId: 'riso',
  accent: '#ff3d8b',
  colours: Object.freeze({
    text: '#1d1b18',
    muted: '#6f685e',
    surface: '#eee5d3',
    surfaceAlpha: 1,
    border: DIRECTOR_THEME.colours.border,
    borderAlpha: DIRECTOR_THEME.colours.borderAlpha,
    judgement: SET_JUDGEMENT,
  }),
  fonts: Object.freeze({ display: 'nunito', body: 'outfit', numbers: 'nunito' }),
  plate: 'solid',
  card: Object.freeze({ radius: 0, plate: 'solid', shadow: 0 }),
  text: Object.freeze({ shadow: 0, letterSpacing: 0.14, uppercaseLabels: true }),
  motion: DIRECTOR_THEME.motion,
}) as Readonly<ComponentTheme>;

/**
 * The theme of the Riso set of styles: paper plates in solid cool grey, black ink, a pink accent
 * with a second ink (blue) slipped beside it, Outfit for labels and names and Nunito for the
 * numbers, labels in spaced capitals, no rounding and no theme shadows.
 */
export const RISO_THEME: Readonly<ComponentTheme> = Object.freeze({
  ...RISO_CREAM_THEME,
  baseId: 'riso-2',
  colours: Object.freeze({
    ...RISO_CREAM_THEME.colours,
    text: '#15181d',
    muted: '#4a525c',
    surface: '#e0e4e8',
  }),
}) as Readonly<ComponentTheme>;

/**
 * The theme of the Visor set of styles: no plates, a teal phosphor accent on a near-black green,
 * JetBrains Mono for everything, labels in widely spaced capitals, no rounding and no theme
 * shadows (the set's own packs edge their text with a thin dark outline).
 */
export const VISOR_THEME: Readonly<ComponentTheme> = Object.freeze({
  baseId: 'visor',
  accent: '#3ee8c4',
  colours: Object.freeze({
    text: '#e6fff8',
    muted: '#8fb9b0',
    surface: '#03120f',
    surfaceAlpha: 0,
    border: DIRECTOR_THEME.colours.border,
    borderAlpha: DIRECTOR_THEME.colours.borderAlpha,
    judgement: SET_JUDGEMENT,
  }),
  fonts: Object.freeze({
    display: 'jetbrains-mono',
    body: 'jetbrains-mono',
    numbers: 'jetbrains-mono',
  }),
  plate: 'none',
  card: Object.freeze({ radius: 0, plate: 'solid', shadow: 0 }),
  text: Object.freeze({ shadow: 0, letterSpacing: 0.16, uppercaseLabels: true }),
  motion: DIRECTOR_THEME.motion,
}) as Readonly<ComponentTheme>;

/** Facet: dark violet plates with two cut corners and a thin facet outline, a lilac accent, Outfit. */
export const FACET_THEME: Readonly<ComponentTheme> = Object.freeze({
  baseId: 'facet',
  accent: '#a47dff',
  colours: Object.freeze({
    text: '#f3efff',
    muted: '#a49dbb',
    surface: '#15111f',
    surfaceAlpha: 1,
    border: DIRECTOR_THEME.colours.border,
    borderAlpha: DIRECTOR_THEME.colours.borderAlpha,
    judgement: SET_JUDGEMENT,
  }),
  fonts: Object.freeze({
    display: 'outfit',
    body: 'outfit',
    numbers: 'outfit',
  }),
  plate: 'solid',
  card: Object.freeze({ radius: 0, plate: 'solid', shadow: 0 }),
  text: Object.freeze({ shadow: 0, letterSpacing: 0.1, uppercaseLabels: true }),
  motion: DIRECTOR_THEME.motion,
}) as Readonly<ComponentTheme>;

export type BuiltinThemeId = 'classic' | 'director' | LookThemeId;

/**
 * The ids of the built-in themes, in the order a list of them is shown: a look's theme, and under
 * it the earlier one where the look has had another.
 */
export const BUILTIN_THEME_IDS: readonly BuiltinThemeId[] = [
  'classic',
  'director',
  ...LOOK_IDS.flatMap((look) => [...new Set([themeIdOfLook(look), look])]),
];

/**
 * The built-in themes by id. A theme's `baseId` names the one it started from, and "edited" and
 * "back to the built-in value" compare against its values, so the values of an id never change
 * once released: a new look is a new id (`arc-2`), and the old id keeps its values. The sets of
 * styles refer to these same constants, so there is one copy of each value.
 */
export const BUILTIN_THEMES: Readonly<Record<BuiltinThemeId, Readonly<ComponentTheme>>> =
  Object.freeze({
    classic: CLASSIC_THEME,
    director: DIRECTOR_THEME,
    arc: ARC_THEME,
    block: BLOCK_THEME,
    hairline: HAIRLINE_THEME,
    arcade: ARCADE_THEME,
    'riso-2': RISO_THEME,
    riso: RISO_CREAM_THEME,
    visor: VISOR_THEME,
    facet: FACET_THEME,
  });

/** What the built-in themes are called, English, as a list of them shows. */
export const BUILTIN_THEME_NAMES: Readonly<Record<BuiltinThemeId, string>> = Object.freeze({
  classic: 'Classic',
  director: 'Showcase',
  arc: 'Arc',
  block: 'Block',
  hairline: 'Hairline',
  arcade: 'Arcade',
  'riso-2': 'Riso',
  riso: 'Riso cream',
  visor: 'Visor',
  facet: 'Facet',
});

/** What `theme` sets for the letters of `group`: the group's own, else that of every letter. */
export function groupOutline(
  theme: Readonly<ComponentTheme>,
  group: OutlineGroup,
): { readonly width: number | undefined; readonly colour: string | undefined } {
  const own = theme.text.outlineGroups?.[group];
  return {
    width: own?.width ?? theme.text.outline,
    colour: own?.colour ?? theme.text.outlineColour,
  };
}

/** The shadow `theme` sets on the letters; null where each style draws its own. */
export function themeShadow(theme: Readonly<ComponentTheme>): ThemeShadow | null {
  const { shadowOpacity, shadowDistance, shadowBlur, shadowAngle, shadowColour } = theme.text;
  if (shadowOpacity === undefined) return null;
  return {
    opacity: shadowOpacity,
    distance: shadowDistance ?? THEME_SHADOW_DEFAULTS.distance,
    blur: shadowBlur ?? THEME_SHADOW_DEFAULTS.blur,
    angle: shadowAngle ?? THEME_SHADOW_DEFAULTS.angle,
    colour: shadowColour ?? THEME_SHADOW_DEFAULTS.colour,
  };
}

/** Whether `id` is the id of a built-in theme. */
export function isBuiltinThemeId(id: string): id is BuiltinThemeId {
  return Object.hasOwn(BUILTIN_THEMES, id);
}

/** The classic theme with another accent (a copy that shares nothing with it). */
export function classicThemeWithAccent(accent: string): ComponentTheme {
  return copyData({ ...CLASSIC_THEME, accent }) as ComponentTheme;
}

/**
 * Whether `value` is a colour option's value: a theme role or a fixed colour, `#rrggbb` or
 * `#rrggbbaa` (with an opacity) in lower case.
 */
export function isColourValue(value: unknown): value is ColourValue {
  return (
    typeof value === 'string' &&
    ((COLOUR_ROLES as readonly string[]).includes(value) || HEX_COLOUR_OPACITY.test(value))
  );
}

function checkOutlineGroups(value: unknown, path: string): void {
  const groups = object(value, path, [], OUTLINE_GROUPS);
  for (const [name, stored] of Object.entries(groups)) {
    const group = object(stored, `${path}.${name}`, [], ['width', 'colour']);
    if (Object.hasOwn(group, 'width')) number(group.width, `${path}.${name}.width`, 0, 0.12);
    if (Object.hasOwn(group, 'colour')) hexColour(group.colour, `${path}.${name}.colour`);
  }
}

function checkShadow(fields: Fields, path: string): void {
  if (Object.hasOwn(fields, 'shadowOpacity')) {
    number(fields.shadowOpacity, `${path}.shadowOpacity`, 0, 1);
  }
  if (Object.hasOwn(fields, 'shadowDistance')) {
    number(fields.shadowDistance, `${path}.shadowDistance`, 0, 0.25);
  }
  if (Object.hasOwn(fields, 'shadowBlur')) {
    number(fields.shadowBlur, `${path}.shadowBlur`, 0, 0.4);
  }
  if (Object.hasOwn(fields, 'shadowAngle')) {
    integer(fields.shadowAngle, `${path}.shadowAngle`, 0, 359);
  }
  if (Object.hasOwn(fields, 'shadowColour')) {
    hexColour(fields.shadowColour, `${path}.shadowColour`);
  }
}

/** Throws `Invalid` at the first field of `value` that is not a valid {@link ComponentTheme}. */
export function checkComponentTheme(value: unknown, path: string): void {
  const fields = object(value, path, [
    'baseId',
    'accent',
    'colours',
    'fonts',
    'plate',
    'card',
    'text',
    'motion',
  ]);
  pattern(fields.baseId, `${path}.baseId`, /^[a-z0-9][a-z0-9-]{0,63}$/, 'a theme id');
  hexColour(fields.accent, `${path}.accent`);
  const colours = object(fields.colours, `${path}.colours`, [
    'text',
    'muted',
    'surface',
    'surfaceAlpha',
    'border',
    'borderAlpha',
    'judgement',
  ]);
  for (const key of ['text', 'muted', 'surface', 'border'] as const) {
    hexColour(colours[key], `${path}.colours.${key}`);
  }
  number(colours.surfaceAlpha, `${path}.colours.surfaceAlpha`, 0, 1);
  number(colours.borderAlpha, `${path}.colours.borderAlpha`, 0, 1);
  const judgement: Fields = object(colours.judgement, `${path}.colours.judgement`, [
    'great',
    'ok',
    'meh',
    'miss',
  ]);
  for (const key of ['great', 'ok', 'meh', 'miss'] as const) {
    hexColour(judgement[key], `${path}.colours.judgement.${key}`);
  }
  const fonts = object(fields.fonts, `${path}.fonts`, FONT_ROLES);
  for (const role of FONT_ROLES) oneOf(fonts[role], `${path}.fonts.${role}`, FONT_IDS);
  oneOf(fields.plate, `${path}.plate`, PLATES);
  const card = object(fields.card, `${path}.card`, ['radius', 'plate', 'shadow']);
  number(card.radius, `${path}.card.radius`, 0, 64);
  oneOf(card.plate, `${path}.card.plate`, PLATES);
  number(card.shadow, `${path}.card.shadow`, 0, 1);
  const textStyle = object(
    fields.text,
    `${path}.text`,
    ['shadow', 'letterSpacing', 'uppercaseLabels'],
    [
      'outline',
      'outlineColour',
      'outlineGroups',
      'shadowOpacity',
      'shadowDistance',
      'shadowBlur',
      'shadowAngle',
      'shadowColour',
    ],
  );
  number(textStyle.shadow, `${path}.text.shadow`, 0, 1);
  number(textStyle.letterSpacing, `${path}.text.letterSpacing`, -0.1, 0.5);
  boolean(textStyle.uppercaseLabels, `${path}.text.uppercaseLabels`);
  if (Object.hasOwn(textStyle, 'outline')) {
    number(textStyle.outline, `${path}.text.outline`, 0, 0.12);
  }
  if (Object.hasOwn(textStyle, 'outlineColour')) {
    hexColour(textStyle.outlineColour, `${path}.text.outlineColour`);
  }
  if (Object.hasOwn(textStyle, 'outlineGroups')) {
    checkOutlineGroups(textStyle.outlineGroups, `${path}.text.outlineGroups`);
  }
  checkShadow(textStyle, `${path}.text`);
  const motion = object(fields.motion, `${path}.motion`, ['enterMs', 'stagger', 'easing']);
  number(motion.enterMs, `${path}.motion.enterMs`, 0, 3000);
  number(motion.stagger, `${path}.motion.stagger`, 0, 2);
  oneOf(motion.easing, `${path}.motion.easing`, EASINGS);
}
