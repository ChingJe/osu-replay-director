/**
 * The scenes of the video on the studio's monitor: a scene clip that is selected, or one the
 * whole-video preview reaches, is drawn by the scene renderer itself (as the export draws it) in
 * place of the gameplay, from the play's own data, in the project's scene look and theme.
 *
 * The play's scene data is made once, when a scene is first shown: from the playback's run of the
 * whole play, the widgets' sources (the pp, the player's profile) and, with the osu! API, the
 * website's beatmap, the player's best scores and avatar, as an export of the play gets them.
 * Views are made once per look and kept until the look changes.
 */

import type { ComponentTheme, PlayExtent, SceneData, SceneKind, SceneLook } from '@ord/core';
import { playSceneInput } from '../export/scene-play.ts';
import { call } from '../ipc.ts';
import type { PlayTarget } from '../playback/load.ts';
import type { PlaybackSession } from '../playback/session.ts';
import { difficultyMd5 } from '../playback/widget-sources.ts';
import type { GameRenderer } from '../render/renderer.ts';
import { buildSceneData } from '../scenes/build-scene-data.ts';
import { loadSceneOnline } from '../scenes/scene-sources.ts';
import { createSceneView } from '../scenes/scene-view.ts';
import type { SceneView } from '../scenes/scene-view.ts';
import type { PlaybackSetup } from '../playback/playback-setup.ts';

/** The play's scene data and the player's avatar (a blob URL, revoked when it is not needed). */
export interface PlayScenes {
  readonly data: SceneData;
  readonly avatarUrl: string | null;
}

/** How long the widgets' sources are waited for (they load with the playback), ms. */
const SOURCES_WAIT_MS = 20_000;
const SOURCES_POLL_MS = 100;

/**
 * Makes the scene data of the play `setup` plays (`session` is the current one: Auto's is made
 * again when Auto is), as an export of it would: null when it cannot be made.
 */
export async function loadPlayScenes(parts: {
  readonly setup: Pick<PlaybackSetup, 'data' | 'rules' | 'replay'>;
  readonly target: PlayTarget;
  readonly extent: PlayExtent;
  session(): PlaybackSession | null;
}): Promise<PlayScenes | null> {
  const started = performance.now();
  let session = parts.session();
  while (session?.widgetSources == null) {
    if (performance.now() - started > SOURCES_WAIT_MS) return null;
    await new Promise((resolve) => setTimeout(resolve, SOURCES_POLL_MS));
    session = parts.session();
  }
  const widgets = session.widgetSources!;
  const { data, rules, replay } = parts.setup;
  const [md5, online] = await Promise.all([
    replay?.beatmapMd5 ?? difficultyMd5(parts.target),
    call('osuApi.status', {}).then(
      (status) => status.state === 'connected',
      () => false,
    ),
  ]);
  const { onlineBeatmap, topPlays, avatarUrl } = await loadSceneOnline(
    widgets,
    md5 ?? '',
    online && md5 !== null,
  );
  const sceneData = await buildSceneData({
    widgets,
    ...playSceneInput({
      play: { data, rules, replay },
      result: session.result,
      extent: parts.extent,
    }),
    onlineBeatmap,
    topPlays,
  });
  return { data: sceneData, avatarUrl };
}

export interface SceneMonitorConfig {
  /** Makes the play's scene data (called once, and again only after it failed). */
  load(): Promise<PlayScenes | null>;
  /** The playback's renderer now; null while there is none. */
  renderer(): GameRenderer | null;
  /** Draws the picture again (the playback may be paused). */
  redraw(): void;
}

interface Shown {
  readonly kind: SceneKind;
  readonly key: string;
  sceneTime: number;
  duration: number;
}

export class SceneMonitor {
  private readonly config: SceneMonitorConfig;
  private scenes: Promise<PlayScenes | null> | null = null;
  private loaded: PlayScenes | null = null;
  /** The view of each look made, by its key. */
  private readonly views = new Map<string, Promise<SceneView | null>>();
  private readonly ready = new Map<string, SceneView>();
  /** What should show now; null: the gameplay. */
  private wanted: Shown | null = null;
  /** The renderer the scene covers now, and the view it shows. */
  private covered: GameRenderer | null = null;
  private coverView: SceneView | null = null;
  private coverKind: SceneKind | null = null;
  private destroyed = false;

  constructor(config: SceneMonitorConfig) {
    this.config = config;
  }

  /**
   * Shows scene `kind` in `look` and `theme`, `sceneTime` ms into a scene lasting `duration` ms.
   * Returns whether it is drawn on the next frame (false while its view is still being made; the
   * picture is drawn again once it is).
   */
  show(
    kind: SceneKind,
    look: SceneLook,
    theme: Readonly<ComponentTheme>,
    sceneTime: number,
    duration: number,
  ): boolean {
    const key = JSON.stringify([kind, look, theme]);
    this.wanted = { kind, key, sceneTime, duration };
    const view = this.ready.get(key);
    if (view !== undefined) {
      this.cover(kind, view, sceneTime, duration);
      return true;
    }
    // Another scene is not left on the picture while this one is made (an earlier look of this
    // one stays until then).
    if (this.coverKind !== null && this.coverKind !== kind) this.uncover();
    if (!this.views.has(key)) {
      this.views.set(key, this.make(look, theme));
      void this.views.get(key)!.then((made) => {
        if (made === null || this.destroyed) return;
        this.ready.set(key, made);
        this.forget(kind, key);
        const wanted = this.wanted;
        if (wanted?.key === key) {
          this.cover(kind, made, wanted.sceneTime, wanted.duration);
          this.config.redraw();
        }
      });
    }
    return false;
  }

  /** Shows the gameplay again. */
  hide(): void {
    this.wanted = null;
    this.uncover();
  }

  private uncover(): void {
    if (this.covered === null) return;
    this.covered.setCover(null);
    this.covered = null;
    this.coverView = null;
    this.coverKind = null;
    this.config.redraw();
  }

  destroy(): void {
    this.destroyed = true;
    this.hide();
    for (const view of this.ready.values()) view.destroy();
    this.ready.clear();
    this.views.clear();
    if (this.loaded?.avatarUrl) URL.revokeObjectURL(this.loaded.avatarUrl);
  }

  private cover(kind: SceneKind, view: SceneView, sceneTime: number, duration: number): void {
    const renderer = this.config.renderer();
    if (renderer === null) return;
    if (this.covered !== null && this.covered !== renderer) this.covered.setCover(null);
    view.update(sceneTime, duration);
    renderer.setCover(view);
    this.covered = renderer;
    this.coverView = view;
    this.coverKind = kind;
  }

  /** Drops the views of other looks of `kind` (an earlier style or theme) than `keep`. */
  private forget(kind: SceneKind, keep: string): void {
    const prefix = `${JSON.stringify([kind]).slice(0, -1)},`;
    for (const [key, view] of this.ready) {
      if (key === keep || !key.startsWith(prefix)) continue;
      if (this.coverView === view) this.uncover();
      this.ready.delete(key);
      this.views.delete(key);
      view.destroy();
    }
  }

  private async make(look: SceneLook, theme: Readonly<ComponentTheme>): Promise<SceneView | null> {
    this.scenes ??= this.config.load().then(
      (scenes) => {
        if (scenes === null) this.scenes = null;
        this.loaded = scenes;
        return scenes;
      },
      (error: unknown) => {
        console.error('The scenes cannot be shown:', error);
        this.scenes = null;
        return null;
      },
    );
    const scenes = await this.scenes;
    if (scenes === null || this.destroyed) {
      this.views.clear();
      return null;
    }
    try {
      const view = await createSceneView(look, scenes.data, theme, {
        background: scenes.data.beatmap.backgroundUrl,
        avatar: scenes.avatarUrl,
      });
      if (this.destroyed) {
        view.destroy();
        return null;
      }
      return view;
    } catch (error) {
      console.error('The scene cannot be drawn:', error);
      return null;
    }
  }
}
