/**
 * What a scene's view offers the player's preview and the export: a display to put on a stage,
 * laid out for the output's frame and drawn at any instant of the scene. `ScenePackView` is the
 * implementation; the preview, the export and the test harness depend on this narrow surface
 * only, so what draws a scene can change without touching them.
 */

import type { Container } from 'pixi.js';

export interface SceneView {
  /** What the scene draws, in the frame's pixels; the caller puts it on its stage. */
  readonly display: Container;
  /** Lays the scene out for an output frame of this size. */
  layout(frame: { width: number; height: number }): void;
  /** Shows the scene at `sceneTime` (ms since its start) of a scene lasting `duration` ms. */
  update(sceneTime: number, duration: number): void;
  destroy(): void;
}
