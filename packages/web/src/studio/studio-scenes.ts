/**
 * Which scene the studio's monitor shows: the card under the playhead (an intro card, the results,
 * the failure card), drawn in the project's scene look and theme as the export draws it, or, during
 * the whole-video preview, the card the preview has reached.
 */

import { BUILTIN_STYLES, resolveSceneLooks } from '@ord/core';
import type { ComponentTheme, SceneKind, SceneLook } from '@ord/core';
import { projectScenes } from '../playback/video-look.ts';
import { cardAlpha } from '../scenes/scene-timing.ts';
import type { Monitor } from './monitor.ts';
import type { SceneInstant, SceneMonitor } from './scene-monitor.ts';
import { settledTime } from './scene-inspector.ts';
import { sceneName } from './timeline/labels.ts';
import type { StudioState } from './studio-state.ts';

export interface StudioScenesConfig {
  readonly state: StudioState;
  readonly scenes: SceneMonitor;
  /** The project's component theme as the video has it. */
  theme(): Readonly<ComponentTheme>;
  readonly monitor: Pick<Monitor, 'setScene'>;
  /** Draws the picture again. */
  wake(): void;
}

export class StudioScenes {
  private readonly config: StudioScenesConfig;
  /** The scene the monitor shows for the playhead; null while it shows the gameplay. */
  private selected: SceneKind | null = null;
  /** The project's scenes as the export draws them, and the choices they were made of. */
  private looks: {
    readonly of: unknown;
    readonly timeline: unknown;
    readonly scenes: Record<SceneKind, SceneLook>;
  } | null = null;

  constructor(config: StudioScenesConfig) {
    this.config = config;
  }

  /** The scene the monitor shows for the playhead; null for none. */
  get shown(): SceneKind | null {
    return this.selected;
  }

  /**
   * Shows scene `kind` `sceneTime` ms into a card of `duration` for the playhead (the studio is
   * open and no preview runs), or, with null, the gameplay again.
   */
  showStill(card: { kind: SceneKind; sceneTime: number; duration: number } | null): void {
    const { scenes, monitor } = this.config;
    this.selected = card?.kind ?? null;
    monitor.setScene(card === null ? null : { kind: card.kind, name: sceneName(card.kind) });
    if (card === null) {
      scenes.hide();
      return;
    }
    scenes.show(
      card.kind,
      this.lookOf(card.kind),
      this.config.theme(),
      this.instant(card.kind, card.sceneTime, card.duration),
    );
    this.config.wake();
  }

  /** How much of the card a layer follows shows (what the layout's elements over it fade with). */
  fade(card: { scene: SceneKind; sceneTime: number; sceneDuration: number }): number {
    return cardAlpha(this.lookOf(card.scene).template, card.sceneTime, card.sceneDuration);
  }

  /** The time into a card of `duration` ms at which all of it has appeared and none has gone. */
  settled(kind: SceneKind, duration: number): number {
    return settledTime(this.lookOf(kind).template, duration);
  }

  /** Shows scene `kind` `sceneTime` ms into a scene of `duration` (the preview); whether drawn. */
  showAt(kind: SceneKind, sceneTime: number, duration: number): boolean {
    return this.config.scenes.show(
      kind,
      this.lookOf(kind),
      this.config.theme(),
      this.instant(kind, sceneTime, duration),
    );
  }

  /** The instant `sceneTime` ms into scene `kind` of `duration`. */
  private instant(kind: SceneKind, sceneTime: number, duration: number): SceneInstant {
    return {
      sceneTime,
      duration,
      clipTime: sceneTime,
      alpha: cardAlpha(this.lookOf(kind).template, sceneTime, duration),
    };
  }

  /** Scene `kind` of the project, as the export draws it. */
  private lookOf(kind: SceneKind): SceneLook {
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
