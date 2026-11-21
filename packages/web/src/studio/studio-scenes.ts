/**
 * The scenes of the studio's project as the video draws them: each card's look (the project's
 * style and options).
 */

import { resolveSceneLooks } from '@ord/core';
import type { SceneChoice, SceneKind } from '@ord/core';
import { currentStyles, installedPacks } from '../render/pack/installed-packs.ts';
import type { StudioState } from '../project/studio-state.ts';

export interface StudioScenesConfig {
  readonly state: StudioState;
}

export class StudioScenes {
  private readonly config: StudioScenesConfig;
  /** The project's scenes as the export draws them, and what they were made of. */
  private looks: {
    readonly of: unknown;
    readonly packs: unknown;
    readonly scenes: Record<SceneKind, SceneChoice>;
  } | null = null;

  constructor(config: StudioScenesConfig) {
    this.config = config;
  }

  /** Scene `kind` of the project, as the export draws it. */
  lookOf(kind: SceneKind): SceneChoice {
    const of = this.config.state.project.scenes;
    const packs = installedPacks();
    if (this.looks?.of !== of || this.looks.packs !== packs) {
      this.looks = { of, packs, scenes: resolveSceneLooks(of, currentStyles()).scenes };
    }
    return this.looks.scenes[kind];
  }
}
