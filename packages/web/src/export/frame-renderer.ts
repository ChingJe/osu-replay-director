/**
 * Draws the frames of an export. The job's time line says what each frame shows
 * (`framePlanAt`); the compositor (`compose/compositor.ts`) draws it with the same renderer,
 * widgets and scenes as the player, at the video's size, on a canvas of its own (not the
 * window's), driven by the export's frame clock (`frameTime`, `subframeTimes`) instead of the
 * audio clock.
 *
 * - **Gameplay**: one `PlaybackSession` for each play the plan draws at once, whose music is a
 *   manual clock (`ManualMusic`: set per subframe, no sound: the hit sounds are in the offline
 *   mix). Sessions only go forward in time; one moved backwards is brought up to the time
 *   silently (`prepare`).
 * - **Real-time animations** (the cursor trail, short fades) read the frame's video time instead
 *   of `performance.now()` (`RenderFrame.wallTime`), so a frame is the same in every run.
 * - **Motion blur**: the subframes of a frame are drawn to a render texture and averaged with
 *   equal weights (in the sRGB values as drawn), then copied to the output canvas.
 * - **Starting in the middle**: what a frame draws depends on the frames before it only through
 *   the playbacks that go on from one frame to the next (the cursor's trail, the shakes, the
 *   HUD's animations), so a render that starts at frame `k` first goes through the frames its
 *   playbacks have been running since without drawing them (`warmUp`), which gives the frames
 *   the whole video would.
 * - **Scenes and the failure effect** are drawn by `scenes/` instead of or over gameplay.
 */

import { frameTime, hasMod, jobElements, resolveComboColours, subframeTimes } from '@ord/core';
import type { LayoutRect, SceneKind } from '@ord/core';
import { framePlanAt } from '@ord/core/edit';
import type { Layer, PlanInput } from '@ord/core/edit';
import { playedBeatmapColours } from '../playback/beatmap-overrides.ts';
import { createPlaySession } from '../playback/playback-setup.ts';
import { resultHud } from '../playback/result-hud.ts';
import { loadHudFont } from '../render/hud/font.ts';
import { describeStyleWarning } from '../render/hud/hud.ts';
import { MissingPicture, windowAssetMedia } from '../render/media/asset-media.ts';
import { GameRenderer } from '../render/renderer.ts';
import { createSceneView } from '../scenes/scene-view.ts';
import type { SceneView } from '../scenes/scene-view.ts';
import { Compositor } from './compose/compositor.ts';
import type { Shot } from './compose/shot-pool.ts';
import { ExportFailure } from './export-failure.ts';
import type { LoadedExport } from './export-load.ts';
import { ManualMusic, SILENT_HIT_SOUNDS } from './manual-music.ts';
import { capturingRenderer } from './shot-capture.ts';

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
  private readonly loaded: LoadedExport;
  private readonly host: HTMLElement;
  private readonly game: GameRenderer;
  private readonly compositor: Compositor;
  private readonly input: PlanInput;
  private readonly scenes: ReadonlyMap<SceneKind, SceneView>;
  private readonly size: { readonly width: number; readonly height: number };
  private readonly styleWarnings: readonly string[];
  /** The index of the frame drawn last; `-2` before the first. */
  private last = -2;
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
    this.loaded = loaded;
    this.host = host;
    this.game = game;
    this.canvas = game.canvas;
    const { job } = loaded;
    const { width, height } = job.video;
    this.size = { width, height };
    this.scenes = scenes;
    // The elements some clip shows, but not those whose file the library lacks: nothing is made
    // of them (a part would ask for the file), their clips draw the placeholder.
    const files = jobElements(job.look.layout, job.look.assets);
    const clipped = new Set<string>();
    for (const track of job.timeline.video) {
      for (const clip of track.clips) {
        const asset = files.get(clip.kind === 'element' ? clip.elementId : '')?.asset;
        if (clip.kind === 'element' && (asset == null || !loaded.absent.has(asset.sha256))) {
          clipped.add(clip.elementId);
        }
      }
    }
    const elements = game.elementLayers(
      { layout: job.look.layout, theme: job.look.theme },
      clipped,
    );
    elements.layout(game.frameLayout);
    this.styleWarnings = elements.warnings.map(describeStyleWarning);
    // The boxes of the clips that have none of their own, worked out once.
    const resolvedRects = new Map<string, LayoutRect>();
    for (const id of clipped) if (elements.has(id)) resolvedRects.set(id, elements.box(id, null));
    const playfield = job.look.layout.elements.find((element) => element.type === 'playfield');
    const playfieldBox = game
      .elementBoxes(playfield?.id ?? 'playfield')
      .get(playfield?.id ?? 'playfield');
    if (playfieldBox !== undefined) resolvedRects.set('playfield', playfieldBox);
    this.input = {
      timeline: job.timeline,
      facts: loaded.facts,
      frameMs: 1000 / job.video.fps,
      preview: false,
      offline: loaded.offline.names,
      elements: jobElements(job.look.layout, job.look.assets),
      resolvedRects,
    };
    this.compositor = new Compositor({
      game,
      timeline: job.timeline,
      facts: loaded.facts,
      size: this.size,
      makeShot: (index) => this.makeShot(index),
      scenes,
      sceneLooks: job.look.scenes,
      sceneData: loaded.scenes,
      theme: job.look.theme,
      elements,
      result: resultHud(loaded.play.result, loaded.widgets, loaded.facts.play.end),
      playfieldAnchor: playfield?.anchor ?? 'auto',
      resolvedRects,
    });
  }

  /** A playback of the play on its own manual clock, drawing with the renderer's shot `index`. */
  private makeShot(index: number): Shot {
    const music = new ManualMusic();
    // The session's frames are kept and drawn by the compositor, into the target it chooses.
    const { renderer, captured } = capturingRenderer(() => this.game.resetShot(index));
    const session = createPlaySession(this.loaded.play.play, {
      renderer,
      music,
      hitSounds: SILENT_HIT_SOUNDS,
      widgets: { sources: this.loaded.widgets },
    });
    return { session, music, captured, index, time: Number.NaN };
  }

  async render(index: number): Promise<void> {
    if (this.disposed) throw new Error('The frame renderer was disposed.');
    if (index !== this.last + 1) await this.warmUp(index);
    await this.drawFrame(index, false);
    this.last = index;
  }

  /**
   * The keys of what frame `index` draws that goes on from one frame to the next: the playbacks
   * it draws (by session) and the elements that read one (by element).
   */
  private continuing(index: number): Set<string> {
    const { fps, motionBlur } = this.loaded.job.video;
    const keys = new Set<string>();
    const whole = frameTime(index, fps);
    for (const time of subframeTimes(index, fps, motionBlur)) {
      for (const layer of framePlanAt(this.input, time, whole).layers) {
        if (layer.kind === 'play') keys.add(`session:${layer.session}`);
        else if (layer.kind === 'fail') keys.add(`session:fail:${layer.clipId}`);
        else if (layer.kind === 'element' && layer.data.kind === 'live') {
          keys.add(`element:${layer.elementId}`);
        }
      }
    }
    return keys;
  }

  /**
   * Starts afresh at frame `index`: goes through the frames before it that the playbacks it
   * draws have been running over (from the earliest in which every one of them was in each
   * frame up to it), drawing nothing.
   */
  private async warmUp(index: number): Promise<void> {
    this.compositor.restart();
    const remaining = this.continuing(index);
    let start = index;
    for (let at = index - 1; at >= 0 && remaining.size > 0; at--) {
      const present = this.continuing(at);
      for (const key of [...remaining]) if (!present.has(key)) remaining.delete(key);
      start = remaining.size === 0 ? at + 1 : at;
    }
    for (let at = start; at < index; at++) await this.drawFrame(at, true);
  }

  /** Draws frame `index`, or with `dry` only goes through it (see the compositor). */
  private async drawFrame(index: number, dry: boolean): Promise<void> {
    const { job } = this.loaded;
    const { fps, motionBlur } = job.video;
    const whole = frameTime(index, fps);
    const times = subframeTimes(index, fps, motionBlur);
    const plans = times.map((time) => framePlanAt(this.input, time, whole));
    const compositor = this.compositor;
    compositor.beginFrame();
    if (!dry) await this.prepareMedia(plans.flatMap((plan) => plan.layers));
    if (dry) {
      for (const [i, plan] of plans.entries()) compositor.compose(plan, times[i]!, null, true);
    } else if (plans.length === 1) {
      compositor.compose(plans[0]!, times[0]!, null, false);
    } else {
      // Every subframe is drawn into `frame` and added into `sum` at 1/N of its value.
      const kit = compositor.drawing;
      const sum = kit.texture('sum', kit.floatTargets());
      const frame = kit.texture('frame');
      kit.clearTransparent(sum);
      plans.forEach((plan, i) => {
        compositor.compose(plan, times[i]!, frame, false);
        kit.addInto(frame, sum, 1 / plans.length);
      });
      kit.present(sum);
    }
    compositor.endFrame();
  }

  /** Decodes the frames of the pictures and videos the layers show, at the file times they give. */
  private async prepareMedia(layers: readonly Layer[]): Promise<void> {
    const clocks = new Set<number>();
    for (const layer of layers) {
      if (layer.kind === 'element' && layer.clock !== null && layer.offline === null) {
        clocks.add(layer.clock);
      }
    }
    if (clocks.size === 0) return;
    try {
      await windowAssetMedia().prepare([...clocks]);
    } catch (error) {
      if (error instanceof MissingPicture) throw new ExportFailure(error.message);
      throw error;
    }
  }

  get warnings(): readonly string[] {
    return this.styleWarnings;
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
    this.compositor.dispose();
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
