/**
 * Draws the frames of an export: `PlanRenderer` (the job's time line through the compositor, as
 * the studio's preview draws it too) on a canvas of its own at the video's size (not the
 * window's, which is never shown), and reads the pixels back for the encoder.
 */

import { boardQueryOf, sceneDataWithPlayer } from '@ord/core';
import type { PlayerOverrides, SceneChoice, SceneKind, YuvLayout } from '@ord/core';
import { cardClipsOf, cardLookKey } from '@ord/core/edit';
import { resultHud } from '../playback/result-hud.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import type { GameRenderer } from '../render/renderer.ts';
import { createSceneView } from '../scenes/create-scene-view.ts';
import type { SceneView } from '../scenes/scene-view.ts';
import type { LoadedExport } from './export-load.ts';
import { PlanRenderer, createPlanGame } from './plan-renderer.ts';
import type { FrameSource } from './frame-source.ts';
import { graphicsAdapterName } from './graphics-adapter.ts';
import { createRgbaReader } from './gl-frame-reader.ts';
import type { FrameReader } from './gl-frame-reader.ts';
import { testWantsRgbaFrames } from './test-hook.ts';
import { createYuvReader } from './yuv-pack.ts';

export interface FrameRenderer {
  /** The canvas frames are drawn on, at the video's size. */
  readonly canvas: HTMLCanvasElement;
  /**
   * Draws frame `index` of the video (with its subframes). Frames are drawn in increasing order;
   * a first frame, or one that does not follow the last, is a start: the frames its playbacks
   * have been running since are gone through first, without drawing them.
   */
  render(index: number): Promise<void>;
  /**
   * Where ffmpeg's frames come from: the canvas read back top row first, as YUV 4:2:0 in
   * `layout` when the GPU can pack it (and the size suits), else as `rgba`.
   */
  frameSource(layout: YuvLayout): FrameSource;
  /**
   * What the video draws otherwise than the job says, for the user: elements in styles this
   * version does not draw (`describeStyleWarning`).
   */
  readonly warnings: readonly string[];
  /** The graphics adapter drawing the frames, as its driver names it; null when it gives no name. */
  readonly adapter: string | null;
  dispose(): void;
}

class ExportFrameRenderer implements FrameRenderer {
  readonly canvas: HTMLCanvasElement;
  private readonly host: HTMLElement;
  private readonly game: GameRenderer;
  private readonly renderer: PlanRenderer;
  private readonly scenes: ReadonlyMap<string, SceneView>;
  private readonly size: { readonly width: number; readonly height: number };
  /** The read-back of `frameSource`. */
  private reader: FrameReader | null = null;
  private disposed = false;

  constructor(
    loaded: LoadedExport,
    host: HTMLElement,
    game: GameRenderer,
    scenes: ReadonlyMap<string, SceneView>,
  ) {
    this.host = host;
    this.game = game;
    this.canvas = game.canvas;
    const { job } = loaded;
    const { width, height } = job.video;
    this.size = { width, height };
    this.scenes = scenes;
    this.renderer = new PlanRenderer(
      {
        game,
        play: loaded.play.play,
        widgets: { sources: loaded.widgets },
        facts: loaded.facts,
        size: this.size,
        fps: job.video.fps,
        motionBlur: job.video.motionBlur,
      },
      {
        timeline: job.timeline,
        theme: job.look.theme,
        absent: loaded.absent,
        offline: loaded.offline.names,
        scenes,
        sceneData: loaded.scenes?.data ?? null,
        result: resultHud(loaded.play.result, loaded.widgets, loaded.facts.play.end),
      },
    );
  }

  async render(index: number): Promise<void> {
    if (this.disposed) throw new Error('The frame renderer was disposed.');
    await this.renderer.render(index);
  }

  get warnings(): readonly string[] {
    return this.renderer.warnings;
  }

  get adapter(): string | null {
    return graphicsAdapterName(this.game.pixiRenderer.gl as WebGL2RenderingContext);
  }

  frameSource(layout: YuvLayout): FrameSource {
    this.reader?.dispose();
    // The renderer only starts on WebGL 2.
    const gl = this.game.pixiRenderer.gl as WebGL2RenderingContext;
    const { width, height } = this.size;
    const forget = (): void => this.game.pixiRenderer.resetState();
    const reader =
      (testWantsRgbaFrames() ? null : createYuvReader(gl, width, height, layout, forget)) ??
      createRgbaReader(gl, width, height, forget);
    this.reader = reader;
    return reader;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.reader?.dispose();
    this.reader = null;
    this.renderer.dispose();
    for (const view of this.scenes.values()) view.destroy();
    this.game.destroy();
    this.host.remove();
  }
}

/**
 * The cards the time line shows, one view for each look (`lookKey`) its card clips have, drawn in
 * the clip's style and options: cards of one look share a view.
 */
async function createScenes(loaded: LoadedExport): Promise<Map<string, SceneView>> {
  const views = new Map<string, SceneView>();
  const { scenes } = loaded;
  if (scenes === null) return views;
  const { job } = loaded;
  const looks = new Map<
    string,
    { kind: SceneKind; choice: SceneChoice; player: PlayerOverrides | undefined }
  >();
  for (const card of cardClipsOf(job.timeline)) {
    looks.set(cardLookKey(card), {
      kind: card.scene,
      choice: { styleId: card.styleId, options: card.options },
      player: card.player,
    });
  }
  try {
    for (const [key, { kind, choice, player }] of looks) {
      // The card shows its place on the board its own Data names, and the player as its own values
      // say.
      const data = sceneDataWithPlayer(
        scenes.dataFor(boardQueryOf(currentStyles(), { type: kind, ...choice })),
        player,
      );
      const view = await createSceneView(choice, data, job.look.theme, {
        avatar: loaded.avatarUrl,
      });
      view.layout({ width: job.video.width, height: job.video.height });
      views.set(key, view);
    }
  } catch (error) {
    for (const view of views.values()) view.destroy();
    throw error;
  }
  return views;
}

export async function createFrameRenderer(loaded: LoadedExport): Promise<FrameRenderer> {
  const { job } = loaded;
  // The canvas needs a place in the page; the window is small and never shown.
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:0;top:0;width:1px;height:1px;overflow:hidden';
  document.body.append(host);
  let game: GameRenderer | null = null;
  try {
    game = await createPlanGame({
      container: host,
      play: loaded.play.play,
      look: job.look.gameplay,
      size: job.video,
      theme: job.look.theme,
    });
    const scenes = await createScenes(loaded);
    return new ExportFrameRenderer(loaded, host, game, scenes);
  } catch (error) {
    game?.destroy();
    host.remove();
    throw error;
  }
}
