/**
 * Draws a scene (`SceneTemplate` with its `SceneData`) with PixiJS at any instant of the scene,
 * for the player's preview and the export alike: a pure function of the scene time (no real-time
 * animation), laid out in the 1920x1080 frame and scaled to the output's height like the
 * widgets. Text uses the widgets' fonts (Inter, and the display font for titles); images are the
 * beatmap's background (blurred and dimmed per the template) and the player's avatar (a blob URL
 * of `osuApi.avatar`). Elements whose data is missing are not drawn.
 */

import type { Container } from 'pixi.js';
import type { SceneData, SceneStyle, SceneTemplate } from '@ord/core';

export interface SceneView {
  /** What the scene draws, in the frame's pixels; the caller puts it on its stage. */
  readonly display: Container;
  /** Lays the scene out for an output frame of this size. */
  layout(frame: { width: number; height: number }): void;
  /** Shows the scene at `sceneTime` (ms since its start) of a scene lasting `duration` ms. */
  update(sceneTime: number, duration: number): void;
  destroy(): void;
}

/** Loads the images the scene needs and creates its view. */
export function createSceneView(
  template: SceneTemplate,
  data: SceneData,
  style: SceneStyle,
  images: { background: string | null; avatar: string | null },
): Promise<SceneView> {
  void template;
  void data;
  void style;
  void images;
  return Promise.reject(new Error('not implemented'));
}
