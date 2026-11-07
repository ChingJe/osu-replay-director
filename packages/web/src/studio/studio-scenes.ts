/**
 * The scenes of the studio's project as the video draws them: each card's look (the project's
 * style and options, the failure card following the failure effect unless one was chosen), how
 * much of a card shows at a moment (the fade of the elements that follow it), and when a card has
 * settled.
 */

import { BUILTIN_STYLES, resolveSceneLooks } from '@ord/core';
import type { SceneKind, SceneLook } from '@ord/core';
import type { FollowedCard } from '../geometry/layer-place.ts';
import { projectScenes } from '../playback/video-look.ts';
import { cardAlpha } from '../scenes/scene-timing.ts';
import { shownTime } from './scene-inspector.ts';
import type { StudioState } from './studio-state.ts';

export interface StudioScenesConfig {
  readonly state: StudioState;
}

export class StudioScenes {
  private readonly config: StudioScenesConfig;
  /** The project's scenes as the export draws them, and the choices they were made of. */
  private looks: {
    readonly of: unknown;
    readonly timeline: unknown;
    readonly scenes: Record<SceneKind, SceneLook>;
  } | null = null;

  constructor(config: StudioScenesConfig) {
    this.config = config;
  }

  /** How much of the card a layer follows shows (what the layout's elements over it fade with). */
  fade(card: FollowedCard): number {
    return cardAlpha(
      this.lookOf(card.scene).template,
      card.sceneTime,
      card.sceneDuration,
      card.edges,
    );
  }

  /** The time into the card clip `clip` at which all of it has appeared, none has gone and no transition is under way (`shownTime`). */
  settled(
    clip: { scene: SceneKind; start: number; duration: number },
    joins: Parameters<typeof shownTime>[2],
  ): number {
    return shownTime(this.lookOf(clip.scene).template, clip, joins);
  }

  /** Scene `kind` of the project, as the export draws it. */
  lookOf(kind: SceneKind): SceneLook {
    const project = this.config.state.project;
    const of = project.scenes;
    // The failure card may follow the time line's failure effect.
    if (this.looks?.of !== of || this.looks.timeline !== project.timeline) {
      const scenes = resolveSceneLooks(projectScenes(project), BUILTIN_STYLES).scenes;
      this.looks = { of, timeline: project.timeline, scenes };
    }
    return this.looks.scenes[kind];
  }
}
