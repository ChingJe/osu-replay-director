/**
 * Which scene the studio's monitor shows: the scene of the clip selected (an intro card, the
 * results, the failure card), once everything in it has appeared, while the studio is open; or,
 * during the whole-video preview, the scene the preview has reached. Both are drawn in the
 * project's scene look and theme, as the export draws them.
 */

import { BUILTIN_STYLES, resolveSceneLooks } from '@ord/core';
import type { ComponentTheme, SceneKind, SceneLook } from '@ord/core';
import { projectScenes } from '../playback/video-look.ts';
import type { Monitor } from './monitor.ts';
import { sceneClipTime } from '../render/hud/scene-huds.ts';
import type { SceneInstant, SceneMonitor } from './scene-monitor.ts';
import { sceneName, selectedScene, settledTime } from './scene-inspector.ts';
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
  /** The scene shown for the clip selected; null while the monitor shows the gameplay. */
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

  /** The scene the monitor shows for the clip selected; null for none. */
  get shown(): SceneKind | null {
    return this.selected;
  }

  /**
   * Shows the scene of the clip selected while the studio is `open`, else the gameplay; while the
   * whole video is `previewing`, the preview shows its own scenes (and hides them when it ends).
   * Called after every change of the project or the selection.
   */
  sync(open: boolean, previewing: boolean): void {
    const { state, scenes, monitor } = this.config;
    const chosen = open && !previewing ? selectedScene(state) : null;
    this.selected = chosen?.kind ?? null;
    monitor.setScene(chosen === null ? null : { kind: chosen.kind, name: sceneName(chosen.kind) });
    if (chosen === null) {
      if (!previewing) scenes.hide();
      return;
    }
    const look = this.lookOf(chosen.kind);
    const settled = settledTime(look.template, chosen.duration);
    scenes.show(
      chosen.kind,
      look,
      this.config.theme(),
      this.instant(chosen.kind, settled, chosen.duration),
    );
    this.config.wake();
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

  /** The instant `sceneTime` ms into scene `kind` of `duration`, in the project's time line. */
  private instant(kind: SceneKind, sceneTime: number, duration: number): SceneInstant {
    const fail = this.config.state.timeline.clips.find((clip) => clip.kind === 'fail');
    const effectMs = fail?.kind === 'fail' ? fail.effectMs : 0;
    return { sceneTime, duration, clipTime: sceneClipTime(kind, sceneTime, effectMs) };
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
