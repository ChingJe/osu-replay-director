/**
 * The gameplay renderer: draws a processed beatmap at any time from the play
 * state passed in with each frame (see `types.ts` for the inputs).
 *
 * Usage:
 *
 * ```ts
 * const renderer = await GameRenderer.create({ container, beatmap, skin, comboColours, backgroundUrl, options });
 * const objects = createObjectPlayStates(beatmap);   // mutate in place as the game goes
 * const frame: RenderFrame = { time: 0, cursor: null, hud, showSkip: false, objects };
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
 * container, so the window size never changes the composition.
 *
 * Scene graph, bottom to top (the layer order of osu! stable):
 *
 *   background image, dim
 *   playfield (osu! pixels): follow points, judgement sprites, hit objects,
 *     slider balls and follow circles, approach circles
 *   spinners (virtual 640x480 pixels)
 *   HUD (skin pixels)
 *   cursor trail, cursor (frame pixels)
 */

import { Container, Graphics, Sprite, type Texture, WebGLRenderer } from 'pixi.js';
import type { HitObject } from '@ord/core';
import { createRenderContext } from './context.ts';
import type { RenderContext } from './context.ts';
import { Cursor } from './cursor.ts';
import { Hud } from './hud.ts';
import { OUTPUT_FRAME, computeLayout, coverFit, fitFrame } from './layout.ts';
import type { FrameFit, FrameSize, Layout } from './layout.ts';
import { aliveRange, followPointLifetimes, isAlive, objectLifetimes } from './lifetime.ts';
import type { IndexRange, LifetimeWindows } from './lifetime.ts';
import { destroyImageTexture, loadImageTexture, loadSkinTextures } from './skin-textures.ts';
import type { SkinTextures } from './skin-textures.ts';
import { SliderBodyFactory } from './slider-body.ts';
import { createObjectPlayState } from './types.ts';
import type { HiddenParts, ObjectPlayState, RenderFrame, RendererConfig } from './types.ts';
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
  private readonly textures: SkinTextures;
  private readonly backgroundTexture: Texture | null;
  private readonly sliderBodies: SliderBodyFactory;
  private readonly context: RenderContext;
  private readonly objects: readonly HitObject[];

  private readonly stage = new Container();
  private readonly background: Sprite | null;
  private readonly dim = new Graphics();
  private readonly playfield = new Container();
  private readonly spinnerLayer = new Container();
  private readonly hud: Hud;
  private readonly cursor: Cursor;
  private readonly judgementLayer: Container;
  /** What the "hide UI" toggle hides right now; null for nothing. */
  private hiddenParts: Readonly<HiddenParts> | null = null;
  private readonly dimAmount: number;
  /** Size of the output frame, and the layout of its contents: fixed for the renderer's lifetime. */
  private readonly frame: FrameSize;
  private readonly layout: Layout;
  /** How the frame is shown in the container, from the last `resize`. */
  private fit: FrameFit;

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
  /** When each object was last told to shake. */
  private readonly shakeTimes: Float64Array;
  /** Time of the previous frame, to notice the clock moving backwards. */
  private lastTime = Number.NEGATIVE_INFINITY;
  private readonly onContextLost: () => void;
  /** The WebGL context is gone; see `contextLost`. */
  private lost = false;
  private destroyed = false;

  /**
   * Creates a renderer and loads everything it needs. When the promise
   * resolves, all textures are decoded and on the GPU: `render` never waits.
   *
   * @throws When WebGL 2 is not available.
   */
  static async create(config: RendererConfig): Promise<GameRenderer> {
    const renderer = new WebGLRenderer();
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
      const fit = hostFit(config.container, config.frame ?? OUTPUT_FRAME);
      const [, loadedTextures, loadedBackground] = await Promise.all([
        renderer.init({
          width: fit.width,
          height: fit.height,
          resolution: deviceResolution(),
          autoDensity: true,
          antialias: false,
          backgroundColor: 0x000000,
          powerPreference: 'high-performance',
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
      try {
        renderer.destroy({ removeView: true });
      } catch {
        // The renderer may not have finished initialising; nothing more to release.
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
    this.host = config.container;
    this.renderer = renderer;
    this.textures = textures;
    this.backgroundTexture = backgroundTexture;
    this.objects = beatmap.hitObjects;
    this.frame = config.frame ?? OUTPUT_FRAME;
    this.layout = computeLayout(this.frame.width, this.frame.height);
    this.fit = fitFrame(1, 1, this.frame);
    this.dimAmount = Math.min(1, Math.max(0, config.options.backgroundDim));

    this.canvas = renderer.canvas as HTMLCanvasElement;
    this.canvas.classList.add('game-canvas');
    this.host.appendChild(this.canvas);

    // Upload every texture now so that the first use during play costs nothing.
    for (const source of textures.sources) renderer.texture.initSource(source);
    if (backgroundTexture) renderer.texture.initSource(backgroundTexture.source);

    // Scene.
    this.background = backgroundTexture ? new Sprite(backgroundTexture) : null;
    if (this.background) this.stage.addChild(this.background);
    this.stage.addChild(this.dim);

    const followPoints = new Container();
    const objectLayer = new Container();
    objectLayer.sortableChildren = true;
    const judgements = new Container();
    const sliderBalls = new Container();
    sliderBalls.sortableChildren = true;
    const approachCircles = new Container();
    approachCircles.sortableChildren = true;
    this.playfield.addChild(followPoints, judgements, objectLayer, sliderBalls, approachCircles);
    this.spinnerLayer.sortableChildren = true;

    this.stage.addChild(this.playfield, this.spinnerLayer);

    this.sliderBodies = new SliderBodyFactory(renderer);
    this.context = createRenderContext({
      beatmap,
      skin,
      textures,
      layers: {
        followPoints,
        objects: objectLayer,
        sliderBalls,
        approachCircles,
        spinners: this.spinnerLayer,
        judgements,
      },
      sliderBodies: this.sliderBodies,
      comboColours: config.comboColours,
      sliderBorder: config.sliderBorder ?? null,
      sliderTrackOverride: config.sliderTrackOverride ?? null,
      hidden: config.options.hidden,
      hideHit300: config.options.hideHit300 ?? false,
      pixelsPerUnit: 1,
    });

    this.hud = new Hud(textures, skin.ini);
    this.cursor = new Cursor(textures, skin.ini, config.options.cursorSize ?? 1);
    this.judgementLayer = judgements;
    this.stage.addChild(this.hud.container, this.cursor.container);

    const difficulty = beatmap.difficulty;
    this.objectWindows = objectLifetimes(
      this.objects,
      difficulty.preempt,
      difficulty.hitWindows.hit50,
    );
    this.followWindows = followPointLifetimes(this.objects, difficulty.preempt, difficulty.fadeIn);
    this.views = new Array<ObjectView | null>(this.objects.length).fill(null);
    this.followViews = new Array<FollowPointsView | null>(this.followWindows.starts.length).fill(
      null,
    );
    this.shakeTimes = new Float64Array(this.objects.length).fill(Number.NEGATIVE_INFINITY);

    // A lost context takes every GPU resource with it, and not all of them
    // come back when the browser restores it. This renderer therefore stays
    // dead from then on; the owner replaces it (see `contextLost`).
    this.onContextLost = () => {
      this.lost = true;
    };
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);

    this.resize();
  }

  /**
   * Whether the WebGL context was lost. From then on `render` and `resize` do
   * nothing, for good: once the canvas has fired `webglcontextrestored`,
   * create a new renderer from the same configuration and destroy this one.
   */
  get contextLost(): boolean {
    return this.lost;
  }

  /** Call after the container element changed size. */
  resize(): void {
    if (this.destroyed || this.lost) return;
    const layout = this.layout;
    const fit = hostFit(this.host, this.frame);
    this.fit = fit;
    // The device pixel ratio changes with browser zoom and between monitors.
    const resolution = deviceResolution();
    const resolutionChanged = resolution !== this.renderer.resolution;
    this.renderer.resize(fit.width, fit.height, resolution);
    this.stage.scale.set(fit.scale);

    if (this.background && this.backgroundTexture) {
      const cover = coverFit(layout, this.backgroundTexture.width, this.backgroundTexture.height);
      this.background.scale.set(cover.scale);
      this.background.position.set(cover.x, cover.y);
    }
    this.dim.clear().rect(0, 0, layout.width, layout.height).fill(0x000000);
    this.dim.alpha = this.dimAmount;
    this.dim.visible = this.dimAmount > 0;

    this.playfield.position.set(layout.playfieldX, layout.playfieldY);
    this.playfield.scale.set(layout.scale);
    this.spinnerLayer.position.set(layout.virtualX, layout.virtualY);
    this.spinnerLayer.scale.set(layout.scale);
    // Rasterised parts are made for the size the frame is actually shown at.
    this.hud.layout(layout, resolution * fit.scale);

    const pixelsPerUnit = layout.scale * fit.scale;
    if (this.context.pixelsPerUnit !== pixelsPerUnit || resolutionChanged) {
      this.context.pixelsPerUnit = pixelsPerUnit;
      for (const index of this.activeObjects) this.views[index]!.rescale();
    }
  }

  /**
   * Draws one frame. Cheap to call with any time: nothing that depends on
   * the beatmap time is carried over between frames. (A few short fades and
   * flashes run in real time; see `reset`.)
   */
  render(frame: RenderFrame): void {
    if (this.destroyed || this.lost) return;
    const time = frame.time;
    const now = performance.now();

    // Going back in time: shakes that have not happened yet must not replay.
    if (time < this.lastTime) {
      const shakes = this.shakeTimes;
      for (let i = 0; i < shakes.length; i++) {
        if (shakes[i]! > time) shakes[i] = Number.NEGATIVE_INFINITY;
      }
    }
    this.lastTime = time;

    if (frame.notifications) {
      for (const notification of frame.notifications) {
        if (notification.objectIndex >= 0 && notification.objectIndex < this.shakeTimes.length) {
          this.shakeTimes[notification.objectIndex] = notification.time;
        }
      }
    }

    this.syncViews(time);
    const hidden = this.hiddenParts;
    const countdown = hidden?.countdown ? null : (frame.countdown ?? null);
    this.updateViews(time, frame.objects);
    this.updateFollowPoints(time);
    this.hud.update(time, frame.hud, frame.showSkip, countdown, frame.songProgress ?? null);
    this.cursor.update(hidden?.cursor ? null : frame.cursor, this.layout, now);
    this.renderer.render(this.stage);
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
      this.views[index]!.update(time, states[index] ?? BLANK_STATE, this.shakeTimes[index]!);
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

  /** The output frame's layout: maps between frame pixels and osu! pixels. */
  get currentLayout(): Layout {
    return this.layout;
  }

  /** How the output frame is shown in the container, as of the last `resize`. */
  get frameFit(): FrameFit {
    return this.fit;
  }

  /**
   * Whether a point in canvas CSS pixels lies on the skip button as drawn in
   * the last frame. False while the button is not shown.
   */
  isOverSkipButton(x: number, y: number): boolean {
    return this.hud.isOverSkip(x / this.fit.scale, y / this.fit.scale);
  }

  /** Hides parts of the picture from the next frame on; null shows everything. */
  setHiddenParts(parts: Readonly<HiddenParts> | null): void {
    this.hiddenParts = parts;
    this.hud.setHidden(parts);
    this.judgementLayer.visible = parts?.judgements !== true;
  }

  /**
   * Forgets everything accumulated from earlier frames: the shakes seen so
   * far and the HUD's combo animation. Call when the play starts over, so that nothing of the
   * previous attempt is replayed.
   */
  reset(): void {
    this.shakeTimes.fill(Number.NEGATIVE_INFINITY);
    this.lastTime = Number.NEGATIVE_INFINITY;
    this.hud.reset();
  }

  /** Number of hit objects that currently have display objects (for diagnostics and tests). */
  get activeObjectCount(): number {
    return this.activeObjects.length;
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

    this.hud.destroy();
    this.cursor.destroy();
    this.stage.destroy({ children: true });
    this.sliderBodies.destroy();
    this.textures.destroy();
    if (this.backgroundTexture) destroyImageTexture(this.backgroundTexture);
    // Also loses the WebGL context, which frees whatever is left on the GPU.
    this.renderer.destroy({ removeView: true });
  }
}

function deviceResolution(): number {
  return Math.min(window.devicePixelRatio || 1, MAX_RESOLUTION);
}

/** Where `frame` is shown in `host`: as large as fits, centred by the host's CSS. */
function hostFit(host: HTMLElement, frame: FrameSize): FrameFit {
  return fitFrame(host.clientWidth, host.clientHeight, frame);
}
