/**
 * The scenes of the video on the studio's monitor: a scene clip that is selected, or one the
 * whole-video preview reaches, is drawn by the scene renderer itself (as the export draws it) in
 * place of the gameplay, from the play's own data, in the project's scene look and theme.
 *
 * The play's scene data is made once, when a scene is first shown: from the playback's run of the
 * whole play, the widgets' sources (the pp, the player's profile) and, with the osu! API, the
 * website's beatmap, the player's best scores and avatar, as an export of the play gets them.
 * Data that could not be made is not tried again until the playback session changes. Views are
 * made once per look and kept until the look changes.
 */

import type { ComponentTheme, PlayExtent, SceneData, SceneKind, SceneLook } from '@ord/core';
import { playSceneInput } from '../export/scene-play.ts';
import { call } from '../ipc.ts';
import type { PlayTarget } from '../playback/load.ts';
import type { PlaybackSession } from '../playback/session.ts';
import { difficultyMd5 } from '../playback/widget-sources.ts';
import { resultHud } from '../playback/result-hud.ts';
import type { GameRenderer } from '../render/renderer.ts';
import type { HudState } from '../render/types.ts';
import { buildSceneData } from '../scenes/build-scene-data.ts';
import { loadSceneOnline } from '../scenes/scene-sources.ts';
import { createSceneView } from '../scenes/scene-view.ts';
import type { SceneView } from '../scenes/scene-view.ts';
import type { PlaybackSetup } from '../playback/playback-setup.ts';

/**
 * The play's scene data, the player's avatar (a blob URL, revoked when it is not needed), and
 * the HUD the layout's elements of the scenes show (the play's result) with its beatmap time.
 */
export interface PlayScenes {
  readonly data: SceneData;
  readonly avatarUrl: string | null;
  readonly hud: Readonly<HudState>;
  readonly hudTime: number;
}

/** How long the widgets' sources are waited for (they load with the playback), ms. */
const SOURCES_WAIT_MS = 20_000;
const SOURCES_POLL_MS = 100;

/**
 * Makes the scene data of the play `setup` plays (`session` is the current one: Auto's is made
 * again when Auto is), as an export of it would: null when it cannot be made, or when `signal`
 * aborts first.
 */
export async function loadPlayScenes(parts: {
  readonly setup: Pick<PlaybackSetup, 'data' | 'rules' | 'replay'>;
  readonly target: PlayTarget;
  readonly extent: PlayExtent;
  readonly signal: AbortSignal;
  session(): PlaybackSession | null;
}): Promise<PlayScenes | null> {
  const { signal } = parts;
  const started = performance.now();
  let session = parts.session();
  while (session?.widgetSources == null) {
    if (signal.aborted || performance.now() - started > SOURCES_WAIT_MS) return null;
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
  if (signal.aborted) {
    if (avatarUrl !== null) URL.revokeObjectURL(avatarUrl);
    return null;
  }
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
  if (signal.aborted) {
    if (avatarUrl !== null) URL.revokeObjectURL(avatarUrl);
    return null;
  }
  return {
    data: sceneData,
    avatarUrl,
    hud: resultHud(session.result, widgets, parts.extent.end),
    hudTime: parts.extent.end,
  };
}

export interface SceneMonitorConfig {
  /**
   * Makes the play's scene data (called once, and again only after it failed and `source`
   * changed); `signal` aborts when the monitor is destroyed.
   */
  load(signal: AbortSignal): Promise<PlayScenes | null>;
  /** What the scene data is made from now (the playback session), compared by identity. */
  source(): unknown;
  /** The playback's renderer now; null while there is none. */
  renderer(): GameRenderer | null;
  /** Draws the picture again (the playback may be paused). */
  redraw(): void;
}

/** An instant of a scene: ms into it, of how long it lasts, and the time in its clip. */
export interface SceneInstant {
  readonly sceneTime: number;
  readonly duration: number;
  /** The time in the scene's clip (`sceneClipTime`), which the layout's elements show. */
  readonly clipTime: number;
  /** How much of the scene's card shows (`cardAlpha`), which the layout's elements fade with. */
  readonly alpha: number;
}

interface Shown {
  readonly kind: SceneKind;
  readonly key: string;
  readonly at: SceneInstant;
}

export class SceneMonitor {
  private readonly config: SceneMonitorConfig;
  private scenes: Promise<PlayScenes | null> | null = null;
  private loaded: PlayScenes | null = null;
  /** The source the scene data last failed to be made from; it is not tried again from it. */
  private failed: { readonly source: unknown } | null = null;
  private readonly abort = new AbortController();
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
   * Shows scene `kind` in `look` and `theme` at the instant `at`, with the layout's elements of
   * the scene over it. Returns whether it is drawn on the next frame (false while its view is
   * still being made; the picture is drawn again once it is).
   */
  show(
    kind: SceneKind,
    look: SceneLook,
    theme: Readonly<ComponentTheme>,
    at: SceneInstant,
  ): boolean {
    // The template follows from the style, so the look is known by its style and options.
    const key = JSON.stringify([kind, look.styleId, look.options, theme]);
    this.wanted = { kind, key, at };
    const view = this.ready.get(key);
    if (view !== undefined) {
      this.cover(kind, view, at);
      return true;
    }
    // Another scene is not left on the picture while this one is made (an earlier look of this
    // one stays until then).
    if (this.coverKind !== null && this.coverKind !== kind) this.uncover();
    if (!this.views.has(key)) {
      const making = this.make(look, theme);
      this.views.set(key, making);
      void making.then((made) => this.made(kind, key, making, made));
    }
    return false;
  }

  /**
   * Takes the view `making` made for `key`: shown when it is still wanted, else dropped (a look
   * asked for again is made again). One not made is tried again when it is asked for again.
   */
  private made(
    kind: SceneKind,
    key: string,
    making: Promise<SceneView | null>,
    made: SceneView | null,
  ): void {
    const current = this.views.get(key) === making;
    const wanted = this.wanted;
    if (made === null || this.destroyed || !current || wanted?.key !== key) {
      if (current) this.views.delete(key);
      made?.destroy();
      return;
    }
    this.ready.set(key, made);
    this.forget(kind, key);
    this.cover(kind, made, wanted.at);
    this.config.redraw();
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
    this.abort.abort();
    this.hide();
    for (const view of this.ready.values()) view.destroy();
    this.ready.clear();
    this.views.clear();
    if (this.loaded?.avatarUrl) URL.revokeObjectURL(this.loaded.avatarUrl);
  }

  private cover(kind: SceneKind, view: SceneView, at: SceneInstant): void {
    const renderer = this.config.renderer();
    if (renderer === null) return;
    if (this.covered !== null && this.covered !== renderer) this.covered.setCover(null);
    view.update(at.sceneTime, at.duration);
    // The views are made once the play's scenes are loaded: so is what their elements show.
    const scenes = this.loaded;
    renderer.setCover(
      view,
      scenes === null
        ? null
        : {
            scene: kind,
            state: scenes.hud,
            time: scenes.hudTime,
            clipTime: at.clipTime,
            alpha: at.alpha,
          },
    );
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

  /**
   * The play's scene data and the player's avatar, as the scenes show them (the thumbnail shows
   * them too): made once; null when they cannot be (now, or from this source).
   */
  playScenes(): Promise<PlayScenes | null> {
    if (this.scenes !== null) return this.scenes;
    const source = this.config.source();
    if (this.failed !== null && this.failed.source === source) return Promise.resolve(null);
    const failed = (): null => {
      this.failed = { source };
      this.scenes = null;
      return null;
    };
    this.scenes = this.config.load(this.abort.signal).then(
      (scenes) => {
        if (this.destroyed) {
          if (scenes?.avatarUrl) URL.revokeObjectURL(scenes.avatarUrl);
          return null;
        }
        if (scenes === null) return failed();
        this.loaded = scenes;
        return scenes;
      },
      (error: unknown) => {
        console.error('The scenes cannot be shown:', error);
        return failed();
      },
    );
    return this.scenes;
  }

  private async make(look: SceneLook, theme: Readonly<ComponentTheme>): Promise<SceneView | null> {
    const scenes = await this.playScenes();
    if (scenes === null || this.destroyed) return null;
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
