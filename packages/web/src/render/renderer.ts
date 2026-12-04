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
 *   background image, dim
 *   HUD elements the layout puts behind the playfield (none by default)
 *   playfield (osu! pixels): follow points, judgement sprites, hit objects,
 *     slider balls and follow circles, approach circles
 *   spinners (virtual 640x480 pixels)
 *   the Flashlight mod's darkness (frame pixels)
 *   HUD elements (placed in the output frame by the layout, in its order)
 *   cursor trail, cursor (frame pixels)
 */

import { Container, type RenderTexture, type Texture, WebGLRenderer } from 'pixi.js';
import type { Anchor, HitObject, HitWindows, LayoutRect, SkinIni, StyleWarning } from '@ord/core';
import { BackgroundView } from './background-view.ts';
import { createObjectLayers, createRenderContext } from './context.ts';
import type { RenderContext } from './context.ts';
import { cursorSizeFor } from './cursor.ts';
import { FlashlightOverlay } from './flashlight.ts';
import { PlayLook } from './play-look.ts';
import type { FrameLayout } from './hud/element.ts';
import { ElementLayers } from './hud/element-layers.ts';
import { Hud, defaultVideoLook } from './hud/hud.ts';
import type { DrawnPart } from './hud/hud.ts';
import { OUTPUT_FRAME, computeLayout, fitFrame, playfieldBox } from './layout.ts';
import type { FrameFit, FrameSize, Layout } from './layout.ts';
import { aliveRange, followPointLifetimes, isAlive, objectLifetimes } from './lifetime.ts';
import type { IndexRange, LifetimeWindows } from './lifetime.ts';
import { destroyImageTexture, loadImageTexture, loadSkinTextures } from './skin-textures.ts';
import type { SkinTextures } from './skin-textures.ts';
import { RendererShots } from './shots.ts';
import type { ShotIndex } from './shots.ts';
import { SliderBodyFactory } from './slider-body.ts';
import { useSoftwareTextCanvases } from './text-canvas.ts';
import { createObjectPlayState } from './types.ts';
import type {
  LookOptions,
  ObjectPlayState,
  PlayfieldAt,
  RenderFrame,
  RendererConfig,
  StageLook,
  VideoLook,
} from './types.ts';
import { CircleView } from './views/circle-view.ts';
import { FollowPointsView } from './views/follow-points-view.ts';
import type { ObjectView } from './views/object-view.ts';
import { SliderView } from './views/slider-view.ts';
import { SpinnerView } from './views/spinner-view.ts';

/** Device pixel ratios above this are not worth their fill-rate cost. */
const MAX_RESOLUTION = 2;

const BLANK_STATE: Readonly<ObjectPlayState> = Object.freeze(createObjectPlayState());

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
  private readonly backgroundTexture: Texture | null;
  /** What a style pack that shows the background reads it with. */
  private readonly background = (): Texture | null => this.backgroundTexture;
  private readonly sliderBodies: SliderBodyFactory;
  private readonly context: RenderContext;
  private readonly objects: readonly HitObject[];

  private readonly stage = new Container();
  /**
   * What is drawn: the stage, as a child, so that its own opacity and filters (which the
   * export's failure effect changes) apply; those of the container a render starts from do not.
   */
  private readonly root: Container;
  /** The background under the play; null when the time line draws it (`RendererConfig.drawBackground`). */
  private readonly backgroundView: BackgroundView | null;
  private overlay: Container | null = null;
  private readonly playfield = new Container();
  private readonly spinnerLayer = new Container();
  private readonly flashlight = new FlashlightOverlay();
  /** See {@link GameRenderer.stageLook}. */
  private readonly look: StageLook = {
    stage: this.stage,
    play: new PlayLook(this.stage, () => [
      this.playfield,
      this.spinnerLayer,
      this.flashlight.container,
      this.shots.layer,
    ]),
  };
  private hud: Hud;
  private readonly skinIni: SkinIni;
  private readonly hitWindows: Readonly<HitWindows>;
  /** The cursor and the shakes of each shot (see `drawTo`). */
  private readonly shots: RendererShots;
  private dimAmount: number;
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
  /** Where the time line puts the playfield at a time, and the anchor its box is placed by (see `followPlayfield`). */
  private playfieldAt: PlayfieldAt | null;
  /** How the frame was last fitted in its container (see `resize`). */
  private fit = { resolution: 1, scale: 1 };
  /** How the frame is shown in the container, from the last `resize`. */

  private readonly objectWindows: LifetimeWindows;
  private readonly followWindows: LifetimeWindows;
  private readonly range: IndexRange = { lo: 0, hi: 0 };
  /** View of each hit object, null while it has none. */
  private readonly views: (ObjectView | null)[];
  private readonly activeObjects: number[] = [];
  private readonly circlePool: CircleView[] = [];
  private readonly sliderPool: SliderView[] = [];
  private readonly spinnerPool: SpinnerView[] = [];
  private readonly followViews: (FollowPointsView | null)[];
  private readonly activeFollows: number[] = [];
  private readonly followPool: FollowPointsView[] = [];
  private readonly onContextLost: () => void;
  /**
   * The WebGL context is gone. From then on `render` and `resize` do nothing,
   * for good: once the canvas has fired `webglcontextrestored`, a new
   * renderer is created from the same configuration and this one destroyed.
   */
  private lost = false;
  private destroyed = false;

  /**
   * Creates a renderer and loads everything it needs. When the promise
   * resolves, all textures are decoded and on the GPU: `render` never waits.
   *
   * @throws When WebGL 2 is not available.
   */
  static async create(config: RendererConfig): Promise<GameRenderer> {
    useSoftwareTextCanvases();
    const shared = config.sharedRenderer;
    if (shared !== undefined && config.fixedSize !== true) {
      throw new Error('Only a fixed-size renderer shares another renderer’s WebGL context');
    }
    const renderer = shared ?? new WebGLRenderer();
    // Started first and kept as promises: when something else fails while
    // they are still loading, what they load later is released too.
    const texturesLoading = loadSkinTextures(config.skin);
    const backgroundLoading: Promise<Texture | null> =
      config.backgroundUrl === null
        ? Promise.resolve(null)
        : loadImageTexture(config.backgroundUrl, 1).catch((error: unknown) => {
            // A missing background is not worth failing for.
            console.warn('Background image failed to load', error);
            return null;
          });
    try {
      const fixed = config.fixedSize === true;
      const fit = hostFit(config.container, config.frame ?? OUTPUT_FRAME, fixed);
      const [, loadedTextures, loadedBackground] = await Promise.all([
        // A shared renderer is initialised by its owner.
        shared !== undefined
          ? Promise.resolve()
          : renderer.init({
              width: fit.width,
              height: fit.height,
              resolution: fixed ? 1 : deviceResolution(),
              autoDensity: !fixed,
              antialias: false,
              backgroundColor: 0x000000,
              powerPreference: 'high-performance',
              // The export reads the canvas after drawing (WebCodecs or a read-back), maybe in a
              // later task: what was drawn must still be there.
              preserveDrawingBuffer: fixed,
            }),
        texturesLoading,
        backgroundLoading,
      ]);
      if (renderer.context.webGLVersion !== 2) {
        throw new Error('WebGL 2 is required to draw the gameplay screen');
      }
      return new GameRenderer(config, renderer, loadedTextures, loadedBackground);
    } catch (error) {
      void texturesLoading.then(
        (textures) => textures.destroy(),
        () => {},
      );
      void backgroundLoading.then((texture) => {
        if (texture) destroyImageTexture(texture);
      });
      if (shared === undefined) {
        try {
          renderer.destroy({ removeView: true });
        } catch {
          // The renderer may not have finished initialising; nothing more to release.
        }
      }
      throw error;
    }
  }

  private constructor(
    config: RendererConfig,
    renderer: WebGLRenderer,
    textures: SkinTextures,
    backgroundTexture: Texture | null,
  ) {
    const { beatmap, skin } = config;
    this.root = new Container({ children: [this.stage] });
    this.host = config.container;
    this.renderer = renderer;
    this.ownsRenderer = config.sharedRenderer === undefined;
    this.textures = textures;
    this.skinBytes = textures.bytes;
    this.backgroundTexture = backgroundTexture;
    this.objects = beatmap.hitObjects;
    this.frame = config.frame ?? OUTPUT_FRAME;
    this.fixed = config.fixedSize === true;
    const video: VideoLook = config.video ?? defaultVideoLook();
    this.layout = this.base = this.layoutOf();
    this.playfieldAt = video.playfield ?? null;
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
    this.backgroundView =
      config.drawBackground === false ? null : new BackgroundView(backgroundTexture);
    if (this.backgroundView) this.stage.addChild(this.backgroundView.display);

    const layers = createObjectLayers(this.playfield, this.spinnerLayer);
    this.spinnerLayer.sortableChildren = true;

    this.stage.addChild(this.playfield, this.spinnerLayer);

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

    this.hud = new Hud(textures, skin.ini, config.hitWindows, video, this.background);
    // The parts of tracks under the playfield's are behind it.
    this.stage.addChildAt(this.hud.below, this.stage.getChildIndex(this.playfield));
    this.circleSize = beatmap.difficulty.circleSize;
    this.shots = new RendererShots(
      textures,
      skin.ini,
      this.objects.length,
      this.cursorSize(config.options),
    );
    this.stage.addChild(this.flashlight.container, this.hud.container, this.shots.layer);

    const difficulty = beatmap.difficulty;
    this.objectWindows = objectLifetimes(this.objects, difficulty.preempt, config.hitWindows.hit50);
    this.followWindows = followPointLifetimes(this.objects, difficulty.preempt, difficulty.fadeIn);
    this.views = new Array<ObjectView | null>(this.objects.length).fill(null);
    this.followViews = new Array<FollowPointsView | null>(this.followWindows.starts.length).fill(
      null,
    );

    // A lost context takes every GPU resource with it, and not all of them
    // come back when the browser restores it. This renderer therefore stays
    // dead from then on; the owner replaces it (see `contextLost`).
    this.onContextLost = () => {
      this.lost = true;
    };
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);

    this.resize();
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
    this.playfieldAt = video.playfield ?? null;
    if (!this.hud.retarget(video)) {
      const old = this.hud;
      const hud = new Hud(this.textures, this.skinIni, this.hitWindows, video, this.background);
      hud.setShown(old.container.visible);
      this.stage.addChildAt(hud.below, this.stage.getChildIndex(old.below));
      this.stage.addChildAt(hud.container, this.stage.getChildIndex(old.container));
      old.destroy();
      this.hud = hud;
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
    const resolution = this.fixed ? 1 : deviceResolution();
    const resolutionChanged = resolution !== this.renderer.resolution;
    // The owner of a shared renderer sizes it (a shared one is fixed-size: it is never resized).
    if (this.ownsRenderer) this.renderer.resize(fit.width, fit.height, resolution);
    this.fit = { resolution, scale: fit.scale };
    this.stage.scale.set(fit.scale);
    this.placeLayout(resolution, fit.scale, resolutionChanged);
  }

  /** Draws the beatmap's background (covering the frame, no blur) under the current dimming. */
  private drawBackground(): void {
    this.backgroundView?.update(
      { width: this.layout.width, height: this.layout.height },
      { blur: 0, dim: this.dimAmount },
    );
  }

  /** Puts the contents of the frame where `this.layout` says (the part of `resize` that follows the layout). */
  private placeLayout(resolution: number, fitScale: number, resolutionChanged: boolean): void {
    const layout = this.layout;
    this.drawBackground();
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
      for (const index of this.activeObjects) this.views[index]!.rescale();
    }
  }

  /**
   * Puts the playfield where the time line has it at beatmap time `time` (`VideoLook.playfield`),
   * or back where the layout has it. Only the live renderer does this: an export's composition
   * moves the playfield by the clip's box (`setPlayfield`).
   */
  private followPlayfield(time: number): void {
    if (this.playfieldAt === null) return;
    const rect = this.playfieldAt(time);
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
    this.followPlayfield(frame.time);
    this.prepare(frame);
    this.renderer.render(this.root);
  }

  /**
   * Draws one frame into `target` (a render texture of the frame's size), or onto the canvas
   * when null, for the export's composition. `hud`: `shown` draws the HUD at `hudOpacity`;
   * `hidden` leaves it out and as it was; `apart` brings it up to the frame without drawing it.
   * `shot` picks the cursor trail and shakes. `clear`: whether the target is cleared first (to
   * black); false draws over what is in it, as a renderer without a background does over the
   * background clip. Fixed-size renderers only.
   */
  drawTo(
    frame: RenderFrame,
    target: RenderTexture | null,
    options: {
      hud: 'shown' | 'hidden' | 'apart';
      hudOpacity: number;
      shot: ShotIndex;
      clear: boolean;
    },
  ): void {
    if (this.destroyed || this.lost) return;
    if (!this.fixed) throw new Error('Only a fixed-size renderer draws into textures');
    this.shots.use(options.shot);
    this.prepare(frame, options.hud !== 'hidden');
    const layers = [this.hud.below, this.hud.container];
    const shown = this.hud.container.visible;
    for (const layer of layers) {
      layer.visible = shown && options.hud === 'shown' && options.hudOpacity > 0;
      layer.alpha = options.hudOpacity;
    }
    if (target === null) this.renderer.render({ container: this.root, clear: options.clear });
    else this.renderer.render({ container: this.root, target, clear: options.clear });
    for (const layer of layers) {
      layer.visible = shown;
      layer.alpha = 1;
    }
  }

  /** The HUD's elements drawn in another style than their own, or not drawn (`Hud.warnings`). */
  get styleWarnings(): readonly StyleWarning[] {
    return this.hud.warnings;
  }

  /**
   * Whether the WebGL context was lost: the renderer draws nothing any more (the player makes a
   * new one; an export fails).
   */
  get contextLost(): boolean {
    return this.lost;
  }

  /**
   * Draws the HUD as the last `drawTo` left it (`apart`) over `target`, at `opacity`. Elements
   * behind the playfield are drawn over the picture too: the picture is a blend of several.
   */
  drawHud(target: RenderTexture | null, opacity: number): void {
    if (this.destroyed || this.lost || opacity <= 0 || !this.hud.container.visible) return;
    // The stage with only the HUD showing: its opacity applies to it as a child.
    const layers: readonly Container[] = [this.hud.below, this.hud.container];
    const shown = this.stage.children.map((child) => child.visible);
    for (const child of this.stage.children) child.visible = layers.includes(child);
    for (const layer of layers) layer.alpha = opacity;
    if (target === null) this.renderer.render({ container: this.root, clear: false });
    else this.renderer.render({ container: this.root, target, clear: false });
    for (const layer of layers) layer.alpha = 1;
    this.stage.children.forEach((child, i) => {
      child.visible = shown[i] ?? true;
    });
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
    return this.look;
  }

  /** Draws `overlay` over the picture (the player's failure effect), or nothing over it (null). */
  setOverlay(overlay: Container | null): void {
    if (this.overlay !== null && !this.overlay.destroyed) this.root.removeChild(this.overlay);
    this.overlay = overlay;
    if (overlay !== null) this.root.addChild(overlay);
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

    this.syncViews(time);
    this.updateViews(time, frame.objects);
    this.updateFollowPoints(time);
    this.flashlight.update(frame.flashlight ?? null);
    if (hud) this.hud.update(frame.hud, time);
    this.shots.cursor.update(frame.cursor, this.layout, now);
  }

  /** Gives every object that is on screen at `time` a view, and takes back the others. */
  private syncViews(time: number): void {
    const windows = this.objectWindows;
    const active = this.activeObjects;

    for (let i = active.length - 1; i >= 0; i--) {
      const index = active[i]!;
      if (isAlive(windows, index, time)) continue;
      this.releaseView(index);
      active[i] = active[active.length - 1]!;
      active.pop();
    }

    const range = aliveRange(windows, time, this.range);
    for (let index = range.lo; index < range.hi; index++) {
      if (this.views[index] !== null || !isAlive(windows, index, time)) continue;
      this.views[index] = this.acquireView(this.objects[index]!);
      active.push(index);
    }
  }

  private updateViews(time: number, states: readonly ObjectPlayState[]): void {
    const active = this.activeObjects;
    for (let i = 0; i < active.length; i++) {
      const index = active[i]!;
      this.views[index]!.update(time, states[index] ?? BLANK_STATE, this.shots.shakes.at(index));
    }
  }

  private acquireView(object: HitObject): ObjectView {
    switch (object.kind) {
      case 'circle': {
        const view = this.circlePool.pop() ?? new CircleView(this.context);
        view.attach(object);
        return view;
      }
      case 'slider': {
        const view = this.sliderPool.pop() ?? new SliderView(this.context);
        view.attach(object);
        return view;
      }
      case 'spinner': {
        const view = this.spinnerPool.pop() ?? new SpinnerView(this.context);
        view.attach(object);
        return view;
      }
    }
  }

  private releaseView(index: number): void {
    const view = this.views[index];
    if (!view) return;
    this.views[index] = null;
    view.detach();
    if (view instanceof CircleView) this.circlePool.push(view);
    else if (view instanceof SliderView) this.sliderPool.push(view);
    else if (view instanceof SpinnerView) this.spinnerPool.push(view);
  }

  private updateFollowPoints(time: number): void {
    const windows = this.followWindows;
    const active = this.activeFollows;

    for (let i = active.length - 1; i >= 0; i--) {
      const index = active[i]!;
      if (isAlive(windows, index, time)) continue;
      const view = this.followViews[index]!;
      this.followViews[index] = null;
      view.detach();
      this.followPool.push(view);
      active[i] = active[active.length - 1]!;
      active.pop();
    }

    const range = aliveRange(windows, time, this.range);
    for (let index = range.lo; index < range.hi; index++) {
      if (this.followViews[index] !== null || !isAlive(windows, index, time)) continue;
      const view = this.followPool.pop() ?? new FollowPointsView(this.context);
      view.attach(this.objects[index]!, this.objects[index + 1]!);
      this.followViews[index] = view;
      active.push(index);
    }

    for (let i = 0; i < active.length; i++) this.followViews[active[i]!]!.update(time);
  }

  /**
   * Changes the background dim (0–1) and the cursor size (with the automatic cursor size), as
   * given at creation, at once.
   */
  setLook(look: LookOptions): void {
    if (this.destroyed || this.lost) return;
    this.dimAmount = Math.min(1, Math.max(0, look.backgroundDim));
    this.drawBackground();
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
    this.shots.resetAll();
  }

  /**
   * Releases everything: display objects, slider textures, skin textures and
   * the WebGL context, and removes the canvas. The renderer is unusable afterwards.
   */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);

    for (const index of this.activeObjects) {
      const view = this.views[index]!;
      view.detach();
      view.destroy();
    }
    this.activeObjects.length = 0;
    for (const pool of [this.circlePool, this.sliderPool, this.spinnerPool]) {
      for (const view of pool) view.destroy();
      pool.length = 0;
    }
    for (const index of this.activeFollows) {
      const view = this.followViews[index]!;
      view.detach();
      view.destroy();
    }
    this.activeFollows.length = 0;
    for (const view of this.followPool) view.destroy();
    this.followPool.length = 0;

    this.flashlight.destroy();
    this.hud.destroy();
    this.shots.destroy();
    this.root.destroy({ children: true });
    // The view's display went with the root; what is not a child of it (a blur filter) goes here.
    this.backgroundView?.destroy();
    this.sliderBodies.destroy();
    this.textures.destroy();
    if (this.backgroundTexture) destroyImageTexture(this.backgroundTexture);
    // Also loses the WebGL context, which frees whatever is left on the GPU. A shared renderer
    // stays: its owner is still drawing with it.
    if (this.ownsRenderer) this.renderer.destroy({ removeView: true });
  }
}

/** Whether two layouts put everything in the same place. */
function sameLayout(a: Readonly<Layout>, b: Readonly<Layout>): boolean {
  return (Object.keys(a) as (keyof Layout)[]).every((key) => a[key] === b[key]);
}

function deviceResolution(): number {
  return Math.min(window.devicePixelRatio || 1, MAX_RESOLUTION);
}

/**
 * Where `frame` is shown in `host`: as large as fits, centred by the host's CSS; for a
 * fixed-size renderer, at its own size.
 */
function hostFit(host: HTMLElement, frame: FrameSize, fixed: boolean): FrameFit {
  if (fixed) return { width: frame.width, height: frame.height, scale: 1 };
  return fitFrame(host.clientWidth, host.clientHeight, frame);
}
