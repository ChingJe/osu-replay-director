/**
 * What sets the four thumbnail styles of the sets of styles (Arc, Block, Hairline, Arcade) apart.
 * They share one layout (`thumbnail-sets.ts`); each set only says how it looks: its fonts and
 * weights, its colours, the shape of its plates, rings and tags. The colours of the set's own
 * theme are used where the set has one (the text, the plates' surface); the accent is the
 * pack's `accent` parameter, which follows the thumbnail's own theme.
 */

import type { FontId } from '../../../theme/theme.ts';
import { ARC_THEME, ARCADE_THEME, BLOCK_THEME, HAIRLINE_THEME } from '../../../theme/theme.ts';

/** A text's shadow: where it falls, how soft it is and its colour (an expression). */
export interface LookShadow {
  readonly x: number;
  readonly y: number;
  readonly blur: number;
  readonly colour: string;
}

/** An outline of a plate: its width and colour. */
export interface LookBorder {
  readonly width: number;
  readonly colour: string;
}

/**
 * A small plate: its fill (none for a set that draws text on nothing), its border and its
 * corners, and how far it leans (0 for a rectangle; a leaning plate is drawn as a parallelogram).
 */
export interface LookPlate {
  readonly fill: string | null;
  readonly border: LookBorder | null;
  readonly radius: number;
  readonly lean: number;
}

/** The mark before the star rating. */
export type StarTab =
  /** A block with the chevrons on it, cut to an arrow pointing down. */
  | { readonly kind: 'arrow'; readonly fill: string; readonly ink: string }
  | { readonly kind: 'block'; readonly fill: string; readonly ink: string }
  | { readonly kind: 'trapezoid'; readonly fill: string; readonly ink: string }
  /** The word STARS in small spaced capitals, on nothing. */
  | { readonly kind: 'word'; readonly ink: string };

/** A big grade on a block of its own (Block); the other sets write the grade on the picture. */
export interface GradeBlock {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly size: number;
  readonly fill: string;
}

/** The colour and plate of a result (miss, slider breaks only) that is not a full combo. */
export interface ResultLook {
  readonly ink: string;
  /** The block the result stands on (Block); null for none. */
  readonly plate: string | null;
}

export interface SetLook {
  readonly id: 'arc' | 'block' | 'hairline' | 'arcade';
  readonly name: string;
  readonly description: string;
  /** The face of figures and labels, and of the title and the name. */
  readonly font: FontId;
  readonly display: FontId;
  /** Whether the title and the name are in italics, and the caption's accent words. */
  readonly displayItalic: boolean;
  readonly ink: string;
  /** The accuracy's colour. */
  readonly figure: string;
  /** The colour of a full combo, and of the place on the leaderboard (expressions: the accent may be one). */
  readonly fc: string;
  readonly rank: string;
  /** The weights: the big text (result, grade), the figures, the title, the name, the labels and the caption. */
  readonly weight: {
    readonly big: number;
    readonly mid: number;
    readonly title: number;
    readonly name: number;
    readonly pill: number;
    readonly caption: number;
  };
  /** Letter spacing in sizes of the text: the big text and pp, and the labels, title and caption. */
  readonly bigSpacing: number;
  readonly spacing: number;
  /** The title's own spacing (Hairline sets its title closed). */
  readonly titleSpacing: number;
  /** Whether the labels and the caption are in capitals; whether the title is. */
  readonly upper: boolean;
  readonly titleUpper: boolean;
  /** The shares of the picture's light that stay, in the upper and lower half. */
  readonly topBright: number;
  readonly lowBright: number;
  readonly shadow: LookShadow | null;
  /** The shadow of the stars and the pp (a set may glow there only). */
  readonly numberShadow: LookShadow | null;
  readonly tab: StarTab;
  /** The colour of the star rating. */
  readonly stars: string;
  readonly rule: { readonly height: number; readonly colour: string };
  readonly pill: LookPlate & { readonly ink: string };
  readonly grade: { readonly colour: string; readonly block: GradeBlock | null };
  /** Corner of the player's picture (a half of its size is a circle) and its ring. */
  readonly avatar: { readonly radius: number; readonly ring: LookBorder | null };
  readonly country: { readonly fill: string | null; readonly ink: string };
  readonly nameBox: {
    readonly fill: string | null;
    readonly bar: LookBorder | null;
    readonly lean: number;
  };
  readonly mod: LookPlate & { readonly ink: string };
  readonly miss: ResultLook;
  readonly sliderBreak: ResultLook;
  /** The block behind the place on the leaderboard (Block); null for none. */
  readonly rankPlate: string | null;
  /** The block behind the pp and the unit it is written with. */
  readonly ppPlate: string | null;
  readonly ppUnit: string;
  /** The block behind a full combo's result (Block). */
  readonly fcPlate: string | null;
  /** How far the caption is raised, px: Hairline's serif accent words give the line a taller box in a browser. */
  readonly captionLift: number;
  /** Whether the caption's accent words leave the set's spacing and capitals (Hairline's serif italics). */
  readonly captionAccentPlain: boolean;
}

const PLATE_NONE: LookPlate = { fill: null, border: null, radius: 0, lean: 0 };

export const ARC_LOOK: SetLook = {
  id: 'arc',
  name: 'Arc',
  description:
    'Near-black plates and rounded labels on a blue rule: the picture’s two halves, the result and the figures in light weights.',
  font: 'nunito',
  display: 'nunito',
  displayItalic: false,
  ink: ARC_THEME.colours.text,
  figure: '#c9ccd1',
  fc: '#ffb648',
  rank: '#ffcc4d',
  weight: { big: 300, mid: 400, title: 800, name: 600, pill: 600, caption: 600 },
  bigSpacing: -0.01,
  spacing: 0,
  titleSpacing: 0,
  upper: false,
  titleUpper: false,
  topBright: 0.92,
  lowBright: 0.42,
  shadow: { x: 0, y: 2, blur: 12, colour: 'alpha(#000000, 0.6)' },
  numberShadow: { x: 0, y: 2, blur: 12, colour: 'alpha(#000000, 0.6)' },
  tab: { kind: 'arrow', fill: ARC_THEME.colours.surface, ink: 'var(--accent)' },
  stars: 'var(--accent)',
  rule: { height: 5, colour: '#1f5f88' },
  pill: {
    fill: ARC_THEME.colours.surface,
    border: { width: 3, colour: '#2f6f99' },
    radius: 26,
    lean: 0,
    ink: '#e6e9ee',
  },
  grade: { colour: '#d8dde4', block: null },
  avatar: { radius: 10, ring: null },
  country: { fill: '#f0f0f0', ink: ARC_THEME.colours.surface },
  nameBox: { fill: 'alpha(#16181b, 0.72)', bar: { width: 6, colour: 'var(--accent)' }, lean: 0 },
  mod: { fill: '#e8c23a', border: null, radius: 6, lean: 0, ink: ARC_THEME.colours.surface },
  miss: { ink: '#ff5a6a', plate: null },
  sliderBreak: { ink: '#cfd3db', plate: null },
  rankPlate: null,
  ppPlate: null,
  ppUnit: 'pp',
  fcPlate: null,
  captionLift: 0,
  captionAccentPlain: false,
};

export const BLOCK_LOOK: SetLook = {
  id: 'block',
  name: 'Block',
  description:
    'Square black and yellow blocks in a condensed face: the result, the pp and the grade each on a block of their own.',
  font: 'saira-semi-condensed',
  display: 'saira-semi-condensed',
  displayItalic: false,
  ink: BLOCK_THEME.colours.text,
  figure: BLOCK_THEME.colours.text,
  fc: 'var(--accent)',
  rank: '#0b0b0c',
  weight: { big: 600, mid: 600, title: 700, name: 600, pill: 600, caption: 700 },
  bigSpacing: 0,
  spacing: 0.06,
  titleSpacing: 0.06,
  upper: true,
  titleUpper: true,
  topBright: 0.9,
  lowBright: 0.3,
  shadow: null,
  numberShadow: null,
  tab: { kind: 'block', fill: 'var(--accent)', ink: '#0b0b0c' },
  stars: BLOCK_THEME.colours.text,
  rule: { height: 10, colour: '#0b0b0c' },
  pill: { ...PLATE_NONE, fill: '#0b0b0c', ink: BLOCK_THEME.colours.text },
  grade: {
    colour: '#0b0b0c',
    block: { x: 40, y: 322, width: 250, height: 290, size: 260, fill: '#f4f4f0' },
  },
  avatar: { radius: 0, ring: { width: 4, colour: '#0b0b0c' } },
  country: { fill: 'var(--accent)', ink: '#0b0b0c' },
  nameBox: { fill: '#0b0b0c', bar: { width: 10, colour: 'var(--accent)' }, lean: 0 },
  mod: { ...PLATE_NONE, fill: '#f4f4f0', ink: '#0b0b0c' },
  miss: { ink: '#0b0b0c', plate: '#ff3b30' },
  sliderBreak: { ink: '#0b0b0c', plate: '#f4f4f0' },
  rankPlate: 'var(--accent)',
  ppPlate: '#0b0b0c',
  ppUnit: 'PP',
  fcPlate: 'var(--accent)',
  captionLift: 0,
  captionAccentPlain: false,
};

export const HAIRLINE_LOOK: SetLook = {
  id: 'hairline',
  name: 'Hairline',
  description:
    'Thin light type and one-pixel lines on the picture, with a serif italic for the title and the name and a vermilion accent.',
  font: 'outfit',
  display: 'newsreader',
  displayItalic: true,
  ink: HAIRLINE_THEME.colours.text,
  figure: HAIRLINE_THEME.colours.text,
  fc: HAIRLINE_THEME.colours.text,
  rank: 'var(--accent)',
  weight: { big: 200, mid: 300, title: 400, name: 400, pill: 400, caption: 300 },
  bigSpacing: -0.02,
  spacing: 0.2,
  titleSpacing: 0,
  upper: true,
  titleUpper: false,
  topBright: 0.85,
  lowBright: 0.3,
  shadow: null,
  numberShadow: { x: 0, y: 0, blur: 18, colour: 'alpha(#000000, 0.7)' },
  tab: { kind: 'word', ink: HAIRLINE_THEME.colours.muted },
  stars: HAIRLINE_THEME.colours.text,
  rule: { height: 1, colour: 'alpha(#f2efe8, 0.55)' },
  pill: {
    fill: '#000000',
    border: { width: 1, colour: 'alpha(#f2efe8, 0.55)' },
    radius: 0,
    lean: 0,
    ink: HAIRLINE_THEME.colours.text,
  },
  grade: { colour: HAIRLINE_THEME.colours.text, block: null },
  avatar: { radius: 0, ring: null },
  country: { fill: null, ink: HAIRLINE_THEME.colours.text },
  nameBox: { fill: null, bar: { width: 1, colour: 'var(--accent)' }, lean: 0 },
  mod: {
    fill: null,
    border: { width: 1, colour: 'alpha(#f2efe8, 0.7)' },
    radius: 0,
    lean: 0,
    ink: HAIRLINE_THEME.colours.text,
  },
  miss: { ink: '#ff4f1f', plate: null },
  sliderBreak: { ink: '#cfd3db', plate: null },
  rankPlate: null,
  ppPlate: null,
  ppUnit: 'PP',
  fcPlate: null,
  captionLift: 8,
  captionAccentPlain: true,
};

export const ARCADE_LOOK: SetLook = {
  id: 'arcade',
  name: 'Arcade',
  description:
    'Leaning black plates with hard shadows, a lime accent and heavy rounded type; the picture in a thick ring.',
  font: 'nunito',
  display: 'nunito',
  displayItalic: false,
  ink: ARCADE_THEME.colours.text,
  figure: ARCADE_THEME.colours.text,
  fc: 'var(--accent)',
  rank: 'var(--accent)',
  weight: { big: 900, mid: 900, title: 900, name: 800, pill: 800, caption: 900 },
  bigSpacing: 0,
  spacing: 0.02,
  titleSpacing: 0.02,
  upper: false,
  titleUpper: false,
  topBright: 0.9,
  lowBright: 0.32,
  shadow: { x: 4, y: 4, blur: 0, colour: '#000000' },
  numberShadow: { x: 4, y: 4, blur: 0, colour: '#000000' },
  tab: { kind: 'trapezoid', fill: '#111111', ink: 'var(--accent)' },
  stars: 'var(--accent)',
  rule: { height: 4, colour: 'var(--accent)' },
  pill: { ...PLATE_NONE, fill: '#111111', lean: 14, ink: ARCADE_THEME.colours.text },
  grade: { colour: 'var(--accent)', block: null },
  avatar: { radius: 75, ring: { width: 6, colour: 'var(--accent)' } },
  country: { fill: '#111111', ink: 'var(--accent)' },
  nameBox: { fill: '#111111', bar: null, lean: 14 },
  mod: { ...PLATE_NONE, fill: 'var(--accent)', lean: 14, ink: '#111111' },
  miss: { ink: '#ff5a6a', plate: null },
  sliderBreak: { ink: '#cfd3db', plate: null },
  rankPlate: null,
  ppPlate: null,
  ppUnit: 'pp',
  fcPlate: null,
  captionLift: 0,
  captionAccentPlain: false,
};
