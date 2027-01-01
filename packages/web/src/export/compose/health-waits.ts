/**
 * An underlaid element before the skin's health bar draws its front after the bar: each play's
 * elements wait for the bar of their own play.
 */

import type { Layer, PlayNumber } from '@ord/core/edit';

type Draw = () => void;

export class HealthWaits {
  /** Where the last health bar of each play stands among the layers. */
  readonly #bars = new Map<PlayNumber, number>();
  readonly #waiting = new Map<PlayNumber, Draw[]>();

  /** `barOf` gives the play whose health bar a layer is; null for any other layer. */
  constructor(layers: readonly Layer[], barOf: (layer: Layer) => PlayNumber | null) {
    layers.forEach((layer, index) => {
      const play = barOf(layer);
      if (play !== null) this.#bars.set(play, index);
    });
  }

  /** Whether a front of `play` at `index` has a health bar still to wait for. */
  waits(play: PlayNumber, index: number): boolean {
    return index < (this.#bars.get(play) ?? -1);
  }

  hold(play: PlayNumber, draw: Draw): void {
    const list = this.#waiting.get(play);
    if (list === undefined) this.#waiting.set(play, [draw]);
    else list.push(draw);
  }

  /** Draws what waits for the bar of `play`. */
  release(play: PlayNumber): void {
    for (const draw of this.#waiting.get(play)?.splice(0) ?? []) draw();
  }

  releaseAll(): void {
    for (const play of this.#waiting.keys()) this.release(play);
  }
}

/** For what is drawn on its own, with no bar to wait for. */
export const NOTHING_WAITS = new HealthWaits([], () => null);
