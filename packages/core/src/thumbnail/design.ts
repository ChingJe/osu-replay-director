/**
 * Video thumbnails: a still picture of 1280×720 reference pixels. The bottom of it is the
 * picture a style pack of type `thumbnail` draws (the beatmap's background, the title, the
 * numbers…); over it come the layers the user adds (text, rectangles, a status badge, the mods,
 * pictures), drawn back to front, filled in from a play's data with the text tokens
 * (`{player}`, `{pp}`…). A design is the style and the layers only; the data comes from a
 * source each time it is drawn, so that one design (a layout preset's thumbnail part) gives
 * every play its own thumbnail.
 *
 * Colours are `#rrggbb` in lower case, or `accent`: the accent of the thumbnail's own component
 * theme (`ThumbnailDesign.theme`).
 */

import type { AssetRef } from '../asset-refs.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import type { PlayerOverrides } from '../styles/player-overrides.ts';
import type { TextToken } from '../text-template.ts';
import type { ComponentTheme } from '../theme/theme.ts';

/** The reference canvas every design is laid out on. */
export const THUMBNAIL_FRAME = Object.freeze({ width: 1280, height: 720 });

/**
 * The families of thumbnail text, each a font shipped with the application: `sans` (Inter),
 * `condensed` (Saira Semi Condensed) and `rounded` (Nunito).
 */
export const THUMBNAIL_FONTS = ['sans', 'condensed', 'rounded'] as const;
export type ThumbnailFont = (typeof THUMBNAIL_FONTS)[number];

/** The weights thumbnail text is drawn in. */
export const THUMBNAIL_WEIGHTS = [400, 600, 800, 900] as const;
export type ThumbnailWeight = (typeof THUMBNAIL_WEIGHTS)[number];

/** A colour of a design: fixed, or the theme's accent. */
export type ThumbnailColour = 'accent' | `#${string}`;

/** Down (`v`), across (`h`) or from the top left corner to the bottom right (`d`). */
export const FILL_DIRECTIONS = ['v', 'h', 'd'] as const;
export type FillDirection = (typeof FILL_DIRECTIONS)[number];

export type Fill =
  | { kind: 'solid'; colour: ThumbnailColour }
  | { kind: 'gradient'; from: ThumbnailColour; to: ThumbnailColour; direction: FillDirection };

export const TEXT_ALIGNS = ['left', 'center', 'right'] as const;
export type TextAlign = (typeof TEXT_ALIGNS)[number];

/** How a text element looks; sizes and distances are reference pixels. */
export interface ThumbnailTextStyle {
  font: ThumbnailFont;
  weight: ThumbnailWeight;
  size: number;
  italic: boolean;
  uppercase: boolean;
  align: TextAlign;
  /** Extra space between letters. */
  tracking: number;
  /** A line too wide for the element is drawn smaller (down to a third) instead of wrapping. */
  fit: boolean;
  /** A gradient runs down the text (or across, or corner to corner). */
  fill: Fill;
  /** Outline width (0: none). */
  outline: number;
  outlineColour: ThumbnailColour;
  /** Glow strength, the blur of a halo in `glowColour` (0: none). */
  glow: number;
  glowColour: ThumbnailColour;
  shadow: boolean;
  shadowColour: ThumbnailColour;
  /** 0–1. */
  shadowAlpha: number;
  /** How far down the shadow falls. */
  shadowDistance: number;
  shadowBlur: number;
  /** A rounded plate behind the text. */
  plate: boolean;
  plateColour: ThumbnailColour;
  /** 0–1. */
  plateAlpha: number;
  plateRadius: number;
  platePadding: number;
}

/**
 * What a badge says: `auto` the most notable fact of the play (#1 on the beatmap, else a new
 * top play, else FC or the misses), `miss` FC or the misses, `first` "#1", `topPlay` "NEW TOP
 * PLAY", `custom` its own text (with tokens).
 */
export const BADGE_SOURCES = ['auto', 'miss', 'first', 'topPlay', 'custom'] as const;
export type BadgeSource = (typeof BADGE_SOURCES)[number];

export const IMAGE_SHAPES = ['circle', 'rounded', 'square'] as const;
export type ImageShape = (typeof IMAGE_SHAPES)[number];

/** The kinds of picture a layer can show from the asset folder (still pictures only). */
export const THUMBNAIL_IMAGE_TYPES = ['png', 'jpeg', 'webp'] as const;

interface ElementBase {
  /** Unique in the design: `user-` and a number. */
  id: string;
  name: string;
  /** The box, reference pixels. Text grows down from it; badges and mods size their width. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Degrees, clockwise, about the box's centre. */
  rotation: number;
  hidden: boolean;
  locked: boolean;
}

export interface TextElement extends ElementBase {
  type: 'text';
  /** With tokens (`{title}`); a line break starts a new line. */
  text: string;
  style: ThumbnailTextStyle;
}

export interface RectElement extends ElementBase {
  type: 'rect';
  fill: Fill;
  /** 0–1. */
  alpha: number;
  radius: number;
  outline: number;
  outlineColour: ThumbnailColour;
}

export interface BadgeElement extends ElementBase {
  type: 'badge';
  source: BadgeSource;
  /** The text of a custom badge. */
  text: string;
  /** Coloured by the status it shows (gold #1, accent top play, green FC, red misses). */
  byStatus: boolean;
  colour: ThumbnailColour;
  textColour: ThumbnailColour;
  radius: number;
  glow: number;
  font: ThumbnailFont;
}

export interface ModsElement extends ElementBase {
  type: 'mods';
  style: 'filled' | 'outline';
  /** Space between badges, as a fraction of their height. */
  gap: number;
  /** "NM" for a play without mods (else nothing). */
  showNM: boolean;
  /** Where the badges sit in the box's width. */
  align: TextAlign;
}

export interface ImageElement extends ElementBase {
  type: 'image';
  /** The player's avatar, or a picture of the asset folder. */
  source: 'avatar' | AssetRef;
  shape: ImageShape;
  /** Corner radius of a rounded picture. */
  radius: number;
  border: number;
  borderColour: ThumbnailColour;
  /** 0–1. */
  alpha: number;
}

export type ThumbnailElement =
  TextElement | RectElement | BadgeElement | ModsElement | ImageElement;
export type ThumbnailElementType = ThumbnailElement['type'];

/** Where a token's value comes from: the data source, or what the user typed. */
export type FieldSource = { kind: 'source' } | { kind: 'manual'; value: string };

export interface ThumbnailDesign {
  /** The style (a style pack of type `thumbnail`) that draws the picture under the layers. */
  styleId: string;
  /** The style's option values. */
  options: OptionValues;
  /**
   * The component theme of the thumbnail: what the style's colour and font roles and `theme.*`
   * values stand for, and what the layers' `accent` colour is. It is the thumbnail's own: the
   * video's clips keep theirs.
   */
  theme: ComponentTheme;
  /** Whether the style's picture is hidden (the layers then stand on black). */
  styleHidden: boolean;
  /** The user's layers, back to front. */
  layers: ThumbnailElement[];
  /** Each token's source; a token not listed comes from the data source. */
  fields: Partial<Record<TextToken, FieldSource>>;
  /**
   * The picture of the player (the avatar layer and what a style draws as `player.avatar`) and the
   * country (`{country}`) typed for this thumbnail, in place of the data's. Kept with the project
   * like `fields`: a layout preset does not keep it. Absent: the data's.
   */
  player?: Pick<PlayerOverrides, 'avatar' | 'country'>;
  /**
   * The skin whose mod icons the thumbnail draws (a library id, as a clip's `skinId`), in the
   * style's mods row and in every Mods layer; absent: text badges. The thumbnail's own: no clip
   * of the video follows it, and it follows none. A layout preset keeps the name instead
   * (`skinName`) and never an id.
   */
  skinId?: string;
  /** Only in the thumbnail part of a saved layout preset: the name of the skin of `skinId`. */
  skinName?: string;
}

/** The limits of a design; data beyond them is refused, never cut. */
export const THUMBNAIL_LIMITS = Object.freeze({
  layers: 100,
  name: 80,
  text: 2000,
  badgeText: 200,
  manualValue: 500,
  /** How far outside the canvas a box may lie, and how large it may be, reference pixels. */
  coordinate: 4096,
  size: 8192,
});
