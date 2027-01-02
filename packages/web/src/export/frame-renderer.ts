/**
 * Draws the frames of an export: `PlanRenderer` (the job's time line through the compositor, as
 * the studio's preview draws it too) on a canvas of its own at the video's size (not the
 * window's, which is never shown), and reads the pixels back for the encoder.
 */

import type { YuvLayout } from '@ord/core';
import {
  clipsOfPlay,
  playOf,
  primaryPlayfieldLook,
  shapeOf,
  skinEnvironmentsOf,
} from '@ord/core/edit';
import type { PerPlay, PlayNumber } from '@ord/core/edit';
import { resultHud } from '../playback/result-hud.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { leftOutLine } from '../render/pack/undrawn.ts';
import { SkinLoans } from '../render/skin-loans.ts';
import { sceneDataByPlay } from '../scenes/card-source.ts';
import type { SceneView } from '../scenes/scene-view.ts';
import type { LoadedExport } from './export-load.ts';
import type { ExportFailure } from './export-failure.ts';
import { skinFailure } from './skin-failure.ts';
import { createCardViews } from './card-views.ts';
import { createGamesOfPlays, disposeGames } from './games-of-plays.ts';
import type { PlayGames } from './play-games.ts';
import { PlanRenderer } from './plan-renderer.ts';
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
  /** A line for each element and card a frame drawn so far is without (`leftOutLine`). */
  readonly leftOut: readonly string[];
  /** The graphics adapter drawing the frames, as its driver names it; null when it gives no name. */
  readonly adapter: string | null;
  dispose(): void;
}

class ExportFrameRenderer implements FrameRenderer {
  readonly canvas: HTMLCanvasElement;
  private readonly host: HTMLElement;
  private readonly games: PerPlay<PlayGames>;
  private readonly plays: LoadedExport['plays'];
  private readonly renderer: PlanRenderer;
  private readonly scenes: ReadonlyMap<string, SceneView>;
  private readonly size: { readonly width: number; readonly height: number };
  /** The read-back of `frameSource`. */
  private reader: FrameReader | null = null;
  private disposed = false;

  constructor(
    loaded: LoadedExport,
    host: HTMLElement,
    games: PerPlay<PlayGames>,
    scenes: ReadonlyMap<string, SceneView>,
  ) {
    this.host = host;
    this.games = games;
    this.plays = loaded.plays;
    this.canvas = games.first.host.canvas;
    const { job } = loaded;
    const { width, height } = job.video;
    this.size = { width, height };
    this.scenes = scenes;
    this.renderer = new PlanRenderer(
      {
        plays: loaded.plays.map(({ play, widgets, facts }, number) => ({
          games: games.of(number),
          play: play.play,
          widgets: { sources: widgets },
          facts,
        })),
        size: this.size,
        fps: job.video.fps,
        motionBlur: job.video.motionBlur,
      },
      {
        timeline: job.timeline,
        absent: loaded.absent,
        offline: loaded.offline.names,
        scenes,
        sceneData: sceneDataByPlay(loaded.scenes),
        results: loaded.plays.map(({ play, widgets, facts }) =>
          resultHud(play.result, widgets, facts.play.end, play.standardisedScores),
        ),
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

  get leftOut(): readonly string[] {
    return this.renderer
      .undrawnClips()
      .map(({ clip, found }) =>
        this.plays.of(playOf(clip)).told(leftOutLine(clip, found, 'video')),
      );
  }

  get adapter(): string | null {
    return graphicsAdapterName(this.games.first.host.pixiRenderer.gl as WebGL2RenderingContext);
  }

  frameSource(layout: YuvLayout): FrameSource {
    this.reader?.dispose();
    // The renderer only starts on WebGL 2.
    const { pixiRenderer } = this.games.first.host;
    const gl = pixiRenderer.gl as WebGL2RenderingContext;
    const { width, height } = this.size;
    const forget = (): void => pixiRenderer.resetState();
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
    disposeGames(this.games);
    this.host.remove();
  }
}

export async function createFrameRenderer(loaded: LoadedExport): Promise<FrameRenderer> {
  const { job } = loaded;
  // The canvas needs a place in the page; the window is small and never shown.
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:0;top:0;width:1px;height:1px;overflow:hidden';
  document.body.append(host);
  let made: PerPlay<PlayGames> | null = null;
  try {
    // Each play is loaded with its first playfield's skin; its clips in other skins are drawn by
    // renderers of their own, all made before the first frame.
    const failed: ExportFailure[] = [];
    const input = {
      container: host,
      size: job.video,
      plays: loaded.plays.map(({ play: { play } }, number) => ({
        play,
        look: primaryPlayfieldLook(job.timeline, number),
      })),
      // The export stops (a video must not be drawn in another skin than the clip's).
      onProblem: (number: PlayNumber, _message: string, skinId: string, error: unknown): void => {
        const { widgets, told } = loaded.plays.of(number);
        failed.push(skinFailure(widgets.skinNames, skinId, error, told));
      },
    };
    made = await createGamesOfPlays(input, new SkinLoans());
    for (const [number, games] of made.entries()) {
      const timeline = clipsOfPlay(job.timeline, number);
      const { drawn, elementsOnly } = skinEnvironmentsOf(
        timeline,
        shapeOf(job.timeline),
        currentStyles(),
      );
      await games.ensure(drawn, elementsOnly);
      if (failed[0] !== undefined) throw failed[0];
    }
    const scenes = await createCardViews(loaded);
    return new ExportFrameRenderer(loaded, host, made, scenes);
  } catch (error) {
    if (made !== null) disposeGames(made);
    host.remove();
    throw error;
  }
}
