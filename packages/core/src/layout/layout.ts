/**
 * The layout of a video: every element it shows, where, how and in which scenes. One list of
 * placed elements, back to front (the order is the z-order), each an element type drawn in a
 * style with its option values, placed by a rectangle of the 1920x1080 reference frame (see
 * `resolution.ts`). The editor, the preview, the export job and layout presets all hold this
 * one shape.
 *
 * The built-in elements ({@link BUILTIN_ELEMENTS}) are the ones the renderer has always drawn,
 * under the same ids: the playfield, the skin's HUD (`skin*`, the skip button, the countdown)
 * and the info elements (pp, stars, leaderboard...). They cannot be deleted, only hidden. Elements the user adds
 * get ids of their own (`custom-1`…).
 */

import type { Anchor, LayoutRect } from './resolution.ts';
import type { ElementType, VideoScene } from '../styles/element-types.ts';
import { BUILTIN_STYLES } from '../style-pack/builtin-styles.ts';
import { defaultOptions } from '../styles/option-schema.ts';
import type { OptionValues } from '../styles/option-schema.ts';

/** An element's id: unique in its layout. */
export const ELEMENT_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** Most elements a layout holds (built-in and added, in every scene). */
export const MAX_LAYOUT_ELEMENTS = 200;
/** Most elements of the kinds the user adds (text, pictures, videos) a layout holds. */
export const MAX_ADDED_ELEMENTS = 100;
/** Longest name of an element in the layers list, characters. */
export const MAX_ELEMENT_NAME = 80;
/** How far outside the reference frame a rectangle may be, and how large, reference pixels. */
export const LAYOUT_RECT_LIMITS = Object.freeze({
  position: { min: -100_000, max: 100_000 },
  size: { min: 1, max: 100_000 },
});

export interface PlacedElement {
  id: string;
  type: ElementType;
  /** The style it is drawn in (`registry.ts`); an unknown one falls back to the type's default. */
  styleId: string;
  /** The style's option values; options left out take their defaults. */
  options: OptionValues;
  /**
   * Its box in reference pixels; null keeps the style's own place and size (the skin's place
   * for the skin's elements, the widget's default box for the application's).
   */
  rect: LayoutRect | null;
  /** See `Anchor`; `auto` by default (the editor does not offer it while every output is 16:9). */
  anchor: Anchor;
  /** Degrees clockwise about the box's centre, -180 to 180. */
  rotation: number;
  /** 0 (invisible) to 1. */
  opacity: number;
  /** Only for the editor: a locked element cannot be selected or moved on the canvas. */
  locked: boolean;
  /** The name the layers list shows; null for the type's name. */
  name: string | null;
  /** Hidden elements stay in the layout (a built-in element is hidden instead of deleted). */
  visible: boolean;
  /**
   * The scenes it shows in, at least one, each at most once (within the type's scenes). When
   * in a scene it shows depends on the time line's element spans.
   */
  scenes: VideoScene[];
}

/** The elements, back to front. */
export interface VideoLayout {
  elements: PlacedElement[];
}

/** A built-in element as the renderer has always drawn it. */
export interface BuiltinElement {
  readonly id: string;
  readonly type: ElementType;
  readonly styleId: string;
  readonly visible: boolean;
  /** The info elements' default boxes; null for what the skin or the playfield places. */
  readonly rect: LayoutRect | null;
}

function builtin(
  id: string,
  type: ElementType,
  style: string,
  visible: boolean,
  rect: LayoutRect | null = null,
): BuiltinElement {
  return Object.freeze({ id, type, styleId: `builtin:${type}.${style}`, visible, rect });
}

function box(x: number, y: number, width: number, height: number): LayoutRect {
  return Object.freeze({ x, y, width, height });
}

/**
 * The built-in elements, back to front as the renderer stacks them, with their default
 * visibility and boxes: the playfield; the skin's score, accuracy, progress pie, health bar,
 * combo and keys (hidden), the skip button and the countdown; the key overlay, hit error bar
 * and judgement counts (shown) and the score, accuracy and combo widgets (hidden); the pp,
 * progress, player info and leaderboard (shown), and the stars, BPM, strain graph and health
 * widgets (hidden).
 */
export const BUILTIN_ELEMENTS: readonly BuiltinElement[] = Object.freeze([
  builtin('playfield', 'playfield', 'stable', true),
  builtin('skinScore', 'score', 'skin', true),
  builtin('skinAccuracy', 'accuracy', 'skin', true),
  builtin('skinProgress', 'progress', 'skin', true),
  builtin('skinHealth', 'health', 'skin', true),
  builtin('skinCombo', 'combo', 'skin', true),
  builtin('skinKeys', 'keys', 'skin', false),
  builtin('skip', 'skip', 'skin', true),
  builtin('countdown', 'countdown', 'classic', true),
  builtin('keys', 'keys', 'classic', true, box(1832, 380, 72, 160)),
  builtin('hitError', 'hitError', 'game', true, box(625, 1053, 670, 27)),
  builtin('judgements', 'judgements', 'classic', true, box(1590, 394, 200, 132)),
  builtin('score', 'score', 'classic', false, box(1560, 14, 340, 70)),
  builtin('accuracy', 'accuracy', 'classic', false, box(1700, 86, 200, 44)),
  builtin('combo', 'combo', 'classic', false, box(24, 970, 220, 86)),
  builtin('pp', 'pp', 'classic', true, box(1710, 134, 190, 40)),
  builtin('stars', 'stars', 'classic', false, box(24, 206, 130, 36)),
  builtin('bpm', 'bpm', 'classic', false, box(164, 206, 130, 36)),
  builtin('strainGraph', 'strainGraph', 'classic', false, box(560, 1000, 800, 60)),
  builtin('leaderboard', 'leaderboard', 'classic', true, box(24, 290, 280, 216)),
  builtin('playerInfo', 'playerInfo', 'classic', true, box(24, 126, 300, 72)),
  builtin('health', 'health', 'classic', false, box(24, 24, 460, 14)),
  builtin('progress', 'progress', 'classic', true, box(24, 78, 340, 28)),
]);

/** A built-in element at its defaults (every option of its style given), in the gameplay. */
export function placedBuiltin(element: BuiltinElement): PlacedElement {
  return {
    id: element.id,
    type: element.type,
    styleId: element.styleId,
    options: defaultOptions(BUILTIN_STYLES.get(element.styleId)!.options),
    rect: element.rect === null ? null : { ...element.rect },
    anchor: 'auto',
    rotation: 0,
    opacity: 1,
    locked: false,
    name: null,
    visible: element.visible,
    scenes: ['gameplay'],
  };
}

/** Every built-in element at its defaults: what a video looked like before layouts. */
export function defaultLayout(): VideoLayout {
  return { elements: BUILTIN_ELEMENTS.map(placedBuiltin) };
}
