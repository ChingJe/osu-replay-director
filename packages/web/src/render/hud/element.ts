/**
 * The common shape of the HUD's parts. Each part is drawn, laid out and
 * shown or hidden on its own, so that the layout editor and style files can
 * address it by its id.
 */

import type { Container } from 'pixi.js';
import { INFO_WIDGET_IDS } from '@ord/core';
import type { SkinIni } from '@ord/core';
import type { Layout } from '../layout.ts';
import type { SkinTextures } from '../skin-textures.ts';
import type { HudState } from '../types.ts';

/**
 * Every HUD element: the skin's (drawn with its images and fonts, named
 * `skin*`), the skip button and the countdown, then the application's own
 * widgets and its information widgets (`INFO_WIDGET_IDS`).
 */
export const HUD_ELEMENT_IDS = [
  'skinScore',
  'skinAccuracy',
  'skinProgress',
  'skinHealth',
  'skinCombo',
  'skinKeys',
  'skip',
  'countdown',
  'keys',
  'hitError',
  'judgements',
  'score',
  'accuracy',
  'combo',
  ...INFO_WIDGET_IDS,
] as const;

export type HudElementId = (typeof HUD_ELEMENT_IDS)[number];

/** Where the HUD is laid out: the output frame, and how sharply it is shown. */
export interface FrameLayout {
  /** The layout of the output frame, in frame pixels. */
  readonly frame: Layout;
  /** Device pixels per frame pixel at which the frame is shown (for rasterised text). */
  readonly resolution: number;
}

/** What a HUD element is made from: the skin's images and its `skin.ini`. */
export interface HudSkin {
  readonly textures: SkinTextures;
  readonly ini: SkinIni;
}

export interface HudElement {
  readonly id: HudElementId;
  /** What the element draws; the HUD puts it into the scene at the element's place in the order. */
  readonly display: Container;
  /** Places the element in the output frame. */
  layout(frame: FrameLayout): void;
  /** Shows the state at beatmap time `time`. */
  update(state: Readonly<HudState>, time: number): void;
  setVisible(visible: boolean): void;
  /** Forgets what an earlier attempt left behind (an animation in flight). */
  reset?(): void;
  destroy(): void;
}

/**
 * The size of the output frame in skin pixels: the HUD is laid out in skin
 * pixels (the frame is 768 of them high) and anchored to the frame's edges.
 */
export function skinFrameSize(frame: Layout): { readonly width: number; readonly height: number } {
  return { width: frame.width / frame.skinScale, height: frame.height / frame.skinScale };
}
