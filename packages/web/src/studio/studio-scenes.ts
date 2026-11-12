/**
 * The scenes of the studio's project as the video draws them: each card's look (the project's
 * style and options), and when a card has settled.
 */

import { BUILTIN_STYLES, resolveSceneLooks } from '@ord/core';
import type { SceneKind, SceneLook } from '@ord/core';
import { settledTime } from './scene-inspector.ts';
import type { StudioState } from '../project/studio-state.ts';

export interface StudioScenesConfig {
  readonly state: StudioState;
}

export class StudioScenes {
  private readonly config: StudioScenesConfig;
  /** The project's scenes as the export draws them, and the choices they were made of. */
  private looks: {
    readonly of: unknown;
    readonly scenes: Record<SceneKind, SceneLook>;
  } | null = null;

  constructor(config: StudioScenesConfig) {
    this.config = config;
  }

  /** The time into the card clip `clip` at which all of it has appeared and none has gone (`settledTime`). */
  settled(clip: { scene: SceneKind; duration: number }): number {
    return settledTime(this.lookOf(clip.scene).template, clip.duration);
  }

  /** Scene `kind` of the project, as the export draws it. */
  lookOf(kind: SceneKind): SceneLook {
    const of = this.config.state.project.scenes;
    if (this.looks?.of !== of) {
      this.looks = { of, scenes: resolveSceneLooks(of, BUILTIN_STYLES).scenes };
    }
    return this.looks.scenes[kind];
  }
}
