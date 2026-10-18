/**
 * The built-in skin styles and combo colour sets. Pure data: safe to import
 * from any process.
 */

export type StyleName = 'clean' | 'flat' | 'neon' | 'line';
export type PaletteName = 'cool' | 'warm' | 'mono' | 'vivid';

/** The style used when the user has not chosen one. */
export const DEFAULT_STYLE: StyleName = 'clean';

export const STYLE_NAMES: readonly StyleName[] = ['clean', 'flat', 'neon', 'line'];

export interface StyleInfo {
  readonly name: StyleName;
  /** Display name, also written as `Name` in `skin.ini`. */
  readonly title: string;
  readonly description: string;
  /** Combo colours written to `skin.ini`. */
  readonly palette: PaletteName;
}

export const STYLES: Readonly<Record<StyleName, StyleInfo>> = {
  clean: {
    name: 'clean',
    title: 'Clean',
    description: 'Dark circles with white rims.',
    palette: 'cool',
  },
  flat: {
    name: 'flat',
    title: 'Flat',
    description: 'Circles filled with the combo colour and bold numbers.',
    palette: 'warm',
  },
  neon: {
    name: 'neon',
    title: 'Neon',
    description: 'See-through circles with glowing outlines.',
    palette: 'vivid',
  },
  line: {
    name: 'line',
    title: 'Line',
    description: 'Thin outlines only; the least distracting.',
    palette: 'mono',
  },
};

export interface PaletteInfo {
  readonly name: PaletteName;
  readonly title: string;
  /** Combo colours as `#rrggbb`. */
  readonly colours: readonly string[];
}

export const PALETTES: Readonly<Record<PaletteName, PaletteInfo>> = {
  cool: { name: 'cool', title: 'Cool', colours: ['#7cc4ff', '#b58cff', '#7ef0c8', '#ffd27c'] },
  warm: { name: 'warm', title: 'Warm', colours: ['#ff8a7a', '#ffc46b', '#ff7ab8', '#f7f08a'] },
  mono: { name: 'mono', title: 'Mono', colours: ['#e9ecf2', '#e9ecf2', '#e9ecf2', '#e9ecf2'] },
  vivid: { name: 'vivid', title: 'Vivid', colours: ['#38d1ff', '#ff4f9a', '#9dff4f', '#ffb238'] },
};
