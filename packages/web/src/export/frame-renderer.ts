/**
 * Draws the frames of an export: `PlanRenderer` (the job's time line through the compositor, as
 * the studio's preview draws it too) on a canvas of its own at the video's size (not the
 * window's, which is never shown), and reads the pixels back for the encoder.
 */

import type { YuvLayout } from '@ord/core';
import {
  PerPlay,
  clipsOfPlay,
  playOf,
  primaryPlayfieldLook,
  skinEnvironmentOf,
  skinEnvironmentsOf,
} from '@ord/core/edit';
import type { OtherPlay, PlayNumber } from '@ord/core/edit';
import { resultHud } from '../playback/result-hud.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { leftOutLine } from '../render/pack/undrawn.ts';
import type { SceneView } from '../scenes/scene-view.ts';
import type { LoadedExport } from './export-load.ts';
import { skinFailure } from './skin-failure.ts';
import { createCardViews } from './card-views.ts';
import { PlayGames } from './play-games.ts';
import { PlanRenderer, createEnvironmentGame, createPlanGame } from './plan-renderer.ts';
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
        sceneData: loaded.scenes?.data ?? null,
        results: loaded.plays.map(({ play, widgets, facts }) =>
          resultHud(play.result, widgets, facts.play.end),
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
    disposeGames(this.games.all());
    this.host.remove();
  }
}

/** Lets go of `games` and their hosts, the last first: the first one's context and images serve the others. */
function disposeGames(games: readonly PlayGames[]): void {
  for (const each of [...games].reverse()) {
    each.dispose();
    each.host.destroy();
  }
}

export async function createFrameRenderer(loaded: LoadedExport): Promise<FrameRenderer> {
  const { job } = loaded;
  // The canvas needs a place in the page; the window is small and never shown.
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:0;top:0;width:1px;height:1px;overflow:hidden';
  document.body.append(host);
  const made: PlayGames[] = [];
  try {
    const gamesOf = async (number: PlayNumber): Promise<PlayGames> => {
      const { play, widgets, told } = loaded.plays.of(number);
      const timeline = clipsOfPlay(job.timeline, number);
      // The play is loaded with its first playfield's skin; its clips in other skins, and the
      // other plays, are drawn by renderers that share the first one's WebGL context, all made
      // before the first frame.
      const look = primaryPlayfieldLook(timeline);
      const environment = skinEnvironmentOf(look);
      const failed: { skinId: string; error: unknown }[] = [];
      const input = { container: host, play: play.play, look, size: job.video };
      const beside = made[0];
      const game =
        beside === undefined
          ? await createPlanGame(input)
          : await createEnvironmentGame(beside.host, {
              ...input,
              skin: play.play.data.skin,
              sharedTextures: beside.texturesOf(environment),
            });
      const games = new PlayGames(game, environment, {
        container: host,
        play: play.play,
        size: job.video,
        beside,
        // The export stops (a video must not be drawn in another skin than the clip's).
        onProblem: (_message, skinId, error) => failed.push({ skinId, error }),
      });
      made.push(games);
      const { drawn, elementsOnly } = skinEnvironmentsOf(timeline, currentStyles());
      await games.ensure(drawn, elementsOnly);
      const [lost] = failed;
      if (lost !== undefined) throw skinFailure(widgets.skinNames, lost.skinId, lost.error, told);
      return games;
    };
    const first = await gamesOf(1);
    const others: [OtherPlay, PlayGames][] = [];
    for (const { play } of job.timeline.others ?? []) others.push([play, await gamesOf(play)]);
    const scenes = await createCardViews(loaded);
    return new ExportFrameRenderer(loaded, host, new PerPlay(first, others), scenes);
  } catch (error) {
    disposeGames(made);
    host.remove();
    throw error;
  }
}
