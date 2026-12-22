/**
 * The gameplay renderer: draws a processed beatmap at any time from the play
 * state passed in with each frame (see `types.ts` for the inputs).
 *
 * Usage:
 *
 * ```ts
 * const renderer = await GameRenderer.create({ container, beatmap, hitWindows, skin, comboColours, backgroundUrl, options });
 * const objects = createObjectPlayStates(beatmap);   // mutate in place as the game goes
 * const frame: RenderFrame = { time: 0, cursor: null, hud, objects };
 * // every animation frame:
 * frame.time = clock.now();
 * renderer.render(frame);
 * // on resize: renderer.resize();   when leaving: renderer.destroy();
 * ```
 *
 * The picture is a pure function of the frame (plus the shakes seen so far):
 * the time may jump backwards or forwards freely. To start over, reset the
 * object states and call `renderer.reset()`.
 *
 * Everything is drawn in a fixed output frame (see `layout.ts`); the stage
 * is scaled as a whole to show that frame at the size that fits the
 * container, so the window size never changes the composition. A
 * fixed-size renderer (`RendererConfig.fixedSize`, the export's) has a canvas
 * of exactly the frame's size at resolution 1, whatever the container's size.
 *
 * Scene graph, bottom to top (the layer order of osu! stable):
 *
 *   backgrounds, HUD elements and dips to black of the play's track and lower ones, by track
 *   playfield (osu! pixels): follow points, judgement sprites, hit objects,
 *     slider balls and follow circles, approach circles
 *   spinners (virtual 640x480 pixels)
 *   the Flashlight mod's darkness (frame pixels)
 *   cursor trail, cursor (frame pixels)
 *   the failure effect (the player's), which may change all of the above
 *   the same of the higher tracks
 */

import {
  AlphaFilter,
  Container,
  type RenderTexture,
  type Texture,
  type WebGLRenderer,
} from 'pixi.js';
import type { Anchor, HitObject, HitWindows, LayoutRect, SkinIni, StyleWarning } from '@ord/core';
import { Backdrop } from './backdrop.ts';
import type { BackgroundShown } from './backdrop.ts';
import { createObjectLayers, createRenderContext } from './context.ts';
import type { RenderContext } from './context.ts';
import { cursorSizeFor } from './cursor.ts';
import { FlashlightOverlay } from './flashlight.ts';
import type { PlayRoute } from './play-route.ts';
import { PlayLook } from './play-look.ts';
import type { FrameLayout } from './hud/element.ts';
import { ElementLayers } from './hud/element-layers.ts';
import { Hud, defaultVideoLook } from './hud/hud.ts';
import type { DrawnPart } from './hud/hud.ts';
import { OUTPUT_FRAME, computeLayout, playfieldBox } from './layout.ts';
import type { FrameSize, Layout } from './layout.ts';
import { deviceResolution, hostFit, sameLayout } from './frame-fit.ts';
import { ObjectViews } from './object-views.ts';
import { destroyImageTexture } from './skin-textures.ts';
import type { SkinTextures } from './skin-textures.ts';
import { loadRendererParts } from './renderer-load.ts';
import { RendererShots } from './shots.ts';
import type { ShotIndex } from './shots.ts';
import { createSkinSource } from './skin-source.ts';
import { SliderBodyFactory } from './slider-body.ts';
import { ThroughSkins } from './through-skin.ts';
import { TrackStack } from './track-stack.ts';
import type {
  LookOptions,
  Moment,
  RenderFrame,
  RendererConfig,
  SceneShown,
  SkinSource,
  StageLook,
  VideoLook,
} from './types.ts';

const FULL_BACKGROUND: BackgroundShown = {
  track: -1,
  placement: {
    rect: null,
    position: [0, 0],
    scale: 1,
    rotation: 0,
    opacity: 1,
    crop: [0, 0, 0, 0],
  },
  opacity: 1,
  dim: 0,
  blur: 0,
  colour: null,
};

export class GameRenderer {
  /** The canvas, already appended to the container given at creation. */
  readonly canvas: HTMLCanvasElement;

  private readonly host: HTMLElement;
  private readonly renderer: WebGLRenderer;
  /** Whether `renderer` is this one's to destroy: false for one shared by another (`RendererConfig.sharedRenderer`). */
  private readonly ownsRenderer: boolean;
  private readonly textures: SkinTextures;
  /** What the skin's textures take decoded, bytes. */
  readonly skinBytes: number;
  /** The skin as loaded: what a part of another renderer's HUD that is to draw this skin's pictures is made with. */
  readonly skin: SkinSource;
  private readonly backgroundTexture: Texture | null;
  /** What a style pack that shows the background reads it with. */
  private readonly background = (): Texture | null => this.backgroundTexture;
  private readonly sliderBodies: SliderBodyFactory;
  private readonly context: RenderContext;
  private readonly objects: readonly HitObject[];

  /** What a failure effect may change: the play and what is behind it. */
  private readonly stage = new Container();
  /** What lies over the play and a failure effect. */
  private readonly front = new Container();
  /**
   * What is drawn: the stage, as a child, so that its own opacity and filters (which the
   * export's failure effect changes) apply; those of the container a render starts from do not.
   */
  private readonly root: Container;
  private readonly tracks = new TrackStack();
  /** Null when the time line draws the backgrounds (`RendererConfig.drawBackground`). */
  private readonly backdrop: Backdrop | null;
  private overlay: Container | null = null;
  /** The whole play, drawn as one picture where it is translucent. */
  private readonly play = new Container();
  private playFade: AlphaFilter | null = null;
  private readonly playfield = new Container({ label: 'play' });
  private readonly spinnerLayer = new Container();
  private readonly flashlight = new FlashlightOverlay();
  /** See {@link GameRenderer.stageLook}. */
  private readonly look: StageLook = {
    stage: this.stage,
    play: new PlayLook(this.stage, () => this.playLayers),
  };
  /** The layers of the play (not the background or the HUD): the objects, the spinners, the flashlight's darkness, the cursor. */
  private readonly playLayers: readonly Container[];
  private hud: Hud;
  private readonly skinIni: SkinIni;
  private readonly hitWindows: Readonly<HitWindows>;
  /** The cursor and the shakes of each shot (see `drawTo`). */
  private readonly shots: RendererShots;
  private dimAmount: number;
  /** The frames whose play another renderer (of another skin) draws. */
  private readonly through: ThroughSkins;
  /** The circle size the play is drawn with, for the automatic cursor size. */
  private readonly circleSize: number;
  /** Size of the output frame: fixed for the renderer's lifetime. */
  private readonly frame: FrameSize;
  /** The canvas is the frame's size at resolution 1 (`RendererConfig.fixedSize`). */
  private readonly fixed: boolean;
  /** The layout of the frame's contents as drawn now: `base`, or with the playfield where the time line puts it. */
  private layout: Layout;
  /** The layout the video's own playfield element gives (what the elements' boxes are worked out in). */
  private base: Layout;
  private video: Pick<VideoLook, 'clock' | 'playfield' | 'scene' | 'skinAt'>;
  private shownTime = 0;
  private shown: Moment | null = null;
  /** How the frame was last fitted in its container (see `resize`). */
  private fit = { resolution: 1, scale: 1 };
  private readonly views: ObjectViews;
  private readonly onContextLost: () => void;
  /**
   * The WebGL context is gone. From then on `render` and `resize` do nothing,
   * for good: once the canvas has fired `webglcontextrestored`, a new
   * renderer is created from the same configuration and this one destroyed.
   */
  private lost = false;
  private destroyed = false;

  /** Whether it was destroyed. */
  get isDestroyed(): boolean {
    return this.destroyed;
  }

  /**
   * Creates a renderer and loads everything it needs. When the promise
   * resolves, all textures are decoded and on the GPU: `render` never waits.
   *
   * @throws When WebGL 2 is not available.
   */
  static async create(config: RendererConfig): Promise<GameRenderer> {
    return loadRendererParts(
      config,
      (renderer, textures, background) => new GameRenderer(config, renderer, textures, background),
    );
  }

  private constructor(
    config: RendererConfig,
    renderer: WebGLRenderer,
    textures: SkinTextures,
    backgroundTexture: Texture | null,
  ) {
    const { beatmap, skin } = config;
    this.stage.addChild(this.tracks.under, this.play);
    this.front.addChild(this.tracks.over);
    this.root = new Container({ children: [this.stage, this.front] });
    this.host = config.container;
    this.renderer = renderer;
    this.ownsRenderer = config.sharedRenderer === undefined;
    this.textures = textures;
    this.skinBytes = textures.bytes;
    this.skin = createSkinSource(textures, skin.ini);
    this.backgroundTexture = backgroundTexture;
    this.objects = beatmap.hitObjects;
    this.frame = config.frame ?? OUTPUT_FRAME;
    this.fixed = config.fixedSize === true;
    const video: VideoLook = config.video ?? defaultVideoLook();
    this.layout = this.base = this.layoutOf();
    this.video = video;
    this.skinIni = skin.ini;
    this.hitWindows = config.hitWindows;
    this.dimAmount = Math.min(1, Math.max(0, config.options.backgroundDim));

    this.canvas = renderer.canvas as HTMLCanvasElement;
    if (this.ownsRenderer) {
      this.canvas.classList.add('game-canvas');
      this.host.appendChild(this.canvas);
    }

    // Upload every texture now so that the first use during play costs nothing.
    for (const source of textures.sources) renderer.texture.initSource(source);
    if (backgroundTexture) renderer.texture.initSource(backgroundTexture.source);

    // Scene.
    this.backdrop =
      config.drawBackground === false ? null : new Backdrop(this.tracks, backgroundTexture);

    const layers = createObjectLayers(this.playfield, this.spinnerLayer);
    this.spinnerLayer.sortableChildren = true;

    this.sliderBodies = new SliderBodyFactory(renderer);
    this.context = createRenderContext({
      beatmap,
      skin,
      textures,
      layers,
      sliderBodies: this.sliderBodies,
      comboColours: config.comboColours,
      sliderBorder: config.sliderBorder ?? null,
      sliderTrackOverride: config.sliderTrackOverride ?? null,
      hidden: config.options.hidden,
      earlyFade: config.options.classicFade
        ? { ok: config.hitWindows.hit100, meh: config.hitWindows.hit50 }
        : null,
      fadeMissedTicks: config.options.fadeMissedTicks ?? false,
      hideHit300: config.options.hideHit300 ?? false,
      pixelsPerUnit: 1,
    });

    this.hud = this.makeHud(video);
    this.circleSize = beatmap.difficulty.circleSize;
    this.shots = new RendererShots(
      textures,
      skin.ini,
      this.objects.length,
      this.cursorSize(config.options),
    );
    this.playLayers = [
      this.playfield,
      this.spinnerLayer,
      this.flashlight.container,
      this.shots.layer,
    ];
    this.play.addChild(...this.playLayers);

    const difficulty = beatmap.difficulty;
    this.views = new ObjectViews(this.context, this.objects, {
      preempt: difficulty.preempt,
      fadeIn: difficulty.fadeIn,
      stays: config.hitWindows.hit50,
    });

    // A lost context takes every GPU resource with it, and not all of them
    // come back when the browser restores it. This renderer therefore stays
    // dead from then on; the owner replaces it (see `contextLost`).
    this.onContextLost = () => {
      this.lost = true;
    };
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);

    this.through = new ThroughSkins(this, {
      renderer,
      root: this.root,
      stage: this.stage,
      play: this.play,
      front: this.front,
      overlay: () => this.overlay,
      updateHud: (frame) => this.updateHud(frame),
      drawPlayOver: (other, frame) => other.drawPlayOver(frame, this.layout, this.fit),
    });

    this.resize();
  }

  private makeHud(video: VideoLook): Hud {
    const { textures, skinIni, hitWindows, background, tracks } = this;
    return new Hud(textures, skinIni, hitWindows, video, background, tracks);
  }

  private updateHud(frame: RenderFrame): void {
    const skinId = this.video.skinAt?.(this.shown) ?? null;
    this.hud.update(frame.hud, frame.time, this.shown?.at, skinId);
  }

  /** The layout of the frame with the playfield in its own place (the time line moves it, see `VideoLook.playfield`). */
  private layoutOf(): Layout {
    return computeLayout(this.frame.width, this.frame.height, null);
  }

  /**
   * Draws `video` from the next frame on (the studio's edits): the playfield where the time line
   * puts it, and the HUD made again, or only placed again when nothing but the clips' places,
   * turns and opacity changed.
   */
  setVideo(video: Readonly<VideoLook>): void {
    if (this.destroyed || this.lost) return;
    this.layout = this.base = this.layoutOf();
    this.video = video;
    if (!this.hud.retarget(video)) {
      const shown = this.hud.isShown;
      this.hud.destroy();
      this.hud = this.makeHud(video);
      this.hud.setShown(shown);
    }
    this.resize();
  }

  /**
   * Each drawn look's box in the 1920x1080 reference frame before it is turned, by look key (see
   * `Hud.boxes`), and the playfield's under `playfield`: what the studio selects and moves.
   */
  elementBoxes(): Map<string, LayoutRect> {
    return this.hud.boxes(this.layout).set('playfield', playfieldBox(this.base));
  }

  /**
   * What each look is drawn as now (see `Hud.drawn`), and the playfield as the frame has it now.
   */
  drawnElements(): DrawnPart[] {
    return [
      ...this.hud.drawn(this.layout),
      { id: 'playfield', visible: true, box: playfieldBox(this.layout), rotation: 0, opacity: 1 },
    ];
  }

  /**
   * The lines of the text of the look `key` as drawn, in its box's own coordinates; null for none.
   */
  textLines(key: string): LayoutRect[] | null {
    return this.hud.textLines(key);
  }

  /** Call after the container element changed size. */
  resize(): void {
    if (this.destroyed || this.lost) return;
    const fit = hostFit(this.host, this.frame, this.fixed);
    // The device pixel ratio changes with browser zoom and between monitors.
    // A shared renderer is sized by its owner and draws at the resolution the owner gave it.
    const resolution = this.fixed
      ? 1
      : this.ownsRenderer
        ? deviceResolution()
        : this.renderer.resolution;
    const resolutionChanged = resolution !== this.renderer.resolution;
    if (this.ownsRenderer) this.renderer.resize(fit.width, fit.height, resolution);
    this.fit = { resolution, scale: fit.scale };
    this.stage.scale.set(fit.scale);
    this.front.scale.set(fit.scale);
    this.placeLayout(resolution, fit.scale, resolutionChanged);
  }

  /** Null: the beatmap's background under the renderer's own dimming. */
  private drawScene(scene: SceneShown | null): void {
    if (scene !== null) this.tracks.splitAt(scene.track);
    const { backgrounds, covers } = scene ?? {
      backgrounds: [{ ...FULL_BACKGROUND, dim: this.dimAmount }],
      covers: [],
    };
    this.backdrop?.show(backgrounds, covers, this.frame, this.fit.scale);
  }

  /** `opacity` of the whole play; 0 draws none. */
  private fadePlay(opacity: number): void {
    this.play.visible = opacity > 0;
    if (this.playFade === null) {
      if (opacity >= 1) return;
      const inherit = { resolution: 'inherit', antialias: 'inherit' } as const;
      this.playFade = new AlphaFilter({ alpha: opacity, ...inherit });
      this.play.filters = [this.playFade];
    }
    this.playFade.alpha = opacity;
    this.playFade.enabled = opacity < 1;
  }

  /** Puts the contents of the frame where `this.layout` says (the part of `resize` that follows the layout). */
  private placeLayout(resolution: number, fitScale: number, resolutionChanged: boolean): void {
    const layout = this.layout;
    this.playfield.position.set(layout.playfieldX, layout.playfieldY);
    this.playfield.scale.set(layout.scale);
    this.spinnerLayer.position.set(layout.virtualX, layout.virtualY);
    this.spinnerLayer.scale.set(layout.scale);
    this.flashlight.layout(layout);
    // Rasterised parts are made for the size the frame is actually shown at.
    this.hud.layout({ frame: layout, resolution: resolution * fitScale });

    const pixelsPerUnit = layout.scale * fitScale;
    if (this.context.pixelsPerUnit !== pixelsPerUnit || resolutionChanged) {
      this.context.pixelsPerUnit = pixelsPerUnit;
      this.views.rescale();
    }
  }

  /**
   * Puts the playfield where the time line has it at the moment shown (`VideoLook.playfield`),
   * or back where the layout has it. Only the live renderer does this: an export's composition
   * moves the playfield by the clip's box (`setPlayfield`).
   */
  private followPlayfield(): void {
    if (this.video.playfield === undefined) return;
    const rect = this.video.playfield(this.shown);
    const next =
      rect === null ? this.base : computeLayout(this.frame.width, this.frame.height, rect);
    if (sameLayout(next, this.layout)) return;
    this.layout = next;
    this.placeLayout(this.fit.resolution, this.fit.scale, false);
  }

  /**
   * Draws the playfield in `rect` (reference pixels; null: where the layout puts it) from the next
   * draw on, as a play clip's box does. Fixed-size renderers only; nothing happens when it is
   * already there.
   */
  setPlayfield(rect: LayoutRect | null, anchor: Anchor): void {
    if (this.destroyed || this.lost) return;
    if (!this.fixed) throw new Error('Only a fixed-size renderer moves its playfield');
    const next = computeLayout(this.frame.width, this.frame.height, rect, anchor);
    if (sameLayout(next, this.layout)) return;
    this.layout = next;
    this.placeLayout(1, 1, false);
  }

  /** The layout of the frame, as the elements of a fixed-size renderer are laid out in it. */
  get frameLayout(): FrameLayout {
    return { frame: this.layout, resolution: 1 };
  }

  /**
   * Takes shot `shot`'s frame into its cursor trail and shakes without drawing anything: what
   * `drawTo` does to them, for the frames an export skips to start in the middle of a clip.
   */
  trackShot(frame: RenderFrame, shot: ShotIndex): void {
    if (this.destroyed || this.lost) return;
    this.shots.use(shot);
    this.shots.shakes.update(frame.time, frame.notifications);
    this.shots.cursor.update(frame.cursor, this.layout, frame.wallTime ?? performance.now());
  }

  /** The parts that draw `look`'s looks (not the playfield) in this skin (`ElementLayers`). */
  elementLayers(look: Readonly<VideoLook>): ElementLayers {
    return new ElementLayers(this.textures, this.skinIni, this.hitWindows, look, this.background);
  }

  /**
   * Draws one frame. Cheap to call with any time: nothing that depends on
   * the beatmap time is carried over between frames. (A few short fades and
   * flashes run in real time; see `reset`.)
   */
  render(frame: RenderFrame): void {
    if (this.destroyed || this.lost) return;
    this.shownTime = frame.time;
    this.shown = this.video.clock?.(frame.time) ?? null;
    const scene = this.video.scene?.(this.shown) ?? null;
    this.drawScene(scene);
    const drawer = this.through.choose(this.through.routeAt(this.shown));
    drawer.fadePlay(scene?.play ?? 1);
    this.followPlayfield();
    if (drawer === this) {
      this.prepare(frame);
      this.renderer.render(this.root);
      return;
    }
    this.through.draw(frame, drawer);
  }

  /**
   * Draws the play of `frame` over what the WebGL context has drawn so far, laid out as the
   * renderer sharing the context is (`layout` in a `fit` of its container): no background, no HUD.
   */
  private drawPlayOver(
    frame: RenderFrame,
    layout: Layout,
    fit: { resolution: number; scale: number },
  ): void {
    if (this.destroyed || this.lost) return;
    const moved = fit.scale !== this.fit.scale || fit.resolution !== this.fit.resolution;
    if (moved || !sameLayout(layout, this.layout)) {
      this.layout = layout;
      this.fit = { resolution: fit.resolution, scale: fit.scale };
      this.stage.scale.set(fit.scale);
      this.placeLayout(fit.resolution, fit.scale, false);
    }
    this.prepare(frame, false);
    this.renderer.render({ container: this.root, clear: false });
  }

  /**
   * Draws each live frame as `routing` says for its moment of the video: in the skin of the
   * renderer it names (another one made for the environment), with the cursor and 300s it gives.
   * What it gives is read at every frame, so editing the project needs no
   * load. Null goes back to this renderer's own skin and `setLook`.
   */
  setPlayRouting(routing: ((moment: Moment | null) => PlayRoute | null) | null): void {
    this.through.setRouting(routing);
  }

  /**
   * Draws one frame into `target` (a render texture of the frame's size), or onto the canvas
   * when null, for the export's composition: the play alone, without the HUD. `shot` picks the
   * cursor trail and shakes. `clear`: whether the target is cleared first (to
   * black); false draws over what is in it, as a renderer without a background does over the
   * background clip. Fixed-size renderers only.
   */
  drawTo(
    frame: RenderFrame,
    target: RenderTexture | null,
    options: { shot: ShotIndex; clear: boolean },
  ): void {
    if (this.destroyed || this.lost) return;
    if (!this.fixed) throw new Error('Only a fixed-size renderer draws into textures');
    this.shots.use(options.shot);
    this.prepare(frame, false);
    if (target === null) this.renderer.render({ container: this.root, clear: options.clear });
    else this.renderer.render({ container: this.root, target, clear: options.clear });
  }

  /** The HUD's elements drawn in another style than their own, or not drawn (`Hud.warnings`). */
  get styleWarnings(): readonly StyleWarning[] {
    return this.hud.warnings;
  }

  /**
   * Whether the WebGL context was lost: the renderer draws nothing any more (the player makes a
   * new one; an export fails). The context knows before its event has been told.
   */
  get contextLost(): boolean {
    return this.lost || this.renderer.gl.isContextLost();
  }

  /**
   * The PixiJS renderer, for the export to draw its own layers (the scenes) with the
   * same WebGL context.
   */
  get pixiRenderer(): WebGLRenderer {
    return this.renderer;
  }

  /** The beatmap's background picture as loaded (the time line's background clip draws it); null without one. */
  get backgroundPicture(): Texture | null {
    return this.backgroundTexture;
  }

  /**
   * The gameplay picture as an effect drawn over a play may change it: the whole picture (the
   * player's failure effect takes its colour away) and the play alone, without the background
   * (which the failure effect sinks and fades); nothing else of the scene.
   */
  get stageLook(): StageLook {
    if (this.overlay === null) return this.look;
    return this.through.stageLook(this.look, this.video.clock?.(this.shownTime) ?? null);
  }

  /** Draws `overlay` over the picture (the player's failure effect), or nothing over it (null). */
  setOverlay(overlay: Container | null): void {
    if (this.overlay !== null && !this.overlay.destroyed) this.root.removeChild(this.overlay);
    this.overlay = overlay;
    if (overlay !== null) this.root.addChildAt(overlay, this.root.getChildIndex(this.front));
  }

  /** The size of the picture, px: what an overlay is laid out in. */
  get frameSize(): { width: number; height: number } {
    return { width: this.renderer.screen.width, height: this.renderer.screen.height };
  }

  /**
   * Forgets the cursor trail and the shakes of shot `shot` (an export's shot that moved to
   * another part of the play), leaving the other shot's.
   */
  resetShot(shot: ShotIndex): void {
    this.shots.reset(shot);
  }

  /** Brings every view up to `frame` without drawing. */
  private prepare(frame: RenderFrame, hud = true): void {
    const time = frame.time;
    // An export passes its video time: the real-time animations are then the same every run.
    const now = frame.wallTime ?? performance.now();

    this.shots.shakes.update(time, frame.notifications);

    this.views.sync(time);
    this.views.update(time, frame.objects, (index) => this.shots.shakes.at(index));
    this.views.syncFollowPoints(time);
    this.flashlight.update(frame.flashlight ?? null);
    if (hud) this.updateHud(frame);
    this.shots.cursor.update(frame.cursor, this.layout, now);
  }

  /**
   * Changes the background dim (0–1) and the cursor size (with the automatic cursor size), as
   * given at creation, at once.
   */
  setLook(look: LookOptions): void {
    if (this.destroyed || this.lost) return;
    this.dimAmount = Math.min(1, Math.max(0, look.backgroundDim));
    this.shots.setCursorSize(this.cursorSize(look));
  }

  /**
   * How the next draws show the play: the cursor's size (with the automatic cursor size) and
   * whether 300s are left out. A play is drawn with its clip's own values, so the compositor sets
   * them before each draw; nothing is loaded or made again.
   */
  setPlayLook(
    look: Pick<LookOptions, 'cursorSize' | 'automaticCursorSize'> & { hideHit300: boolean },
  ): void {
    if (this.destroyed || this.lost) return;
    this.shots.setCursorSize(this.cursorSize(look));
    this.context.hideHit300 = look.hideHit300;
  }

  /** The size the cursor is drawn at, relative to the skin's. */
  private cursorSize(look: Partial<LookOptions>): number {
    return cursorSizeFor(look.cursorSize ?? 1, look.automaticCursorSize ?? false, this.circleSize);
  }

  /**
   * Shows or hides the HUD from the next frame on (the "hide UI" toggle); each element keeps its
   * own setting.
   */
  setHudShown(shown: boolean): void {
    this.hud.setShown(shown);
  }

  /**
   * Forgets everything accumulated from earlier frames: the shakes seen so
   * far and the cursor trail. Call when the play starts over, so that nothing of the previous
   * attempt is replayed.
   */
  reset(): void {
    if (this.destroyed) return;
    this.shots.resetAll();
    this.through.reset();
  }

  /**
   * Releases everything: display objects, slider textures, skin textures and
   * the WebGL context, and removes the canvas. The renderer is unusable afterwards.
   */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);

    this.views.destroy();

    this.flashlight.destroy();
    this.hud.destroy();
    this.shots.destroy();
    this.backdrop?.destroy();
    this.root.destroy({ children: true });
    this.tracks.destroy();
    this.playFade?.destroy();
    this.sliderBodies.destroy();
    this.textures.destroy();
    if (this.backgroundTexture) destroyImageTexture(this.backgroundTexture);
    // Also loses the WebGL context, which frees whatever is left on the GPU. A shared renderer
    // stays: its owner is still drawing with it.
    if (this.ownsRenderer) this.renderer.destroy({ removeView: true });
  }
}
