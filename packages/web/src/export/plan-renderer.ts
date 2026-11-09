/**
 * Draws the frames of a video from its time line: `framePlanAt` says what each frame shows, the
 * compositor (`compose/compositor.ts`) draws it with the same renderer, widgets and scenes as the
 * player, at the video's size, on the canvas of a fixed-size `GameRenderer`. The export draws its
 * frames with it, and so does the studio's preview, which is why what the monitor shows is the
 * video: both go through this class, with the frame clock (`frameTime`, `subframeTimes`) instead
 * of the audio clock.
 *
 * - **Gameplay**: one `PlaybackSession` for each play the plan draws at once, whose music is a
 *   manual clock (`ManualMusic`: set per subframe, no sound: the hit sounds are in the mix).
 *   Sessions only go forward in time; one moved backwards is brought up to the time silently
 *   (`prepare`).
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
import type {
  AssetRef,
  ComponentTheme,
  LayoutRect,
  MotionBlurSettings,
  SceneData,
  SceneKind,
  SceneLook,
  VideoLayout,
} from '@ord/core';
import { framePlanAt } from '@ord/core/edit';
import type { EditTimeline, Layer, PlanInput, PlayFacts } from '@ord/core/edit';
import { playedBeatmapColours } from '../playback/beatmap-overrides.ts';
import { createPlaySession } from '../playback/playback-setup.ts';
import type { PlayParts } from '../playback/playback-setup.ts';
import type { WidgetFeed } from '../playback/widget-sources.ts';
import { loadHudFont } from '../render/hud/font.ts';
import { describeStyleWarning } from '../render/hud/hud.ts';
import type { ElementLayers } from '../render/hud/element-layers.ts';
import { styleDefaultBox } from '../render/hud/hud-styles.ts';
import { MissingPicture, windowAssetMedia } from '../render/media/asset-media.ts';
import { GameRenderer } from '../render/renderer.ts';
import type { HudState } from '../render/types.ts';
import type { SceneView } from '../scenes/scene-view.ts';
import { IDENTITY } from '../geometry/affine.ts';
import { Compositor } from './compose/compositor.ts';
import type { Shot } from './compose/shot-pool.ts';
import { ExportFailure } from './export-failure.ts';
import { ManualMusic, SILENT_HIT_SOUNDS } from './manual-music.ts';
import { capturingRenderer } from './shot-capture.ts';
import { continuingKeys, createPace, goThrough, resumeFrom, warmUpStartPaced } from './warm-up.ts';
import type { LoopControl } from './warm-up.ts';

/** What a renderer draws frames of: the play and the renderer the compositor draws with. */
export interface PlanRenderSetup {
  /** A fixed-size renderer at the video's size; the caller owns it. */
  readonly game: GameRenderer;
  /** What sessions of the play are made from. */
  readonly play: PlayParts;
  /** Where the information widgets' sources are (the sessions read them when they draw). */
  readonly widgets: Readonly<Pick<WidgetFeed, 'sources'>>;
  /** What the time line is drawn from. */
  readonly facts: PlayFacts;
  /** The video's size in pixels: the renderer's frame. */
  readonly size: { readonly width: number; readonly height: number };
  readonly fps: number;
  readonly motionBlur: MotionBlurSettings;
  /**
   * Makes the playback of the play for the renderer's shot `index`, on its own clock. Absent:
   * a new one each time. A caller that makes more renderers over the same play keeps them
   * (each is made again from the start by the next frame, so they need not be new).
   */
  readonly makeShot?: (index: number, game: GameRenderer) => Shot;
}

/** What the time line and the look of the video are, which an edit of the project changes. */
export interface PlanProject {
  readonly timeline: EditTimeline;
  readonly layout: VideoLayout;
  readonly theme: Readonly<ComponentTheme>;
  readonly sceneLooks: Readonly<Record<SceneKind, SceneLook>>;
  /** The files of the layout's elements (names the elements' files by hash). */
  readonly assets: readonly AssetRef[];
  /** The hashes of the files the library does not have: their elements draw the placeholder. */
  readonly absent: ReadonlySet<string>;
  /** Missing files by hash, with the name the placeholder shows (`PlanInput.offline`). */
  readonly offline: ReadonlyMap<string, string>;
  /** The scenes' views by kind (none without scene data); the caller owns them. */
  readonly scenes: ReadonlyMap<SceneKind, SceneView>;
  /** What the failure effect reads; null without it (a failure shows the play only). */
  readonly sceneData: SceneData | null;
  /** What elements show where the play's result is (cards, or no play). */
  readonly result: Readonly<HudState>;
  /** Whether the plan leaves out the tracks and groups the user hid (the preview does). */
  readonly preview: boolean;
  /** The range an export writes, with the fade to black at its ends (`PlanInput.range`); null in the preview. */
  readonly range: PlanInput['range'];
}

/** How `PlanRenderer.render` gets to a frame that does not follow the last one. */
export interface RenderOptions {
  /**
   * `restart` (default): the frames the playbacks have been running over are gone through
   * first, so the frame is the one the whole video has. `follow`: the playbacks go on from where
   * the last frame left them, whatever the distance (a frame clock that skips frames when the
   * computer is behind).
   */
  readonly jump?: 'restart' | 'follow';
  /** With `restart`: the most frames of warm-up (fewer than the exact one is quick, and may differ slightly). */
  readonly warmUpFrames?: number;
  /**
   * Whether to wait for the frames of the pictures and videos the frame shows to be decoded
   * (default). False draws what is decoded, and the media asks for a new frame when more is.
   */
  readonly waitForMedia?: boolean;
  /** With `restart`: stops the warm-up when it returns true (the caller moved on); the frame is then not drawn. */
  readonly abandon?: () => boolean;
  /**
   * With `restart`: the warm-up gives the main thread back about every few milliseconds (the page
   * stays usable while a long one runs). Without it, it runs in one go, as the export's does.
   */
  readonly yielding?: boolean;
  /** With `restart`: hears how far the warm-up is, from 0 to 1, whenever it gave the thread back. */
  readonly progress?: (fraction: number) => void;
}

/** Where in a card `warmScenes` shows it, ms: past its entrance, so that all of it is drawn. */
const WARM_SCENE_MS = 3000;

/** The share of an exact warm-up's progress that the search for its start is. */
const SEARCH_SHARE = 0.3;

/** A frame was not drawn because the caller moved on (`RenderOptions.abandon`). */
export class Abandoned extends Error {
  override readonly name = 'Abandoned';
}

export class PlanRenderer {
  /** The elements' parts and the compositor of the project, made once for it. */
  private compositor: Compositor;
  private readonly elements: ElementLayers;
  private readonly scenes: ReadonlyMap<SceneKind, SceneView>;
  private input: PlanInput;
  private readonly setup: PlanRenderSetup;
  /** The index of the frame drawn last; `-2` before the first. */
  private last = -2;
  /**
   * The frame the playbacks and elements are exactly at (see `resumeFrom`); null when they are not
   * exactly anywhere: after a quick start, a frame drawn out of order, or an edit.
   */
  private exactNext: number | null = null;
  private disposed = false;
  readonly warnings: readonly string[];
  /** The boxes of the clips that have none of their own (`PlanInput.resolvedRects`). */
  readonly resolvedRects: ReadonlyMap<string, LayoutRect>;

  constructor(setup: PlanRenderSetup, project: PlanProject) {
    this.setup = setup;
    this.scenes = project.scenes;
    const { game } = setup;
    const { timeline, layout } = project;
    const files = jobElements(layout, project.assets);
    // The elements some clip shows, but not those whose file the library lacks: nothing is made
    // of them (a part would ask for the file), their clips draw the placeholder.
    const clipped = new Set<string>();
    const lost = new Set<string>();
    for (const track of timeline.video) {
      for (const clip of track.clips) {
        if (clip.kind !== 'element') continue;
        const asset = files.get(clip.elementId)?.asset;
        if (asset == null || !project.absent.has(asset.sha256)) clipped.add(clip.elementId);
        else lost.add(clip.elementId);
      }
    }
    const elements = game.elementLayers({ layout, theme: project.theme }, clipped);
    this.elements = elements;
    elements.layout(game.frameLayout);
    this.warnings = elements.warnings.map(describeStyleWarning);
    // The boxes of the clips that have none of their own, worked out once.
    const resolvedRects = new Map<string, LayoutRect>();
    for (const id of clipped) if (elements.has(id)) resolvedRects.set(id, elements.box(id, null));
    // An element whose file is missing has no part, but its clips draw the placeholder in the
    // box the style gives (and a group's pivot is worked out from it).
    for (const element of layout.elements) {
      const box = lost.has(element.id) ? styleDefaultBox(element) : null;
      if (box !== null) resolvedRects.set(element.id, box);
    }
    const playfield = layout.elements.find((element) => element.type === 'playfield');
    const playfieldBox = game
      .elementBoxes(playfield?.id ?? 'playfield')
      .get(playfield?.id ?? 'playfield');
    if (playfieldBox !== undefined) resolvedRects.set('playfield', playfieldBox);
    this.resolvedRects = resolvedRects;
    this.input = {
      timeline,
      facts: setup.facts,
      frameMs: 1000 / setup.fps,
      preview: project.preview,
      offline: project.offline,
      elements: files,
      resolvedRects,
      range: project.range,
    };
    this.compositor = new Compositor({
      game,
      timeline,
      facts: setup.facts,
      size: setup.size,
      makeShot: (index) => this.makeShot(index),
      scenes: project.scenes,
      sceneLooks: project.sceneLooks,
      sceneData: project.sceneData,
      theme: project.theme,
      elements,
      result: project.result,
      playfieldAnchor: playfield?.anchor ?? 'auto',
      resolvedRects,
    });
  }

  /** A playback of the play on its own manual clock, drawing with the renderer's shot `index`. */
  private makeShot(index: number): Shot {
    const { setup } = this;
    if (setup.makeShot !== undefined) return setup.makeShot(index, setup.game);
    return createShot(setup.play, setup.widgets, setup.game, index);
  }

  /**
   * The time line changed to `timeline`, which shows the same elements (`partsOf` is the same):
   * the frames are drawn from it from now on, and nothing is made again.
   */
  setTimeline(timeline: EditTimeline): void {
    this.input = { ...this.input, timeline };
    // What the playbacks went through may have changed.
    this.exactNext = null;
    this.compositor.setTimeline(timeline);
  }

  /** The plan of the frame `time` (video ms) of the project. */
  planAt(time: number, whole: number = time): ReturnType<typeof framePlanAt> {
    return framePlanAt(this.input, time, whole);
  }

  /**
   * Draws frame `index` of the video (with its subframes). Frames are drawn in increasing
   * order; a first frame, or one that does not follow the last, is a start (see `RenderOptions`).
   */
  async render(index: number, options: RenderOptions = {}): Promise<void> {
    if (this.disposed) throw new Error('The frame renderer was disposed.');
    const follow = options.jump === 'follow' && this.last >= -1;
    const sequential = index === this.last + 1;
    let exact = this.exactNext === index && sequential;
    if (!sequential && !follow) {
      this.last = -2;
      exact = await this.warmUp(index, options);
    } else if (!sequential) {
      exact = false;
    }
    const wait = options.waitForMedia !== false;
    // A frame that fails half way leaves the playbacks nowhere exact.
    this.exactNext = null;
    await this.drawFrame(index, wait);
    this.last = index;
    this.exactNext = exact ? index + 1 : null;
  }

  /** The keys of what frame `index` draws that goes on from one frame to the next. */
  private continuing(index: number): Set<string> {
    const { fps, motionBlur } = this.setup;
    const keys = new Set<string>();
    const whole = frameTime(index, fps);
    for (const time of subframeTimes(index, fps, motionBlur)) {
      for (const key of continuingKeys(framePlanAt(this.input, time, whole).layers)) keys.add(key);
    }
    return keys;
  }

  /**
   * Gets the playbacks and elements ready for frame `index`, drawing nothing: from where they are
   * when they are exactly at a frame before it, else afresh, going through the frames before it
   * that they have been running over. True when they are exactly where the video has them.
   */
  private async warmUp(index: number, options: RenderOptions): Promise<boolean> {
    const exact = options.warmUpFrames === undefined;
    const pace = options.yielding === true ? createPace() : () => null;
    const report = options.progress;
    const control = (share: number, offset: number): LoopControl => {
      const stop = (): boolean => options.abandon?.() === true;
      if (report === undefined) return { pace, stop };
      return {
        pace,
        stop,
        progress: (done, total) => report(offset + (share * done) / Math.max(1, total)),
      };
    };
    let start = resumeFrom(this.exactNext, index, exact);
    let searched = SEARCH_SHARE;
    if (start === null) {
      this.exactNext = null;
      this.compositor.restart();
      start = await warmUpStartPaced(
        index,
        (at) => this.continuing(at),
        options.warmUpFrames ?? Number.POSITIVE_INFINITY,
        control(SEARCH_SHARE, 0),
      );
      if (start === null) throw new Abandoned();
    } else {
      searched = 0;
    }
    const reached = await goThrough(
      start,
      index,
      (at) => {
        this.dryFrame(at);
        // Every frame gone through is the video's own (not after a quick start).
        if (exact) this.exactNext = at + 1;
      },
      control(1 - searched, searched),
    );
    if (reached < index) throw new Abandoned();
    return exact;
  }

  /** Goes through frame `index` without drawing it (see the compositor). */
  private dryFrame(index: number): void {
    const { fps, motionBlur } = this.setup;
    const whole = frameTime(index, fps);
    const times = subframeTimes(index, fps, motionBlur);
    const compositor = this.compositor;
    compositor.beginFrame();
    for (const time of times) {
      compositor.compose(framePlanAt(this.input, time, whole), time, null, true);
    }
    compositor.endFrame();
  }

  /** Draws frame `index` (with its subframes) to the output. */
  private async drawFrame(index: number, wait: boolean): Promise<void> {
    const { fps, motionBlur } = this.setup;
    const whole = frameTime(index, fps);
    const times = subframeTimes(index, fps, motionBlur);
    const plans = times.map((time) => framePlanAt(this.input, time, whole));
    const compositor = this.compositor;
    compositor.beginFrame();
    await this.prepareMedia(
      plans.flatMap((plan) => plan.layers),
      wait,
    );
    if (plans.length === 1) {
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
  private async prepareMedia(layers: readonly Layer[], wait: boolean): Promise<void> {
    const clocks = new Set<number>();
    for (const layer of layers) {
      if (layer.kind === 'element' && layer.clock !== null && layer.offline === null) {
        clocks.add(layer.clock);
      }
    }
    if (clocks.size === 0) return;
    const prepared = windowAssetMedia().prepare([...clocks]);
    if (!wait) {
      // Drawn as it is; the media tells the page when the frames are there.
      prepared.catch(() => {});
      return;
    }
    try {
      await prepared;
    } catch (error) {
      if (error instanceof MissingPicture) throw new ExportFailure(error.message);
      throw error;
    }
  }

  /**
   * Draws each card once into a texture nobody sees: the first draw of a card makes its textures
   * and shaders, which takes a good part of a second on a slow graphics card, and the preview
   * does it before the playhead gets there instead of in the frame that shows the card. The
   * frames it draws are not the video's: nothing of the playbacks or the elements is touched.
   */
  warmScenes(): void {
    if (this.disposed || this.scenes.size === 0) return;
    const { game } = this.setup;
    const kit = this.compositor.drawing;
    const target = kit.texture('warm');
    for (const view of this.scenes.values()) {
      // As a card on its own, whole: its entrance and exit play, nothing of the play behind it.
      view.update(WARM_SCENE_MS, 2 * WARM_SCENE_MS, {
        edges: { entrance: true, exit: true },
        settle: null,
        playDim: game.backgroundDim,
      });
      kit.drawMapped([view.display], IDENTITY, 1, null, target);
    }
  }

  /** The lines of the text element `id` as the last frame drew it, in its own coordinates; null for none. */
  textLines(id: string): LayoutRect[] | null {
    return this.elements.textLines(id);
  }

  /** The number of playbacks made so far (see `ShotPool`). */
  get sessions(): number {
    return this.compositor.sessions;
  }

  /** Lets go of what was made for the project (the renderer, the scenes' views are the caller's). */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.compositor.dispose();
    // The parts let go of the pictures and videos they hold.
    this.elements.destroy();
  }
}

/** A playback of `play` on its own manual clock, drawing with `game`'s shot `index`. */
export function createShot(
  play: PlayParts,
  widgets: Readonly<Pick<WidgetFeed, 'sources'>>,
  game: GameRenderer,
  index: number,
): Shot {
  const music = new ManualMusic();
  // The session's frames are kept and drawn by the compositor, into the target it chooses.
  const { renderer, captured } = capturingRenderer(() => game.resetShot(index));
  const session = createPlaySession(play, {
    renderer,
    music,
    hitSounds: SILENT_HIT_SOUNDS,
    widgets,
  });
  return { session, music, captured, index, time: Number.NaN };
}

/** What the renderer of a play's frames is made for. */
export interface PlanGameInput {
  /** The element the canvas is appended to. */
  readonly container: HTMLElement;
  readonly play: Pick<PlayParts, 'data' | 'rules'>;
  /** How the gameplay looks (the Playback settings that decide it). */
  readonly look: {
    readonly backgroundDim: number;
    readonly cursorSize: number;
    readonly automaticCursorSize: boolean;
    readonly hideHit300: boolean;
    readonly ignoreBeatmapColours: boolean;
  };
  /** The video's size in pixels. */
  readonly size: { readonly width: number; readonly height: number };
  readonly layout: VideoLayout;
  readonly theme: Readonly<ComponentTheme>;
}

/**
 * The fixed-size renderer that draws the plays of a video (the gameplay only: the layout's other
 * elements are `PlanRenderer`'s). Its canvas is the video's size, and keeps what was drawn.
 */
export async function createPlanGame(input: PlanGameInput): Promise<GameRenderer> {
  const { look, size } = input;
  const { data, rules } = input.play;
  const colours = playedBeatmapColours(data.parsed.colours, look);
  await loadHudFont();
  // The renderer draws the plays only: the elements are the compositor's (`ElementLayers`).
  const playfieldOnly = {
    ...input.layout,
    elements: input.layout.elements.filter((element) => element.type === 'playfield'),
  };
  return GameRenderer.create({
    container: input.container,
    frame: { width: size.width, height: size.height },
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
    video: { layout: playfieldOnly, theme: input.theme },
  });
}

/**
 * What the parts a `PlanRenderer` makes for a project depend on besides the project's look: the
 * elements the time line's clips show, and which of those are missing (as a string, to compare).
 */
export function partsOf(
  project: Pick<PlanProject, 'timeline' | 'layout' | 'assets' | 'absent'>,
): string {
  const files = jobElements(project.layout, project.assets);
  const shown = new Set<string>();
  for (const track of project.timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind !== 'element') continue;
      const asset = files.get(clip.elementId)?.asset;
      shown.add(`${clip.elementId}${asset != null && project.absent.has(asset.sha256) ? '!' : ''}`);
    }
  }
  return [...shown].sort().join(',');
}
