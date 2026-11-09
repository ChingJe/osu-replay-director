/**
 * The play layers of the renderer's stage (the objects, the spinners, the flashlight and the
 * cursor, but not the background or the HUD) as one {@link LookTarget}: an effect over the play
 * (the failure effect) sinks and fades them without moving the background behind. The offset is
 * made with each layer's pivot, which the layout never sets, so that a layout placed in between
 * (the playfield moved) does not undo it.
 */

import type { Container } from 'pixi.js';
import type { LookTarget } from './types.ts';

export class PlayLook implements LookTarget {
  private offset = 0;
  private factor = 1;
  /** The opacity each layer had before the first fade. */
  private bases: number[] | null = null;
  private readonly layers: () => readonly Container[];
  private readonly stage: Container;

  /** `layers` are the play's layers now (the HUD can be replaced); `stage` is their parent. */
  constructor(stage: Container, layers: () => readonly Container[]) {
    this.stage = stage;
    this.layers = layers;
  }

  get destroyed(): boolean {
    return this.stage.destroyed;
  }

  get y(): number {
    return this.offset;
  }

  set y(pixels: number) {
    this.offset = pixels;
    // Pixels of the frame to the units of the stage, then of each layer.
    const inStage = pixels / (this.stage.scale.y || 1);
    for (const layer of this.layers()) layer.pivot.y = -inStage / (layer.scale.y || 1);
  }

  get alpha(): number {
    return this.factor;
  }

  set alpha(value: number) {
    this.factor = value;
    const layers = this.layers();
    if (value === 1) {
      const bases = this.bases ?? [];
      layers.forEach((layer, i) => {
        if (bases.length > 0) layer.alpha = bases[i] ?? 1;
      });
      this.bases = null;
      return;
    }
    this.bases ??= layers.map((layer) => layer.alpha);
    const bases = this.bases;
    layers.forEach((layer, i) => {
      layer.alpha = (bases[i] ?? 1) * value;
    });
  }
}
