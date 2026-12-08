/** How a live renderer draws one moment of the play when another renderer may draw it. */

import type { GameRenderer } from './renderer.ts';
import type { LookOptions } from './types.ts';

/** How a play is drawn at one moment: the cursor's size and whether 300s show. */
export type PlayDrawLook = Pick<LookOptions, 'cursorSize' | 'automaticCursorSize'> & {
  hideHit300: boolean;
};

/** What a live renderer draws a moment of the play with (see `GameRenderer.setPlayRouting`). */
export interface PlayRoute {
  /**
   * The renderer that draws the play in the skin the moment has: one sharing this renderer's WebGL
   * context (`RendererConfig.sharedRenderer`, not fixed-size); null: this one draws it.
   */
  readonly game: GameRenderer | null;
  /** How the play is drawn: its cursor and its 300s. */
  readonly look: PlayDrawLook;
  /** The background's dimming (0–1) and blur (frame pixels). */
  readonly background: { readonly dim: number; readonly blur: number };
}
