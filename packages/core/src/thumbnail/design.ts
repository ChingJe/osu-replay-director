/**
 * Video thumbnails: a still picture of 1280×720 reference pixels made of elements drawn back
 * to front (the beatmap's background, text, rectangles, a status badge, the mods, pictures),
 * filled in from a play's data with the text tokens (`{player}`, `{pp}`…). A design is the
 * layout and the styling only; the data comes from a source each time it is drawn, so that
 * one design (a layout preset's thumbnail part) gives every play its own thumbnail.
 *
 * Colours are `#rrggbb` in lower case, or `accent`: the accent of the video's component theme,
 * shared with its widgets and scenes.
 */

import type { AssetRef } from '../asset-refs.ts';
import type { ExportBeatmap } from '../export/job.ts';
import type { TextToken } from '../text-template.ts';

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

/** The kinds of picture a design can show from the asset folder (still pictures only). */
export const THUMBNAIL_IMAGE_TYPES = ['png', 'jpeg', 'webp'] as const;

interface ElementBase {
  /** Unique in the design; a template's elements keep the template's ids. */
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

export interface BackgroundElement extends ElementBase {
  type: 'bg';
  /** The beatmap's own background, or a picture of the asset folder. */
  source: 'beatmap' | AssetRef;
  /** How much darker it is drawn, 0–1. */
  dim: number;
  blur: number;
  /** 1 fills the canvas; more crops into the middle. */
  zoom: number;
  vignette: boolean;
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
  BackgroundElement | TextElement | RectElement | BadgeElement | ModsElement | ImageElement;
export type ThumbnailElementType = ThumbnailElement['type'];

/** Where a token's value comes from: the data source, or what the user typed. */
export type FieldSource = { kind: 'source' } | { kind: 'manual'; value: string };

export interface ThumbnailDesign {
  /** The template it started from (`bold`, `minimal`, `stats-panel`, or one of a later version). */
  templateId: string;
  /** Back to front; a background, if any, is first. */
  elements: ThumbnailElement[];
  /** Each token's source; a token not listed comes from the data source. */
  fields: Partial<Record<TextToken, FieldSource>>;
}

/**
 * Whose data a thumbnail shows (it belongs to a project, never to a layout preset): the project's own
 * play, another replay of the library (its stats as the library lists them), or a beatmap only
 * (the player's and the score's tokens are then empty until typed in).
 */
export type ThumbnailSource =
  | { kind: 'project' }
  | { kind: 'replay'; replayId: string }
  | { kind: 'beatmap'; beatmap: ExportBeatmap };

/** The limits of a design; data beyond them is refused, never cut. */
export const THUMBNAIL_LIMITS = Object.freeze({
  elements: 100,
  name: 80,
  text: 2000,
  badgeText: 200,
  manualValue: 500,
  /** How far outside the canvas a box may lie, and how large it may be, reference pixels. */
  coordinate: 4096,
  size: 8192,
});
