/**
 * Draws the frames of a video from its time line: the frame plan (`FramePlanner`) says what each
 * frame shows, the compositor (`compose/compositor.ts`) draws it with the same renderer, widgets
 * and scenes as the player, at the video's size, on the canvas of a fixed-size `GameRenderer`. The export draws its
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
 *   the playbacks that go on from one frame to the next (the engine, the cursor's trail, the
 *   shakes; the HUD's elements are a function of those and the time), so a render that starts at
 *   frame `k` first goes through the frames its playbacks have been running since, moving only
 *   that state and drawing nothing (`warmUp`), which gives the frames the whole video would.
 * - **Scenes and the failure effect** are drawn by `scenes/` instead of or over gameplay.
 */

import { currentStyles } from '../render/pack/installed-packs.ts';
import {
  frameKeysOf,
  goThroughFrame,
  hasMod,
  planAtFrame,
  resolveComboColours,
  subframePlans,
} from '@ord/core';
import type { FrameKeys, LayoutRect, MotionBlurSettings, SceneData } from '@ord/core';
import {
  FramePlanner,
  clipLayers,
  clipsOfPlay,
  elementClipFile,
  lookKey,
  shapeOf,
  skinEnvironmentsOf,
  factsOfPlays,
  playField,
  playOf,
  playsOf,
} from '@ord/core/edit';
import type { FramePlan, PerPlay, PlayNumber } from '@ord/core/edit';
import type { ClipLayer, EditTimeline, PlanInput, PlayFacts, PlayfieldLook } from '@ord/core/edit';
import { playedBeatmapColours } from '../playback/beatmap-overrides.ts';
import { createPlaySession } from '../playback/playback-setup.ts';
import type { PlayParts } from '../playback/playback-setup.ts';
import type { WidgetFeed } from '../playback/widget-sources.ts';
import { fadesEarly } from '../render/anim/circle.ts';
import { loadHudFont } from '../render/hud/font.ts';
import { describeStyleWarning } from '../render/hud/hud.ts';
import type { ElementLayers } from '../render/hud/element-layers.ts';
import { UndrawnLog } from '../render/pack/undrawn.ts';
import { styleDefaultBox } from '../render/hud/hud-styles.ts';
import { mediaNeeds, mediaSources, websitePicturesOf } from './clip-media.ts';
import type { ClipMedia } from './clip-media.ts';
import { MissingPicture, windowAssetMedia } from '../render/media/asset-media.ts';
import { windowModIcons } from '../render/media/mod-icon-store.ts';
import { GameRenderer } from '../render/renderer.ts';
import type { HudState, PartLook, RendererConfig } from '../render/types.ts';
import type { LoadedSkin, SkinLoans } from '../render/skin-loans.ts';
import type { SkinResolver } from '../skin/types.ts';
import type { HeldScenes, SceneView } from '../scenes/scene-view.ts';
import { IDENTITY } from '../geometry/affine.ts';
import { Compositor } from './compose/compositor.ts';
import type { PlayGames } from './play-games.ts';
import type { Shot } from './compose/shot-pool.ts';
import { StoryboardMemoryError } from '../render/storyboard/storyboard-textures.ts';
import { ExportFailure } from './export-failure.ts';
import { ManualMusic, SILENT_HIT_SOUNDS } from './manual-music.ts';
import { capturingRenderer } from './shot-capture.ts';
import { FrameRun } from './frame-run.ts';
import type { RunOptions } from './frame-run.ts';

export interface PlanPlay {
  /**
   * The renderers that draw the play, in one skin environment each (the first play's host, a
   * fixed-size renderer at the video's size, draws the rest of the frame); the caller owns them.
   */
  readonly games: PlayGames;
  /** What sessions of the play are made from. */
  readonly play: PlayParts;
  /** Where the information widgets' sources are (the sessions read them when they draw). */
  readonly widgets: Readonly<Pick<WidgetFeed, 'sources'>>;
  /** What the time line is drawn from. */
  readonly facts: PlayFacts;
  /**
   * Makes the playback of the play for the renderers' shot `index`, on its own clock. Absent:
   * a new one each time. A caller that makes more renderers over the same play keeps them
   * (each is made again from the start by the next frame, so they need not be new).
   */
  readonly makeShot?: (index: number, games: PlayGames) => Shot;
}

export interface PlanRenderSetup {
  readonly plays: PerPlay<PlanPlay>;
  /** The video's size in pixels: the renderer's frame. */
  readonly size: { readonly width: number; readonly height: number };
  readonly fps: number;
  readonly motionBlur: MotionBlurSettings;
}

/** What the time line and the look of the video are, which an edit of the project changes. */
export interface PlanProject {
  readonly timeline: EditTimeline;
  /** The hashes of the files the library does not have: their clips draw the placeholder. */
  readonly absent: ReadonlySet<string>;
  /** Missing files by hash, with the name the placeholder shows (`PlanInput.offline`). */
  readonly offline: ReadonlyMap<string, string>;
  /** The cards' views by look (`lookKey`; none without scene data); the caller owns them. */
  readonly scenes: ReadonlyMap<string, SceneView>;
  readonly heldScenes?: HeldScenes;
  /** Where what a style could not draw is kept; absent: the renderer's own. */
  readonly undrawn?: UndrawnLog | undefined;
  /** What the failure effect reads; null without it (a failure shows the play only). */
  readonly sceneData: readonly SceneData[];
  /** What the elements of each play show where its result is (cards, or no play). */
  readonly results: PerPlay<Readonly<HudState>>;
}

/** How `PlanRenderer.render` gets to a frame that does not follow the last one (see `RunOptions`). */
export type RenderOptions = RunOptions;

/** Where in a card `warmScenes` shows it, ms: past its entrance, so that all of it is drawn. */
const WARM_SCENE_MS = 3000;

export class PlanRenderer {
  /** The elements' parts and the compositor of the project, made once for it. */
  private compositor: Compositor;
  private readonly elements: PerPlay<ElementLayers>;
  private scenes: ReadonlyMap<string, SceneView>;
  private input: PlanInput;
  private planner: FramePlanner;
  /** What the warm-up's search knows of the frames of `planner`. */
  private frameKeys: FrameKeys;
  private readonly setup: PlanRenderSetup;
  /** What each clip shows of the library and the website: what its frames are decoded from. */
  private mediaOf: ReadonlyMap<string, ClipMedia>;
  /** The skins whose mod icons the clips draw: loaded before a frame is drawn that waits for its media. */
  private iconSkins: ReadonlySet<string>;
  private readonly run: FrameRun;
  private disposed = false;
  private readonly undrawn: UndrawnLog;
  private sceneData: readonly SceneData[];
  private readonly warmed = new WeakSet<SceneView>();
  readonly warnings: readonly string[];
  /** The boxes of the clips that have none of their own (`PlanInput.resolvedRects`). */
  readonly resolvedRects: ReadonlyMap<string, LayoutRect>;

  constructor(setup: PlanRenderSetup, project: PlanProject) {
    this.setup = setup;
    this.scenes = project.scenes;
    this.sceneData = project.sceneData;
    this.undrawn = project.undrawn ?? new UndrawnLog();
    const game = setup.plays.first.games.host;
    const facts = setup.plays.map((each) => each.facts);
    const { timeline } = project;
    // The looks some clip has, but not those whose file the library lacks: nothing is made of
    // them (a part would ask for the file), their clips draw the placeholder.
    const looksOf = setup.plays.map(() => new Map<string, PartLook>());
    const lost = new Map<string, PartLook>();
    // The environment each skin element draws with: the one loaded for it among its play's.
    const environments = setup.plays.map((_, play) =>
      skinEnvironmentsOf(clipsOfPlay(timeline, play), shapeOf(timeline), currentStyles()),
    );
    for (const track of timeline.video) {
      for (const clip of track.clips) {
        if (clip.kind !== 'element') continue;
        const key = lookKey(clip);
        const file = elementClipFile(clip, currentStyles());
        const environment = environments.of(playOf(clip)).of(clip);
        const look: PartLook = {
          key,
          shape: shapeOf(timeline),
          type: clip.type,
          styleId: clip.styleId,
          options: clip.options,
          theme: clip.theme,
          ...(clip.player === undefined ? {} : { player: clip.player }),
          ...(clip.rows === undefined ? {} : { rows: clip.rows }),
          ...(clip.skinId === undefined ? {} : { skinId: clip.skinId }),
          ...playField(playOf(clip)),
          ...(environment === null ? {} : { environment }),
        };
        if (file === null || !project.absent.has(file)) looksOf.of(playOf(clip)).set(key, look);
        else lost.set(key, look);
      }
    }
    const elements = setup.plays.map(({ games }, play) =>
      games.host.elementLayers(
        {
          looks: [...looksOf.of(play).values()],
          skinOf: (environment) => games.skinOf(environment),
        },
        () => game.backgroundPicture,
      ),
    );
    this.elements = elements;
    for (const each of elements.all()) each.layout(game.frameLayout);
    const warnings = elements.map((each) => each.warnings.map(describeStyleWarning));
    this.warnings = [
      ...warnings.first,
      ...warnings
        .all()
        .slice(1)
        .flat()
        .filter((each) => !warnings.first.includes(each)),
    ];
    // The boxes of the clips that have none of their own, worked out once.
    const resolvedRects = new Map<string, LayoutRect>();
    for (const [play, looks] of looksOf.entries()) {
      const parts = elements.of(play);
      for (const key of looks.keys()) {
        if (parts.has(key)) resolvedRects.set(key, parts.box(key, null));
      }
    }
    // A look whose file is missing has no part, but its clips draw the placeholder in the box
    // the style gives.
    for (const [key, look] of lost) {
      const box = styleDefaultBox(look, shapeOf(timeline));
      if (box !== null) resolvedRects.set(key, box);
    }
    const playfieldBox = game.elementBoxes().get('playfield');
    if (playfieldBox !== undefined) resolvedRects.set('playfield', playfieldBox);
    this.resolvedRects = resolvedRects;
    this.input = {
      timeline,
      facts: factsOfPlays(facts, playsOf(timeline)),
      frameMs: 1000 / setup.fps,
      offline: project.offline,
      styles: currentStyles(),
      resolvedRects,
    };
    this.planner = new FramePlanner(this.input);
    this.mediaOf = mediaSources(timeline);
    this.iconSkins = modIconSkinsOf(timeline);
    this.frameKeys = frameKeysOf(this.planner, setup.fps);
    this.compositor = new Compositor({
      games: setup.plays.map((each) => each.games),
      timeline,
      facts,
      size: setup.size,
      makeShot: (index, play) => this.makeShot(index, play),
      scenes: project.scenes,
      heldScenes: project.heldScenes,
      storyboard: setup.plays.first.play.data.storyboard,
      elements,
      undrawn: this.undrawn,
      results: project.results,
      resolvedRects,
    });
    this.run = new FrameRun({
      restart: () => this.compositor.restart(),
      keysAt: (index) => this.frameKeys.keysAt(index),
      runFrom: (index, floor) => this.frameKeys.runFrom(index, floor),
      advance: (index) => this.advanceFrame(index),
      draw: (index, wait) => this.drawFrame(index, wait),
      disposed: () => this.disposed,
    });
  }

  /** A playback of `play` on its own manual clock, drawing with its renderers' shot `index`. */
  private makeShot(index: number, play: PlayNumber): Shot {
    const own = this.setup.plays.of(play);
    if (own.makeShot !== undefined) return own.makeShot(index, own.games);
    return createShot(own.play, own.widgets, own.games, index);
  }

  /**
   * The time line changed to `timeline`, which shows the same elements (`partsOf` is the same):
   * the frames are drawn from it from now on, and nothing is made again.
   */
  setTimeline(timeline: EditTimeline): void {
    this.input = { ...this.input, timeline };
    this.planner = new FramePlanner(this.input);
    this.mediaOf = mediaSources(timeline);
    this.iconSkins = modIconSkinsOf(timeline);
    this.frameKeys = frameKeysOf(this.planner, this.setup.fps);
    // What the playbacks went through may have changed.
    this.run.invalidate();
    this.compositor.setTimeline(timeline);
  }

  /** The plan of the frame `time` (video ms) of the project. */
  planAt(time: number, whole: number = time): FramePlan {
    return planAtFrame(this.planner, time, whole);
  }

  /**
   * Draws frame `index` of the video (with its subframes). Frames are drawn in increasing
   * order; a first frame, or one that does not follow the last, is a start (see `RenderOptions`).
   * Resolves to whether the frame is the one the whole video has: the playbacks were
   * exactly at the frame before it.
   */
  render(index: number, options: RenderOptions = {}): Promise<boolean> {
    return this.run.render(index, options);
  }

  /** Goes through frame `index` without drawing it (see the compositor). */
  private advanceFrame(index: number): void {
    const { fps, motionBlur } = this.setup;
    goThroughFrame(this.planner, fps, motionBlur, index, this.compositor);
  }

  /** Draws frame `index` (with its subframes) to the output. */
  private async drawFrame(index: number, wait: boolean): Promise<void> {
    const { fps, motionBlur } = this.setup;
    const { times, plans } = subframePlans(this.planner, fps, motionBlur, index);
    const compositor = this.compositor;
    compositor.beginFrame();
    await this.prepareMedia(plans, wait);
    if (plans.length === 1) {
      compositor.compose(plans[0]!, times[0]!, null);
    } else {
      // Every subframe is drawn into `frame` and added into `sum` at 1/N of its value.
      const kit = compositor.drawing;
      const sum = kit.texture('sum', kit.floatTargets());
      const frame = kit.texture('frame');
      kit.clearTransparent(sum);
      plans.forEach((plan, i) => {
        compositor.compose(plan, times[i]!, frame);
        kit.addInto(frame, sum, 1 / plans.length);
      });
      kit.present(sum);
    }
    compositor.endFrame();
  }

  /**
   * The pictures the storyboard shows in the frame: an export waits for them (so that the frame
   * never depends on how fast they loaded, and fails with the reason when they do not fit the
   * memory); the preview asks for them and draws what is there.
   */
  private async prepareStoryboard(layers: readonly ClipLayer[], wait: boolean): Promise<void> {
    const source = this.setup.plays.first.play.data.storyboard;
    if (source === null || !layers.some((layer) => layer.kind === 'storyboard')) return;
    const paths = new Set<string>();
    this.compositor.storyboardPictures(layers, paths);
    if (!wait) {
      source.textures.request(paths);
      return;
    }
    try {
      await source.textures.prepare(paths);
    } catch (error) {
      if (error instanceof StoryboardMemoryError) throw new ExportFailure(error.message);
      throw error;
    }
  }

  /** Decodes the frames of the pictures and videos the plans show. */
  private async prepareMedia(plans: readonly FramePlan[], wait: boolean): Promise<void> {
    // A frame never depends on how fast a skin loaded: an export waits for the mod icons.
    if (wait && this.iconSkins.size > 0) await windowModIcons().ready(this.iconSkins);
    const layers = plans.map((plan) => clipLayers(plan.layers));
    await this.prepareStoryboard(layers.flat(), wait);
    const { files, pictures } = mediaNeeds(
      this.mediaOf,
      layers,
      this.setup.plays.map(({ widgets }, play) =>
        websitePicturesOf(widgets.sources, this.sceneData[play - 1] ?? null),
      ),
    );
    const needs = [...files, ...pictures];
    windowAssetMedia().onScreen(needs);
    if (needs.length === 0) return;
    // Drawn as it is when not waiting: drawing asks the media for the frames it lacks.
    if (!wait) return;
    try {
      await windowAssetMedia().prepare(needs);
    } catch (error) {
      if (error instanceof MissingPicture) throw new ExportFailure(error.message);
      throw error;
    }
  }

  /**
   * The scenes' views and data were made after the renderer: its cards are drawn from them from
   * now on, and the new views are warmed. Nothing the playbacks go on from changes, so a warm-up
   * under way carries on.
   */
  setScenes(
    scenes: ReadonlyMap<string, SceneView>,
    sceneData: readonly SceneData[],
    heldScenes?: HeldScenes,
  ): void {
    this.scenes = scenes;
    this.sceneData = sceneData;
    this.compositor.setScenes(scenes, heldScenes);
    this.warmScenes();
  }

  /**
   * Draws each card once into a texture nobody sees: the first draw of a card makes its textures
   * and shaders, which takes a good part of a second on a slow graphics card, and the preview
   * does it before the playhead gets there instead of in the frame that shows the card. The
   * frames it draws are not the video's: nothing of the playbacks or the elements is touched.
   */
  warmScenes(): void {
    const views = [...this.scenes.values()].filter((view) => !this.warmed.has(view));
    if (this.disposed || views.length === 0) return;
    const kit = this.compositor.drawing;
    const target = kit.texture('warm');
    for (const view of views) {
      this.warmed.add(view);
      // As a card on its own, whole: its entrance and exit play, nothing of the play behind it.
      view.update(WARM_SCENE_MS, 2 * WARM_SCENE_MS);
      kit.drawMapped([view.display], IDENTITY, 1, null, target);
    }
  }

  /** The lines of the text clip `clipId` as the last frame drew it, in its own coordinates; null for none. */
  textLines(clipId: string): LayoutRect[] | null {
    return this.compositor.textLinesOf(clipId);
  }

  /** The clips a frame drawn so far shows nothing of, the earliest such moment first. */
  undrawnClips(): ReturnType<UndrawnLog['clipsIn']> {
    return this.undrawn.clipsIn(this.input.timeline);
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
    for (const each of this.elements.all()) each.destroy();
  }
}

/** A playback of `play` on its own manual clock, drawing with the renderers' shot `index`. */
export function createShot(
  play: PlayParts,
  widgets: Readonly<Pick<WidgetFeed, 'sources'>>,
  games: Pick<PlayGames, 'resetShot'>,
  index: number,
): Shot {
  const music = new ManualMusic();
  // The session's frames are kept and drawn by the compositor, into the target it chooses.
  const { renderer, captured } = capturingRenderer(() => games.resetShot(index));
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
  /**
   * How the play is drawn when the renderer is made: the video's first playfield's look (the
   * playback is loaded with its skin). Each play is drawn with its own clip's look afterwards
   * (`GameRenderer.setPlayLook`).
   */
  readonly look: PlayfieldLook;
  /** The video's size in pixels. */
  readonly size: { readonly width: number; readonly height: number };
  /** Lends the images the renderers of the video draw. */
  readonly skins: SkinLoans;
}

/** The renderer config the fixed-size renderers of a video's plays have in common. */
function planGameConfig(
  container: HTMLElement,
  play: Pick<PlayParts, 'data' | 'rules'>,
  look: PlayfieldLook,
  frame: { readonly width: number; readonly height: number },
  fixedSize: boolean,
  skin: SkinResolver,
): RendererConfig {
  const { data, rules } = play;
  const colours = playedBeatmapColours(data.parsed.colours, look);
  return {
    container,
    frame: { width: frame.width, height: frame.height },
    fixedSize,
    beatmap: data.beatmap,
    hitWindows: rules.hitWindows(data.beatmap.difficulty),
    skin,
    comboColours: resolveComboColours(colours.combo, skin.ini.colours.combo),
    sliderBorder: colours.sliderBorder,
    sliderTrackOverride: colours.sliderTrackOverride,
    backgroundUrl: data.backgroundUrl,
    // The background is a clip of the time line (`BackgroundClip`), drawn by the compositor.
    drawBackground: false,
    options: {
      hidden: hasMod(rules.mods, 'HD'),
      classicFade: fadesEarly(rules),
      fadeMissedTicks: rules.client === 'lazer',
      // The renderer draws no background here, so its dimming is never used.
      backgroundDim: 0,
      cursorSize: look.cursorSize,
      automaticCursorSize: look.automaticCursorSize,
      hideHit300: look.hideHit300,
    },
    video: {},
  };
}

/**
 * The fixed-size renderer that draws the plays of a video (the gameplay only: the element clips
 * are `PlanRenderer`'s) in the skin the play was loaded with. Its canvas is the video's size, and
 * keeps what was drawn. It owns the WebGL context the compositor draws with; the plays of other
 * skins are drawn by renderers that share it (`PlayGames`).
 */
export async function createPlanGame(input: PlanGameInput): Promise<GameRenderer> {
  await loadHudFont();
  // The renderer draws the plays only: the element clips are the compositor's (`ElementLayers`).
  const { container, play, look, size, skins } = input;
  return GameRenderer.create({
    ...planGameConfig(container, play, look, size, true, play.data.skin),
    textures: skins.borrow(play.data, 'whole'),
  });
}

/**
 * A renderer for the plays of another skin environment, drawing with the WebGL context of
 * `host` (the renderer `createPlanGame` made): what it draws lands in the same textures and canvas.
 * It draws no background, as the host does not.
 */
export async function createEnvironmentGame(
  host: GameRenderer,
  input: Omit<PlanGameInput, 'look' | 'size'> & {
    /** The video's size; absent for the player's, which is laid out in its container. */
    readonly size?: PlanGameInput['size'] | undefined;
    readonly loaded: LoadedSkin;
    readonly look: PlayfieldLook;
  },
): Promise<GameRenderer> {
  const { container, play, look, size, loaded, skins } = input;
  // Without a size the renderer fits the host's frame in its container, as the player's does.
  const frame = size ?? host.frameLayout.frame;
  return GameRenderer.create({
    ...planGameConfig(container, play, look, frame, size !== undefined, loaded.skin),
    sharedRenderer: host.pixiRenderer,
    textures: skins.borrow(loaded, 'whole'),
    // The host has the picture; a shared renderer has no use for one.
    backgroundUrl: null,
  });
}

/** The skins whose mod icons the element and card clips of `timeline` draw. */
function modIconSkinsOf(timeline: Readonly<Pick<EditTimeline, 'video'>>): Set<string> {
  const skins = new Set<string>();
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if ((clip.kind === 'element' || clip.kind === 'scene') && clip.skinId !== undefined) {
        skins.add(clip.skinId);
      }
    }
  }
  return skins;
}

/**
 * What the parts a `PlanRenderer` makes for a project depend on besides the project's look: the
 * looks the time line's clips have (each once, whatever number of clips have it), which of
 * those are missing and, with `games`, which loaded skin each skin element is made with (as a
 * string, to compare: a part is made again when its skin finishes loading or is let go of).
 */
export function partsOf(
  project: Pick<PlanProject, 'timeline' | 'absent'>,
  games?: PerPlay<Pick<PlayGames, 'skinOf'>>,
): string {
  const shown = new Set<string>();
  const environments = new Map(
    playsOf(project.timeline).map((play) => [
      play,
      skinEnvironmentsOf(
        clipsOfPlay(project.timeline, play),
        shapeOf(project.timeline),
        currentStyles(),
      ),
    ]),
  );
  for (const track of project.timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind !== 'element') continue;
      const file = elementClipFile(clip, currentStyles());
      const play = playOf(clip);
      const environment = environments.get(play)?.of(clip) ?? null;
      const token = environment === null ? undefined : games?.of(play).skinOf(environment)?.token;
      shown.add(
        `${lookKey(clip)}${file !== null && project.absent.has(file) ? '!' : ''}${token === undefined ? '' : `@${token}`}`,
      );
    }
  }
  return [...shown].sort().join('\n');
}
