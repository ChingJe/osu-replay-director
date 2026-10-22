/**
 * The page background behind the library and the player's surroundings: the selected
 * beatmap's background image, blurred and dimmed per the theme's `BackdropSettings`, drawn into
 * a downscaled canvas (not `backdrop-filter`) so the cost stays flat at any blur.
 */

import type { BackdropSettings } from './themes.ts';

export interface Backdrop {
  /**
   * Shows another image (an `ord://` URL), crossfading: the old one fades out over 250 ms and
   * the new one in over 500 ms (ease-out). Null fades to the plain theme background. An image
   * that fails to load counts as null. Calls in quick succession only show the last one.
   */
  setImage(url: string | null): void;
  /** Applies other blur and dim values (the theme changed, or the user moved a slider). */
  setSettings(settings: BackdropSettings): void;
  /** Removes the canvas and stops any loading or animation. */
  dispose(): void;
}

/** Creates the backdrop as the first child of `host`, which it fills; starts with no image. */
export function createBackdrop(_host: HTMLElement, _settings: BackdropSettings): Backdrop {
  throw new Error('not implemented');
}
