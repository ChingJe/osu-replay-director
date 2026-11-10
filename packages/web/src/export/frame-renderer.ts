/**
 * Draws the frames of an export: `PlanRenderer` (the job's time line through the compositor, as
 * the studio's preview draws it too) on a canvas of its own at the video's size (not the
 * window's, which is never shown), and reads the pixels back for the encoder.
 */

import type { SceneKind, YuvLayout } from '@ord/core';
import { resultHud } from '../playback/result-hud.ts';
import type { GameRenderer } from '../render/renderer.ts';
import { createSceneView } from '../scenes/scene-view.ts';
import type { SceneView } from '../scenes/scene-view.ts';
import type { LoadedExport } from './export-load.ts';
import { PlanRenderer, createPlanGame } from './plan-renderer.ts';
import { createProfiler } from './export-profile.ts';
import type { ExportProfiler } from './export-profile.ts';
import type { FrameSource } from './frame-source.ts';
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
   * `layout` when the GPU can pack it (and the size suits), else as `rgba`. A frame's array is
   * reused two reads later: a frame may still be on its way while the next is read, never two.
   */
  frameSource(layout: YuvLayout): FrameSource;
  /**
   * What the video draws otherwise than the job says, for the user: elements in styles this
   * version does not draw (`describeStyleWarning`).
   */
  readonly warnings: readonly string[];
  dispose(): void;
}

class ExportFrameRenderer implements FrameRenderer {
  readonly canvas: HTMLCanvasElement;
  private readonly host: HTMLElement;
  private readonly game: GameRenderer;
  private readonly renderer: PlanRenderer;
  private readonly scenes: ReadonlyMap<SceneKind, SceneView>;
  private readonly size: { readonly width: number; readonly height: number };
  /** The read-back of `frameSource`. */
  private readback: { reader: FrameReader } | null = null;
  private readonly profiler: ExportProfiler;
  private disposed = false;

  constructor(
    loaded: LoadedExport,
    host: HTMLElement,
    game: GameRenderer,
    scenes: ReadonlyMap<SceneKind, SceneView>,
    profiler: ExportProfiler,
  ) {
    this.profiler = profiler;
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
        layout: job.look.layout,
        theme: job.look.theme,
        sceneLooks: job.look.scenes,
        assets: job.look.assets,
        absent: loaded.absent,
        offline: loaded.offline.names,
        scenes,
        sceneData: loaded.scenes,
        result: resultHud(loaded.play.result, loaded.widgets, loaded.facts.play.end),
        preview: false,
        range: job.output.range,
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

  frameSource(layout: YuvLayout): FrameSource {
    this.readback?.reader.dispose();
    // The renderer only starts on WebGL 2.
    const gl = this.game.pixiRenderer.gl as WebGL2RenderingContext;
    const { width, height } = this.size;
    const forget = (): void => this.game.pixiRenderer.resetState();
    const reader =
      (testWantsRgbaFrames() ? null : createYuvReader(gl, width, height, layout, forget)) ??
      createRgbaReader(gl, width, height, forget);
    // Kept between frames: at 1080p an `rgba` frame is 8 MB, too much to allocate for every
    // frame. Two frames turn about because the encoder reads the next frame while the one
    // before is still being sent to the main process.
    const frames: [Uint8Array, Uint8Array] = [
      new Uint8Array(reader.frameBytes),
      new Uint8Array(reader.frameBytes),
    ];
    this.readback = { reader };
    let next: 0 | 1 = 0;
    return {
      format: reader.format,
      read: () => {
        const pixels = frames[next];
        next = next === 0 ? 1 : 0;
        // Measuring: the wait for the drawing to finish on the GPU is told from the copy that follows.
        if (this.profiler.enabled) this.profiler.time('gpu', () => gl.finish());
        this.profiler.time('readback', () => reader.read(pixels));
        return pixels.buffer as ArrayBuffer;
      },
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.readback?.reader.dispose();
    this.readback = null;
    this.renderer.dispose();
    for (const view of this.scenes.values()) view.destroy();
    this.game.destroy();
    this.host.remove();
  }
}

/** The scenes the time line shows, drawn in the job's style, by kind. */
async function createScenes(loaded: LoadedExport): Promise<Map<SceneKind, SceneView>> {
  const views = new Map<SceneKind, SceneView>();
  const data = loaded.scenes;
  if (data === null) return views;
  const { job } = loaded;
  const kinds = new Set<SceneKind>();
  for (const track of job.timeline.video) {
    for (const clip of track.clips) if (clip.kind === 'scene') kinds.add(clip.scene);
  }
  try {
    for (const kind of kinds) {
      const view = await createSceneView(job.look.scenes[kind], data, job.look.theme, {
        background: loaded.play.play.data.backgroundUrl,
        avatar: loaded.avatarUrl,
      });
      view.layout({ width: job.video.width, height: job.video.height });
      views.set(kind, view);
    }
  } catch (error) {
    for (const view of views.values()) view.destroy();
    throw error;
  }
  return views;
}

export async function createFrameRenderer(
  loaded: LoadedExport,
  profiler: ExportProfiler = createProfiler(false),
): Promise<FrameRenderer> {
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
      layout: job.look.layout,
      theme: job.look.theme,
    });
    const scenes = await createScenes(loaded);
    return new ExportFrameRenderer(loaded, host, game, scenes, profiler);
  } catch (error) {
    game?.destroy();
    host.remove();
    throw error;
  }
}
