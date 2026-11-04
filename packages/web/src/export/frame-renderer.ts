/**
 * Draws the frames of an export: `PlanRenderer` (the job's time line through the compositor, as
 * the studio's preview draws it too) on a canvas of its own at the video's size (not the
 * window's, which is never shown), and reads the pixels back for the encoder.
 */

import { hasMod, resolveComboColours } from '@ord/core';
import type { SceneKind } from '@ord/core';
import { playedBeatmapColours } from '../playback/beatmap-overrides.ts';
import { resultHud } from '../playback/result-hud.ts';
import { loadHudFont } from '../render/hud/font.ts';
import { GameRenderer } from '../render/renderer.ts';
import { createSceneView } from '../scenes/scene-view.ts';
import type { SceneView } from '../scenes/scene-view.ts';
import type { LoadedExport } from './export-load.ts';
import { PlanRenderer } from './plan-renderer.ts';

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
   * Reads the canvas back as `rgba` bytes (for ffmpeg), top row first. The array is reused two
   * calls later: a frame may still be on its way while the next is read, never two.
   */
  readPixels(): Uint8Array;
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
  /** The readback's buffers (see `readPixels`): WebGL's rows, and the two frames turn about. */
  private readback: { read: Uint8Array; frames: [Uint8Array, Uint8Array]; next: 0 | 1 } | null =
    null;
  private disposed = false;

  constructor(
    loaded: LoadedExport,
    host: HTMLElement,
    game: GameRenderer,
    scenes: ReadonlyMap<SceneKind, SceneView>,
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
        widgets: loaded.widgets,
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
      },
    );
  }

  render(index: number): Promise<void> {
    if (this.disposed) throw new Error('The frame renderer was disposed.');
    return this.renderer.render(index);
  }

  get warnings(): readonly string[] {
    return this.renderer.warnings;
  }

  readPixels(): Uint8Array {
    const gl = this.game.pixiRenderer.gl;
    const { width, height } = this.size;
    const rowBytes = width * 4;
    const bytes = rowBytes * height;
    // Kept between frames: at 1080p a frame is 8 MB, too much to allocate for every frame.
    // Two frames turn about because the encoder reads the next frame while the one before is
    // still being sent to the main process.
    this.readback ??= {
      read: new Uint8Array(bytes),
      frames: [new Uint8Array(bytes), new Uint8Array(bytes)],
      next: 0,
    };
    const { read, frames, next } = this.readback;
    this.readback.next = next === 0 ? 1 : 0;
    // The canvas is the last target every frame is drawn to, so it is the one bound.
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, read);
    // WebGL reads the bottom row first.
    const pixels = frames[next];
    for (let y = 0; y < height; y++) {
      const from = (height - 1 - y) * rowBytes;
      pixels.set(read.subarray(from, from + rowBytes), y * rowBytes);
    }
    return pixels;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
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

export async function createFrameRenderer(loaded: LoadedExport): Promise<FrameRenderer> {
  const { job } = loaded;
  const look = job.look.gameplay;
  const { data, rules } = loaded.play.play;
  const colours = playedBeatmapColours(data.parsed.colours, look);
  // The canvas needs a place in the page; the window is small and never shown.
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:0;top:0;width:1px;height:1px;overflow:hidden';
  document.body.append(host);
  let game: GameRenderer | null = null;
  try {
    await loadHudFont();
    // The renderer draws the plays only: the elements are the compositor's (`ElementLayers`).
    const playfieldOnly = {
      ...job.look.layout,
      elements: job.look.layout.elements.filter((element) => element.type === 'playfield'),
    };
    game = await GameRenderer.create({
      container: host,
      frame: { width: job.video.width, height: job.video.height },
      fixedSize: true,
      beatmap: data.beatmap,
      hitWindows: rules.hitWindows(data.beatmap.difficulty),
      skin: data.skin,
      comboColours: resolveComboColours(colours.combo, data.skin.ini.colours.combo),
      sliderBorder: colours.sliderBorder,
      sliderTrackOverride: colours.sliderTrackOverride,
      backgroundUrl: data.backgroundUrl,
      options: {
        hidden: hasMod(rules.mods, 'HD'),
        backgroundDim: look.backgroundDim,
        cursorSize: look.cursorSize,
        automaticCursorSize: look.automaticCursorSize,
        hideHit300: look.hideHit300,
      },
      video: { layout: playfieldOnly, theme: job.look.theme },
    });
    const scenes = await createScenes(loaded);
    return new ExportFrameRenderer(loaded, host, game, scenes);
  } catch (error) {
    game?.destroy();
    host.remove();
    throw error;
  }
}
