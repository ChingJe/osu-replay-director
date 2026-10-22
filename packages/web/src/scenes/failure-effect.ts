/**
 * The failure effect over the gameplay at the fail, drawn on top of (and changing) the
 * renderer's picture, at `progress` 0–1 of `FailureSettings.effectMs`:
 *
 * - `classic` (as the game): time slows to a stop (the gameplay is drawn at
 *   `at + effectMs × clockRate × (progress − progress² / 2)`, so its speed falls linearly to 0),
 *   the playfield sinks (down by 0–20 % of the frame's height, ease-in) and fades, with a red
 *   tint rising to 40 %.
 * - `freeze`: the frame at the fail, desaturated over the first 300 ms, then a FAILED stamp lands
 *   (scale 1.6 → 1 with a slight rotation, 250 ms) and stays, with the progress reached under it.
 *
 * The failure card that may follow is a scene (`failCard` template).
 */

import type { Container } from 'pixi.js';
import type { FailureStyle } from '@ord/core';

export interface FailureEffect {
  readonly display: Container;
  /**
   * The beatmap time the gameplay should be drawn at for `progress` (classic: slowing down from
   * `at`; freeze: `at`).
   */
  gameplayTime(at: number, progress: number, effectMs: number, clockRate: number): number;
  /** Applies the effect at `progress` to `gameplay` (the renderer's stage) and draws its overlay. */
  update(gameplay: Container, progress: number, frame: { width: number; height: number }): void;
  destroy(): void;
}

export function createFailureEffect(style: FailureStyle): FailureEffect {
  void style;
  throw new Error('not implemented');
}
