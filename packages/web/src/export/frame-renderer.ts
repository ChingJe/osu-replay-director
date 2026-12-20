/**
 * Draws the frames of an export: `PlanRenderer` (the job's time line through the compositor, as
 * the studio's preview draws it too) on a canvas of its own at the video's size (not the
 * window's, which is never shown), and reads the pixels back for the encoder.
 */

import { boardQueryOf, sceneDataForCard } from '@ord/core';
import type { CardChanges, SceneChoice, SceneKind, YuvLayout } from '@ord/core';
import {
  cardClipsOf,
  cardLookKey,
  primaryPlayfieldLook,
  skinEnvironmentOf,
  skinEnvironmentsOf,
} from '@ord/core/edit';
import { resultHud } from '../playback/result-hud.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { createSceneView } from '../scenes/create-scene-view.ts';
import type { SceneView } from '../scenes/scene-view.ts';
import type { LoadedExport } from './export-load.ts';
import { ExportFailure } from './export-failure.ts';
import { PlayGames } from './play-games.ts';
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
  private readonly games: PlayGames;
  private readonly renderer: PlanRenderer;
  private readonly scenes: ReadonlyMap<string, SceneView>;
  private readonly size: { readonly width: number; readonly height: number };
  /** The read-back of `frameSource`. */
  private reader: FrameReader | null = null;
  private disposed = false;

  constructor(
    loaded: LoadedExport,
    host: HTMLElement,
    games: PlayGames,
    scenes: ReadonlyMap<string, SceneView>,
  ) {
    this.host = host;
    this.games = games;
    this.canvas = games.host.canvas;
    const { job } = loaded;
    const { width, height } = job.video;
    this.size = { width, height };
    this.scenes = scenes;
    this.renderer = new PlanRenderer(
      {
        games,
        play: loaded.play.play,
        widgets: { sources: loaded.widgets },
        facts: loaded.facts,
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
    return graphicsAdapterName(this.games.host.pixiRenderer.gl as WebGL2RenderingContext);
  }

  frameSource(layout: YuvLayout): FrameSource {
    this.reader?.dispose();
    // The renderer only starts on WebGL 2.
    const { pixiRenderer } = this.games.host;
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
    this.games.dispose();
    this.games.host.destroy();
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
  const looks = new Map<string, { kind: SceneKind; choice: SceneChoice; own: CardChanges }>();
  for (const card of cardClipsOf(job.timeline)) {
    looks.set(cardLookKey(card), {
      kind: card.scene,
      choice: {
        styleId: card.styleId,
        options: card.options,
        theme: card.theme,
        ...(card.skinId === undefined ? {} : { skinId: card.skinId }),
        ...(card.hiddenMods === undefined ? {} : { hiddenMods: card.hiddenMods }),
      },
      own: { player: card.player, topPlays: card.topPlays },
    });
  }
  try {
    for (const [key, { kind, choice, own }] of looks) {
      // The card shows its place on the board its own Data names, the player as its own values
      // say and the best scores it lists.
      const data = sceneDataForCard(
        scenes.dataFor(boardQueryOf(currentStyles(), { type: kind, ...choice })),
        own,
      );
      const view = await createSceneView(choice, data, {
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
  let games: PlayGames | null = null;
  try {
    // The video is loaded with its first playfield's skin; the plays of the other skins are drawn
    // by renderers that share its WebGL context, all made before the first frame.
    const look = primaryPlayfieldLook(job.timeline);
    const play = loaded.play.play;
    const problems: string[] = [];
    const game = await createPlanGame({ container: host, play, look, size: job.video });
    games = new PlayGames(game, skinEnvironmentOf(look), {
      container: host,
      play,
      size: job.video,
      // The export stops (a video must not be drawn in another skin than the clip's).
      onProblem: (_message, skinId) => problems.push(`The skin “${skinId}” could not be loaded.`),
    });
    const { drawn, elementsOnly } = skinEnvironmentsOf(job.timeline, currentStyles());
    await games.ensure(drawn, elementsOnly);
    if (problems.length > 0) throw new ExportFailure(problems[0]!);
    const scenes = await createScenes(loaded);
    return new ExportFrameRenderer(loaded, host, games, scenes);
  } catch (error) {
    games?.dispose();
    games?.host.destroy();
    host.remove();
    throw error;
  }
}
