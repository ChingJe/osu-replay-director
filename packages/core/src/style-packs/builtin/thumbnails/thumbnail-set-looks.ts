/**
 * What sets the thumbnail styles of the looks apart.
 * They share one layout (`thumbnail-sets.ts`); each set only says how it looks: its weights, its
 * colours, the shape of its plates, rings and tags. The text, the muted tone and the plates'
 * surface are the thumbnail's own theme (`theme.text`, `theme.muted`, `theme.surfaceSolid`) and
 * so are the fonts, by role (see `thumbnail-sets.ts`); the colours that are a set's own are
 * written out. The accent is the pack's `accent` parameter, which follows the thumbnail's theme.
 */

import type { LookId } from '../../../theme/looks.ts';
import type { FontRole } from '../../../theme/theme.ts';
import { CUT_COLOURS } from '../cut-draw.ts';
import { RISO_INKS } from '../riso-inks.ts';
import type { ThumbnailBracket } from './thumbnail-bracket.ts';

/** The theme's text colour, its muted one and its surface without the opacity a plate gives it. */
const TEXT = 'theme.text';
const MUTED = 'theme.muted';
const SURFACE = 'theme.surfaceSolid';
/** The light lilac of Facet's full combo and grade, and its hard shadow under text on a picture. */
const LIGHT = CUT_COLOURS.light;
/** The player's name drawn straight on the picture: the display font, in the theme's text colour. */
const NAME_ON_PICTURE = { role: 'display', ink: TEXT } as const;
const ARC_SHADOW = { x: 0, y: 2, blur: 12, colour: 'alpha(#000000, 0.6)' };
const ARCADE_SHADOW = { x: 4, y: 4, blur: 0, colour: '#000000' };
const HARD_SHADOW = { x: 0, y: 3, blur: 0, colour: 'alpha(#000000, 0.55)' };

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
  /**
   * How far its top left and bottom right corners are cut (a plate with cut corners is drawn as a cap,
   * a body and a cap); left out: not cut.
   */
  readonly cut?: number;
}

/** The mark before the star rating. */
export type StarTab =
  /** A block with the chevrons on it, cut to an arrow pointing down. */
  | { readonly kind: 'arrow'; readonly fill: string; readonly ink: string }
  | { readonly kind: 'block'; readonly fill: string; readonly ink: string }
  | { readonly kind: 'trapezoid'; readonly fill: string; readonly ink: string }
  /** A diamond in `fill` with a smaller one in the surface colour cut into it. */
  | { readonly kind: 'diamond'; readonly fill: string }
  /** The word STARS in small spaced capitals, on nothing. */
  | { readonly kind: 'word'; readonly ink: string }
  | PaperStarTab;

/**
 * The tab of a look on paper: a block `height` px high in `fill` with the second ink `second` `off`
 * px right and down of it, and a star of `star.radius` px in `ink` at (`star.x`, `star.y`) on it.
 */
export interface PaperStarTab {
  readonly kind: 'paper';
  readonly fill: string;
  readonly second: string;
  readonly ink: string;
  readonly off: number;
  readonly height: number;
  readonly star: { readonly x: number; readonly y: number; readonly radius: number };
}

/** A big grade on a block of its own (Block); the other sets write the grade on the picture. */
export interface GradeBlock {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly size: number;
  readonly fill: string;
  /**
   * The block is a diamond `side` px wide with a line of `line` px in `colour` round it, on the
   * block's middle, instead of a rectangle (the block's `fill` is its fill).
   */
  readonly diamond?: { readonly side: number; readonly line: number; readonly colour: string };
}

/** The colour and plate of a result (miss, slider breaks only) that is not a full combo. */
export interface ResultLook {
  readonly ink: string;
  /** The block the result stands on (Block); null for none. */
  readonly plate: string | null;
}

export interface SetLook {
  readonly id: LookId;
  readonly name: string;
  readonly description: string;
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
  /** Whether the labels are in capitals; whether the caption is; whether the title is. */
  readonly upper: boolean;
  readonly captionUpper: boolean;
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
  /**
   * The grade's colour, its block (Block) and, for a grade of two letters written on the picture,
   * the size it is drawn at (null: the size of one letter, shrunk to the room the pair has) and
   * the room it has (left out: the column beside the accuracy).
   */
  readonly grade: {
    readonly colour: string;
    readonly block: GradeBlock | null;
    readonly pairSize: number | null;
    readonly pairWidth?: number;
  };
  /** Corner of the player's picture (a half of its size is a circle) and its ring. */
  readonly avatar: {
    readonly radius: number;
    readonly ring: LookBorder | null;
    /** The ring has its top left corner cut by this much. */
    readonly cut?: number;
  };
  /** The country code's plate (its fill: none for a code on the picture) and its corner radius. */
  readonly country: {
    readonly fill: string | null;
    readonly ink: string;
    readonly radius?: number;
    readonly weight?: number;
    /** The code stands under the picture instead of on its foot, whether or not it has a plate. */
    readonly below?: boolean;
  };
  /**
   * The name's plate: its fill, the bar at its left (its width is kept clear of the name), how far
   * it leans, and the width kept clear at the left when it has no bar (`reserve`). The name's own
   * text is set in the font of `role`, which also decides where its line sits, in `ink` and with
   * `shadow`.
   */
  readonly nameBox: {
    readonly role: FontRole;
    readonly ink: string;
    readonly shadow: LookShadow | null;
    readonly fill: string | null;
    readonly bar: LookBorder | null;
    readonly lean: number;
    readonly reserve?: number;
    /**
     * The plate has its lower right corner cut by this much and a line round it, and the bar is a
     * triangle in the upper left corner.
     */
    readonly cut?: number;
  };
  /** A mod's plate; `weight` is the badge text's (800 when left out). */
  readonly mod: LookPlate & { readonly ink: string; readonly weight?: number };
  readonly miss: ResultLook;
  readonly sliderBreak: ResultLook;
  /** The block behind the place on the leaderboard (Block); null for none. */
  readonly rankPlate: string | null;
  /** The block behind the pp and the unit it is written with. */
  readonly ppPlate: string | null;
  readonly ppUnit: string;
  /**
   * The pp's unit is a text of its own at this share of the number's size; left out: the unit is part
   * of the number's text.
   */
  readonly ppUnitSize?: number;
  /** What follows the BPM's number on its label. */
  readonly bpmUnit: string;
  /** The block behind a full combo's result (Block). */
  readonly fcPlate: string | null;
  /** How far the caption is raised, px: Hairline's serif accent words give the line a taller box in a browser. */
  readonly captionLift: number;
  /** Whether the caption's accent words leave the set's spacing and capitals (Hairline's serif italics). */
  readonly captionAccentPlain: boolean;
  /** The edge round every text (a dark line that keeps it readable on any picture); null for none. */
  readonly outline: LookBorder | null;
  /** The look is drawn in corner brackets (`thumbnail-bracket.ts`), or not (`none`). */
  readonly bracket: { readonly kind: 'none' } | ThumbnailBracket;
  /** The look is printed on paper (`thumbnail-paper.ts`), or not (`none`). */
  readonly paper: { readonly kind: 'none' } | ThumbnailPaper;
}

/**
 * What a thumbnail printed on paper adds to the plain layout: the second ink slipped beside every
 * plate (`off` px right and down of the plate it goes with), the plates the pp, the labels and
 * the mods are written on, and the frame of the player's picture. The colours of text and the
 * shadow of the second ink are the look's own fields.
 */
export interface ThumbnailPaper {
  readonly kind: 'paper';
  readonly secondInk: string;
  /** The pp and the pp of a full combo: their plates' padding and the second ink's offset. */
  readonly pp: { readonly off: number; readonly padding: readonly [number, number] };
  readonly fc: { readonly off: number; readonly padding: readonly [number, number] };
  /** The line across. */
  readonly rule: { readonly off: number };
  /** The combo, difficulty and BPM labels: the offset and the room at each side of the text. */
  readonly pill: { readonly off: number; readonly padX: number };
  /** The grade's second ink. */
  readonly grade: { readonly off: number };
  /** The player's picture: the frame's width on each side and the second ink's offset from it. */
  readonly avatar: { readonly frame: number; readonly off: number };
  /** The name's plate's second ink. */
  readonly name: { readonly off: number };
  /** The mods' plates' second ink. */
  readonly mod: { readonly off: number };
}

const PLATE_NONE: LookPlate = { fill: null, border: null, radius: 0, lean: 0 };

const ARC_LOOK: SetLook = {
  id: 'arc',
  name: 'Arc',
  description:
    'Near-black plates and rounded labels on a blue rule: the picture’s two halves, the result and the figures in light weights.',
  displayItalic: false,
  ink: TEXT,
  figure: '#c9ccd1',
  fc: '#ffb648',
  rank: '#ffcc4d',
  weight: { big: 300, mid: 400, title: 800, name: 600, pill: 600, caption: 600 },
  bigSpacing: -0.01,
  spacing: 0,
  titleSpacing: 0,
  upper: false,
  captionUpper: false,
  titleUpper: false,
  topBright: 0.92,
  lowBright: 0.42,
  shadow: ARC_SHADOW,
  numberShadow: { x: 0, y: 2, blur: 12, colour: 'alpha(#000000, 0.6)' },
  tab: { kind: 'arrow', fill: SURFACE, ink: 'var(--accent)' },
  stars: 'var(--accent)',
  rule: { height: 5, colour: '#1f5f88' },
  pill: {
    fill: SURFACE,
    border: { width: 3, colour: '#2f6f99' },
    radius: 26,
    lean: 0,
    ink: '#e6e9ee',
  },
  grade: { colour: '#d8dde4', block: null, pairSize: null },
  avatar: { radius: 10, ring: null },
  country: { fill: TEXT, ink: SURFACE },
  nameBox: {
    ...NAME_ON_PICTURE,
    shadow: ARC_SHADOW,
    fill: `alpha(${SURFACE}, 0.72)`,
    bar: { width: 6, colour: 'var(--accent)' },
    lean: 0,
  },
  mod: { fill: '#e8c23a', border: null, radius: 6, lean: 0, ink: SURFACE },
  miss: { ink: '#ff5a6a', plate: null },
  sliderBreak: { ink: '#cfd3db', plate: null },
  rankPlate: null,
  ppPlate: null,
  ppUnit: 'pp',
  bpmUnit: 'bpm',
  fcPlate: null,
  captionLift: 0,
  captionAccentPlain: false,
  outline: null,
  bracket: { kind: 'none' },
  paper: { kind: 'none' },
};

const BLOCK_LOOK: SetLook = {
  id: 'block',
  name: 'Block',
  description:
    'Square black and yellow blocks in a condensed face: the result, the pp and the grade each on a block of their own.',
  displayItalic: false,
  ink: TEXT,
  figure: TEXT,
  fc: 'var(--accent)',
  rank: SURFACE,
  weight: { big: 600, mid: 600, title: 700, name: 600, pill: 600, caption: 700 },
  bigSpacing: 0,
  spacing: 0.06,
  titleSpacing: 0.06,
  upper: true,
  captionUpper: true,
  titleUpper: true,
  topBright: 0.9,
  lowBright: 0.3,
  shadow: null,
  numberShadow: null,
  tab: { kind: 'block', fill: 'var(--accent)', ink: SURFACE },
  stars: TEXT,
  rule: { height: 10, colour: SURFACE },
  pill: { ...PLATE_NONE, fill: SURFACE, ink: TEXT },
  grade: {
    colour: SURFACE,
    block: { x: 40, y: 322, width: 250, height: 290, size: 260, fill: TEXT },
    pairSize: null,
  },
  avatar: { radius: 0, ring: { width: 4, colour: SURFACE } },
  country: { fill: 'var(--accent)', ink: SURFACE },
  nameBox: {
    ...NAME_ON_PICTURE,
    shadow: null,
    fill: SURFACE,
    bar: { width: 10, colour: 'var(--accent)' },
    lean: 0,
  },
  mod: { ...PLATE_NONE, fill: TEXT, ink: SURFACE },
  miss: { ink: SURFACE, plate: '#ff3b30' },
  sliderBreak: { ink: SURFACE, plate: TEXT },
  rankPlate: 'var(--accent)',
  ppPlate: SURFACE,
  ppUnit: 'PP',
  bpmUnit: 'bpm',
  fcPlate: 'var(--accent)',
  captionLift: 0,
  captionAccentPlain: false,
  outline: null,
  bracket: { kind: 'none' },
  paper: { kind: 'none' },
};

const HAIRLINE_LOOK: SetLook = {
  id: 'hairline',
  name: 'Hairline',
  description:
    'Thin light type and one-pixel lines on the picture, with a serif italic for the title and the name and a vermilion accent.',
  displayItalic: true,
  ink: TEXT,
  figure: TEXT,
  fc: TEXT,
  rank: 'var(--accent)',
  weight: { big: 200, mid: 300, title: 400, name: 400, pill: 400, caption: 300 },
  bigSpacing: -0.02,
  spacing: 0.2,
  titleSpacing: 0,
  upper: true,
  captionUpper: true,
  titleUpper: false,
  topBright: 0.85,
  lowBright: 0.3,
  shadow: null,
  numberShadow: { x: 0, y: 0, blur: 18, colour: 'alpha(#000000, 0.7)' },
  tab: { kind: 'word', ink: MUTED },
  stars: TEXT,
  rule: { height: 1, colour: `alpha(${TEXT}, 0.55)` },
  pill: {
    fill: SURFACE,
    border: { width: 1, colour: `alpha(${TEXT}, 0.55)` },
    radius: 0,
    lean: 0,
    ink: TEXT,
  },
  grade: { colour: TEXT, block: null, pairSize: null },
  avatar: { radius: 0, ring: null },
  country: { fill: null, ink: TEXT },
  nameBox: {
    ...NAME_ON_PICTURE,
    shadow: null,
    fill: null,
    bar: { width: 1, colour: 'var(--accent)' },
    lean: 0,
  },
  mod: {
    fill: null,
    border: { width: 1, colour: `alpha(${TEXT}, 0.7)` },
    radius: 0,
    lean: 0,
    ink: TEXT,
  },
  miss: { ink: 'var(--accent)', plate: null },
  sliderBreak: { ink: '#cfd3db', plate: null },
  rankPlate: null,
  ppPlate: null,
  ppUnit: 'PP',
  bpmUnit: 'bpm',
  fcPlate: null,
  captionLift: 8,
  captionAccentPlain: true,
  outline: null,
  bracket: { kind: 'none' },
  paper: { kind: 'none' },
};

const ARCADE_LOOK: SetLook = {
  id: 'arcade',
  name: 'Arcade',
  description:
    'Leaning black plates with hard shadows, a lime accent and heavy rounded type; the picture in a thick ring.',
  displayItalic: false,
  ink: TEXT,
  figure: TEXT,
  fc: 'var(--accent)',
  rank: 'var(--accent)',
  weight: { big: 900, mid: 900, title: 900, name: 800, pill: 800, caption: 900 },
  bigSpacing: 0,
  spacing: 0.02,
  titleSpacing: 0.02,
  upper: false,
  captionUpper: false,
  titleUpper: false,
  topBright: 0.9,
  lowBright: 0.32,
  shadow: ARCADE_SHADOW,
  numberShadow: { x: 4, y: 4, blur: 0, colour: '#000000' },
  tab: { kind: 'trapezoid', fill: SURFACE, ink: 'var(--accent)' },
  stars: 'var(--accent)',
  rule: { height: 4, colour: 'var(--accent)' },
  pill: { ...PLATE_NONE, fill: SURFACE, lean: 14, ink: TEXT },
  grade: { colour: 'var(--accent)', block: null, pairSize: 172 },
  avatar: { radius: 75, ring: { width: 6, colour: 'var(--accent)' } },
  country: { fill: SURFACE, ink: 'var(--accent)' },
  nameBox: { ...NAME_ON_PICTURE, shadow: ARCADE_SHADOW, fill: SURFACE, bar: null, lean: 14 },
  mod: { ...PLATE_NONE, fill: 'var(--accent)', lean: 14, ink: SURFACE },
  miss: { ink: '#ff5a6a', plate: null },
  sliderBreak: { ink: '#cfd3db', plate: null },
  rankPlate: null,
  ppPlate: null,
  ppUnit: 'pp',
  bpmUnit: 'bpm',
  fcPlate: null,
  captionLift: 0,
  captionAccentPlain: false,
  outline: null,
  bracket: { kind: 'none' },
  paper: { kind: 'none' },
};

/** Riso: Arc's layout printed on paper, with the second ink beside the plates (`thumbnail-paper.ts`). */
const RISO_LOOK: SetLook = {
  ...ARC_LOOK,
  id: 'riso',
  name: 'Riso',
  description: 'Paper plates, black ink and a pink print with a blue one slipped beside it.',
  ink: RISO_INKS.picture.ink,
  figure: RISO_INKS.picture.ink,
  fc: 'theme.accent',
  rank: 'theme.accent',
  weight: { big: 900, mid: 900, title: 900, name: 700, pill: 700, caption: 900 },
  shadow: { x: 4, y: 4, blur: 0, colour: RISO_INKS.secondInk },
  numberShadow: { x: 4, y: 4, blur: 0, colour: RISO_INKS.secondInk },
  tab: {
    kind: 'paper',
    fill: 'theme.accent',
    second: RISO_INKS.secondInk,
    ink: 'theme.text',
    off: 6,
    height: 68,
    star: { x: 46, y: 34, radius: 22 },
  },
  stars: RISO_INKS.picture.ink,
  rule: { height: 5, colour: 'theme.accent' },
  pill: { fill: SURFACE, border: null, radius: 0, lean: 0, ink: TEXT },
  // The second ink of the grade is 12 px right of it, so the pair is held 12 px short of the
  // accuracy's column and drawn from a smaller size, which keeps it from being squeezed.
  grade: { colour: 'theme.accent', block: null, pairSize: 280, pairWidth: 214 },
  avatar: { radius: 0, ring: null },
  country: { fill: RISO_INKS.secondInk, ink: SURFACE, radius: 0 },
  nameBox: {
    role: 'body',
    ink: TEXT,
    shadow: null,
    fill: SURFACE,
    bar: null,
    lean: 0,
    reserve: 6,
  },
  mod: { fill: 'theme.accent', border: null, radius: 0, lean: 0, ink: TEXT, weight: 900 },
  miss: { ink: RISO_INKS.miss, plate: null },
  sliderBreak: { ink: RISO_INKS.picture.muted, plate: null },
  paper: {
    kind: 'paper',
    secondInk: RISO_INKS.secondInk,
    pp: { off: 8, padding: [26, 10] },
    fc: { off: 5, padding: [12, 4] },
    rule: { off: 4 },
    pill: { off: 5, padX: 23 },
    grade: { off: 12 },
    avatar: { frame: 8, off: 10 },
    name: { off: 6 },
    mod: { off: 5 },
  },
};

/** Visor: Hairline's layout in dark plates and corner brackets, with a dark edge round every text. */
const VISOR_PLATE = `alpha(${SURFACE}, 0.78)`;
const VISOR_LOOK: SetLook = {
  ...HAIRLINE_LOOK,
  id: 'visor',
  name: 'Visor',
  description:
    'Monospaced type with a dark edge on the picture, corner brackets round the labels, the picture and the grade, and a teal accent.',
  displayItalic: false,
  spacing: 0,
  captionUpper: false,
  weight: { big: 700, mid: 700, title: 700, name: 700, pill: 600, caption: 600 },
  rule: { height: 2, colour: 'theme.accent' },
  pill: { fill: VISOR_PLATE, border: null, radius: 0, lean: 0, ink: TEXT },
  country: { fill: `alpha(${SURFACE}, 0.85)`, ink: TEXT, radius: 0, weight: 600, below: true },
  ppUnit: 'pp',
  bpmUnit: ' bpm',
  nameBox: {
    ...NAME_ON_PICTURE,
    shadow: null,
    fill: VISOR_PLATE,
    bar: null,
    lean: 0,
    reserve: 6,
  },
  mod: { fill: VISOR_PLATE, border: null, radius: 0, lean: 0, ink: 'theme.accent', weight: 600 },
  miss: { ink: '#ff4f1f', plate: null },
  outline: { width: 1, colour: SURFACE },
  bracket: {
    kind: 'bracket',
    ticks: {
      count: 63,
      pitch: 20,
      every: 5,
      above: 6,
      rise: 4,
      long: 14,
      short: 8,
      colour: 'alpha(theme.accent, 0.7)',
    },
    label: { arm: 12, stroke: 2 },
    mod: { arm: 8, stroke: 2 },
    word: { arm: 8, stroke: 2, pad: [6, 10, 6, 10] },
    name: { arm: 14, stroke: 2 },
    avatar: { reach: 10, arm: 28, stroke: 3 },
    grade: { x: 48, y: 334, width: 230, height: 300, arm: 34, stroke: 3 },
    shade: 'alpha(#000000, 0.3)',
  },
};

const FACET_LOOK: SetLook = {
  ...BLOCK_LOOK,
  id: 'facet',
  name: 'Facet',
  description:
    'Plates with two cut corners and a thin outline, a diamond for the stars and the grade, and a lilac accent.',
  fc: LIGHT,
  rank: 'var(--accent)',
  weight: { big: 800, mid: 700, title: 800, name: 600, pill: 700, caption: 700 },
  spacing: 0,
  titleSpacing: 0,
  upper: false,
  captionUpper: false,
  titleUpper: false,
  shadow: HARD_SHADOW,
  numberShadow: HARD_SHADOW,
  rule: { height: 6, colour: 'var(--accent)' },
  miss: { ink: '#ff6b6b', plate: null },
  sliderBreak: { ink: TEXT, plate: null },
  fcPlate: null,
  ppUnit: 'pp',
  ppUnitSize: 0.62,
  bpmUnit: ' BPM',
  mod: { ...PLATE_NONE, fill: 'var(--accent)', ink: SURFACE, cut: 14 },
  tab: { kind: 'diamond', fill: 'var(--accent)' },
  pill: { ...PLATE_NONE, fill: SURFACE, cut: 14, ink: TEXT },
  grade: {
    colour: LIGHT,
    block: {
      x: 40,
      y: 322,
      width: 250,
      height: 290,
      size: 230,
      fill: SURFACE,
      diamond: { side: 300, line: 6, colour: 'var(--accent)' },
    },
    pairSize: null,
  },
  avatar: { radius: 0, ring: { width: 4, colour: SURFACE }, cut: 22 },
  nameBox: {
    ...NAME_ON_PICTURE,
    shadow: HARD_SHADOW,
    fill: SURFACE,
    bar: { width: 10, colour: 'var(--accent)' },
    lean: 0,
    cut: 14,
  },
  rankPlate: null,
  ppPlate: null,
};

/** What sets each look's thumbnail apart, by look id: the type makes a missing look an error. */
export const THUMBNAIL_LOOKS: Readonly<Record<LookId, SetLook>> = {
  arc: ARC_LOOK,
  block: BLOCK_LOOK,
  hairline: HAIRLINE_LOOK,
  arcade: ARCADE_LOOK,
  riso: RISO_LOOK,
  visor: VISOR_LOOK,
  facet: FACET_LOOK,
};
