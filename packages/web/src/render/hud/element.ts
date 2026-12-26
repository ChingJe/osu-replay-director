/**
 * The common shape of the HUD's parts. Each part is drawn, laid out and shown or hidden on its
 * own; the HUD (`hud.ts`) makes one for each element of the layout, in the element's style
 * (`hud-styles.ts`), and places it.
 */

import type { Container } from 'pixi.js';
import type { LayoutRect, SkinIni } from '@ord/core';
import type { Layout } from '../layout.ts';
import type { MediaNeed } from '../media/asset-media.ts';
import type { PackFailure } from '../pack/undrawn.ts';
import type { SkinTextures } from '../skin-textures.ts';
import type { HudState } from '../types.ts';

/** Where the HUD is laid out: the output frame, and how sharply it is shown. */
export interface FrameLayout {
  /** The layout of the output frame, in frame pixels. */
  readonly frame: Layout;
  /**
   * Device pixels per frame pixel at which the element is shown (for rasterised text): the
   * frame's, times whatever scaling the element's placement adds.
   */
  readonly resolution: number;
}

/** What a HUD element is made from: the skin's images and its `skin.ini`. */
export interface HudSkin {
  readonly textures: SkinTextures;
  readonly ini: SkinIni;
}

/**
 * The box a part that places itself (the skin's elements, the countdown) draws in where it
 * places itself, in skin pixels, and the point of it that stays put when the layout moves and
 * scales it (`alignX`, `alignY`: 0 left or top, 1 right or bottom; the score's top right
 * corner, the combo's bottom left). Fixed for a frame and a skin, whatever is shown.
 */
export interface SkinBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly alignX: number;
  readonly alignY: number;
}

export interface HudElement {
  /** What the element draws; the HUD puts it into the scene at the element's place in the order. */
  readonly display: Container;
  /**
   * A part drawn behind the rest of the HUD's elements up to the skin's health bar (the song
   * progress pie's fill, which stable draws under the health bar and its border over it).
   */
  readonly underlay?: Container;
  /** Lays the element out in the output frame. */
  layout(frame: FrameLayout): void;
  /**
   * For a part that places itself in the frame (`display` in frame pixels): the box it draws in
   * there (see {@link SkinBox}). Absent for a widget, which draws in its own box.
   */
  naturalBox?(frame: Layout): SkinBox;
  /**
   * The lines of the text the element draws that wraps, as last drawn, in the element's own
   * coordinates (reference pixels from its top left); absent for an element with no such text.
   */
  lineBoxes?(): LayoutRect[];
  /** Why the last `update` shows nothing of a style pack's element; null or absent when it drew. */
  failure?(): PackFailure | null;
  /** The video the element shows, and whether it loops it; absent or null for one without. */
  readonly video?: Readonly<Pick<MediaNeed, 'file' | 'loop'>> | null;
  /** The keys the window's media has the pictures the element holds under; absent for one with none. */
  pictureKeys?(): readonly string[];
  /**
   * Shows the state at beatmap time `time`. What it shows must be a function of `state` and `time`
   * alone: a part may keep caches (what it drew last, to draw less), but never a value that the
   * picture depends on from one frame to the next. An export that starts in the middle of a play
   * does not update the parts for the frames it skips, and must draw what the whole export would.
   * `element-purity.test.ts` checks every style the renderer draws.
   */
  update(state: Readonly<HudState>, time: number): void;
  setVisible(visible: boolean): void;
  destroy(): void;
}

/**
 * The size of the output frame in skin pixels: the HUD is laid out in skin
 * pixels (the frame is 768 of them high) and anchored to the frame's edges.
 */
export function skinFrameSize(frame: Layout): { readonly width: number; readonly height: number } {
  return { width: frame.width / frame.skinScale, height: frame.height / frame.skinScale };
}
