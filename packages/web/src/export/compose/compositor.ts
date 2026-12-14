/**
 * Draws a frame's plan (`FramePlan`) with the same renderer, widgets and scenes as the player:
 * the layers back to front, each where and how its placement says. The plan decides what shows;
 * this only draws it.
 *
 * - **The background** is the beatmap's picture (`BackgroundView`, from the renderer's texture)
 *   under a clip's blur and dimming; the plays and the cards draw none of their own.
 * - **A play** is a session's picture (`Shot`, one per session key) without a background. A play
 *   with no transform is drawn straight onto what is there; any other (a picture in
 *   picture) is drawn into a transparent texture of its own and laid on the target after its map,
 *   crop and opacity.
 * - **Failure effects** are drawn like the play; the one that takes the colour out (freeze) takes
 *   it from everything drawn so far (`DrawKit.filterBelow`). **Cards** are transparent.
 * - **A clip's own fade** is in its placement's opacity; a dip to black is a `cover` layer.
 * - **An element** is a part of the layout (`ElementLayers`) brought to the state of the play it
 *   reads or of the play's result, and drawn under its clip's transform. An element whose file is missing is
 *   replaced by the "Media offline" card.
 * - **Going on and starting over**: a session that was in the previous frame goes on; any other
 *   starts fresh (see `ShotPool`). `advanceFrame` goes through a frame doing only
 *   what later frames depend on (the sessions, the cursor trails and shakes; the elements show
 *   a function of those and the time, so they are left alone), which is how an export that
 *   starts in the middle of a video comes to draw the same frames.
 */

import { drawnPlayfieldLook, playEnd, primaryPlayfieldLook } from '@ord/core/edit';
import { TriggerSchedule, passingAt, referenceScale, sameData } from '@ord/core';
import type { ComponentTheme, LayoutRect, SceneData, StoryboardPart } from '@ord/core';
import { clipLayers } from '@ord/core/edit';
import type {
  ClipLayer,
  EditTimeline,
  FailClip,
  FrameAdvance,
  FramePlan,
  Layer,
  PlayFacts,
  PlayfieldLook,
} from '@ord/core/edit';
import { Graphics } from 'pixi.js';
import type { Container, RenderTexture } from 'pixi.js';
import { StoryboardView } from '../../render/storyboard/storyboard-view.ts';
import type {
  StoryboardPictures,
  StoryboardSkin,
  StoryboardSource,
} from '../../render/storyboard/storyboard-source.ts';
import { BackgroundView } from '../../render/background-view.ts';
import { createFailureEffect } from '../../scenes/failure-effect.ts';
import type { FailureEffect } from '../../scenes/failure-effect.ts';
import type { SceneView } from '../../scenes/scene-view.ts';
import { SKIN_HEALTH_STYLE } from '../../render/hud/element-layers.ts';
import type { ElementLayers, ShownElement } from '../../render/hud/element-layers.ts';
import type { PlayGames } from '../play-games.ts';
import type { HudState } from '../../render/types.ts';
import { capturedFrame } from '../shot-capture.ts';
import { IDENTITY, croppedBox, isRest, placementMap } from '../../geometry/affine.ts';
import { REFERENCE_FRAME, boxOfPlay, centreOf } from '../../geometry/layer-place.ts';
import { DrawKit } from './draw-kit.ts';
import { OfflineCard } from './offline-card.ts';
import { ShotPool } from './shot-pool.ts';
import type { Shot } from './shot-pool.ts';

type BackgroundLayer = Extract<ClipLayer, { kind: 'background' }>;
type PlayLayer = Extract<ClipLayer, { kind: 'play' }>;
type FailLayer = Extract<ClipLayer, { kind: 'fail' }>;
type StoryboardLayer = Extract<ClipLayer, { kind: 'storyboard' }>;
type SceneLayer = Extract<ClipLayer, { kind: 'scene' }>;
type ElementLayer = Extract<ClipLayer, { kind: 'element' }>;

/** What the compositor draws from (all made once for an export, then kept). */
export interface CompositorInput {
  /**
   * The renderers that draw the plays, one for each skin environment; the host's one draws what
   * belongs to no playfield (the failure effect) and owns the WebGL context everything is drawn
   * with.
   */
  readonly games: PlayGames;
  readonly timeline: EditTimeline;
  readonly facts: PlayFacts;
  readonly size: { readonly width: number; readonly height: number };
  /** Makes the shot `index` of the renderer: a playback of the play on its own clock. */
  readonly makeShot: (index: number) => Shot;
  /** The cards' views by look (`lookKey`; none without scene data). */
  readonly scenes: ReadonlyMap<string, SceneView>;
  /** What the failure effect reads; null without it (a failure shows the play only). */
  readonly sceneData: SceneData | null;
  /** The beatmap's storyboard; null when it has none. */
  readonly storyboard: StoryboardSource | null;
  readonly elements: ElementLayers;
  /** What elements show where the play's result is (cards, or no play). */
  readonly result: Readonly<HudState>;
  /** Boxes of the clips whose `rect` is null (`PlanInput.resolvedRects`). */
  readonly resolvedRects: ReadonlyMap<string, LayoutRect>;
}

/** Whether anything has been drawn onto the target of the plan being composed. */
interface Canvas {
  cleared: boolean;
}

export class Compositor {
  private input: CompositorInput;
  private readonly kit: DrawKit;
  private readonly pool: ShotPool;
  private readonly perReference: number;
  private readonly offline = new OfflineCard();
  private readonly black = new Graphics();
  /** The black a storyboard that replaces the background stands on. */
  private readonly storyboardBase = new Graphics({ label: 'storyboard base' });
  /** The beatmap's picture as the background clips draw it; made on the first one. */
  private background: BackgroundView | null = null;
  /**
   * The view of each part of the storyboard, for each skin its pictures are looked up in, and the
   * pictures it draws; made on the first clip of that part and skin.
   */
  private readonly storyboardViews = new Map<
    string,
    { readonly view: StoryboardView; readonly pictures: StoryboardPictures }
  >();
  /** When the trigger groups of the storyboard fire in the play; made on the first frame that asks. */
  private triggers: {
    readonly of: object | undefined;
    readonly schedule: TriggerSchedule | null;
  } | null = null;
  /** The colour a background clip fills the frame with when the beatmap has no picture. */
  private readonly solid = new Graphics();
  private solidColour: string | null = null;
  /** The failure effects, by the id of their clip. */
  private readonly effects = new Map<string, { effect: FailureEffect; theme: ComponentTheme }>();
  private readonly failClips = new Map<string, FailClip>();
  /** The playbacks the plan being composed reads, by session. */
  private shotsOfSession = new Map<string, Shot>();
  /** The look a failure effect that stores none draws its play with (an earlier version's): the video's first playfield's. */
  private fallbackLook: Readonly<PlayfieldLook>;
  /** The plan being composed. */
  private plan: Readonly<FramePlan> | null = null;
  private disposed = false;

  constructor(input: CompositorInput) {
    this.input = input;
    const { size } = input;
    this.kit = new DrawKit(input.games.host.pixiRenderer, size);
    this.pool = new ShotPool(input.makeShot);
    this.perReference = referenceScale(size.height);
    this.black.rect(0, 0, size.width, size.height).fill(0x000000);
    this.storyboardBase.rect(0, 0, size.width, size.height).fill(0x000000);
    this.fallbackLook = primaryPlayfieldLook(input.timeline);
    this.readFailures(input.timeline);
  }

  /** The look the play of the failure effect of clip `clipId` is drawn with: the clip's own. */
  private failLookOf(clipId: string): Readonly<PlayfieldLook> {
    return this.failClips.get(clipId)?.look ?? this.fallbackLook;
  }

  /** Takes the failure effects of `timeline`. */
  private readFailures(timeline: EditTimeline): void {
    this.failClips.clear();
    for (const track of timeline.video) {
      for (const clip of track.clips) if (clip.kind === 'fail') this.failClips.set(clip.id, clip);
    }
    // The effect of a clip that is gone goes with it.
    for (const [id, made] of this.effects) {
      if (this.failClips.has(id)) continue;
      made.effect.destroy();
      this.effects.delete(id);
    }
  }

  /** The time line changed without changing the parts the compositor draws (see `PlanRenderer.setTimeline`). */
  setTimeline(timeline: EditTimeline): void {
    this.fallbackLook = primaryPlayfieldLook(timeline);
    this.readFailures(timeline);
  }

  /**
   * The scenes' views and data changed (they were made after the compositor): cards and the
   * failure effect are drawn from them from now on. Nothing the playbacks go on from changes.
   */
  setScenes(scenes: ReadonlyMap<string, SceneView>, sceneData: SceneData | null): void {
    this.input = { ...this.input, scenes, sceneData };
  }

  /** How many playbacks the compositor made so far (see `ShotPool.size`). */
  get sessions(): number {
    return this.pool.size;
  }

  /** The textures and drawing helpers, for the frame renderer's own steps (the motion blur). */
  get drawing(): DrawKit {
    return this.kit;
  }

  /** Starts a frame (all its subframes). */
  beginFrame(): void {
    this.pool.beginFrame();
  }

  /** Ends the frame: what it did not use starts fresh next time. */
  endFrame(): void {
    this.pool.endFrame();
  }

  /** The lines of the text each clip drew last, in its own coordinates (see `textLinesOf`). */
  private readonly textBoxes = new Map<string, LayoutRect[] | null>();

  /** The lines of the text clip `clipId` as the last frame drew it, in its box's own coordinates; null for none. */
  textLinesOf(clipId: string): LayoutRect[] | null {
    return this.textBoxes.get(clipId) ?? null;
  }

  /** Forgets that any frame was drawn: everything starts fresh. */
  restart(): void {
    this.textBoxes.clear();
    this.pool.restart();
  }

  /**
   * Draws `plan` for the instant `time` (video ms: the real-time animations' clock) onto
   * `target`.
   */
  compose(plan: Readonly<FramePlan>, time: number, output: RenderTexture | null): void {
    if (this.disposed) throw new Error('The compositor was disposed.');
    this.plan = plan;
    const { layers } = plan;
    const clips = clipLayers(layers);
    // A failure effect that takes the colour out of everything below it needs a texture to read
    // the picture from, which the canvas is not: the frame is composed in one and copied over.
    const frozen = clips.some((layer) => layer.kind === 'fail' && layer.style === 'freeze');
    const target = output === null && frozen ? this.kit.texture('canvas') : output;
    // Every session the plan reads goes to its time once, whether a playfield or only a HUD
    // reads it (the layers of one session show the same time).
    this.shotsOfSession = new Map();
    for (const [session, at] of this.sessionReads(clips)) {
      const shot = this.bring(this.pool.use(session), at);
      shot.session.update();
      this.shotsOfSession.set(session, shot);
    }
    const canvas: Canvas = { cleared: false };
    // The last element of the skin's health bar: an underlaid element's front waits for it.
    let healthAt = -1;
    layers.forEach((layer, index) => {
      if (
        layer.kind === 'element' &&
        this.input.elements.styleOf(layer.look) === SKIN_HEALTH_STYLE
      ) {
        healthAt = index;
      }
    });
    const waiting: (() => void)[] = [];
    layers.forEach((layer, index) => {
      if (layer.kind === 'cover') {
        // A dip to black: the whole frame so far goes towards black.
        this.ensureBase(target, canvas);
        this.drawBlack(layer.black, target);
      } else if (layer.kind === 'dissolve') {
        this.drawDissolve(layer, time, target, canvas);
      } else {
        this.drawClip(layer, time, target, canvas, waiting, index < healthAt);
      }
    });
    for (const draw of waiting.splice(0)) draw();
    this.ensureBase(target, canvas);
    if (target !== output && target !== null) this.kit.present(target);
  }

  /**
   * Goes through a frame at the instant `time` without drawing it (`step`: what its plan reads of
   * the replay): only what later frames depend on moves on. That is each playback the plan reads (its engine and the notifications
   * the shakes take), and for a play or a failure effect the cursor's trail and the shakes. The
   * elements, the background, the scenes and everything else that shows are a function of that
   * state and the time alone, so they are not brought along: the first frame drawn after this
   * shows them as they would be had every frame before it been drawn.
   */
  advanceFrame(step: Readonly<FrameAdvance>, time: number): void {
    if (this.disposed) throw new Error('The compositor was disposed.');
    this.shotsOfSession = new Map();
    for (const { session, time: at } of step.reads) {
      const shot = this.bring(this.pool.use(session), at);
      shot.session.advance();
      this.shotsOfSession.set(session, shot);
    }
    for (const stage of step.stages) {
      if (stage.kind === 'play') {
        this.trackStage(this.shotsOfSession.get(stage.session)!, stage.look, stage.rect, time);
      } else {
        const shot = this.bring(this.pool.use(`fail:${stage.clipId}`), this.failTimeOf(stage));
        shot.session.advance();
        this.trackStage(shot, this.failLookOf(stage.clipId), stage.rect, time);
      }
    }
  }

  /** The playbacks `clips` read, by session, with the beatmap time each is read at (the first layer's). */
  private sessionReads(clips: readonly ClipLayer[]): Map<string, number> {
    const reads = new Map<string, number>();
    for (const layer of clips) {
      const read =
        layer.kind === 'play'
          ? { session: layer.session, time: layer.time }
          : layer.kind === 'element' && layer.data.kind === 'replay'
            ? layer.data
            : null;
      if (read !== null && !reads.has(read.session)) reads.set(read.session, read.time);
    }
    return reads;
  }

  /** Draws a clip's layer (the layer's own kind). */
  private drawClip(
    layer: ClipLayer,
    time: number,
    target: RenderTexture | null,
    canvas: Canvas,
    waiting: (() => void)[],
    frontWaits: boolean,
  ): void {
    switch (layer.kind) {
      case 'background':
        this.drawBackground(layer, target, canvas);
        break;
      case 'storyboard':
        this.drawStoryboard(layer, target, canvas);
        break;
      case 'play':
        this.drawPlay(layer, this.shotsOfSession.get(layer.session)!, time, target, canvas);
        break;
      case 'fail':
        this.drawFail(layer, time, target, canvas);
        break;
      case 'scene':
        this.drawScene(layer, target, canvas);
        break;
      case 'element':
        this.drawElement(layer, time, target, canvas, waiting, frontWaits);
        break;
    }
  }

  /**
   * A cross dissolve on a join: both clips are drawn on a transparent picture of their own, the
   * two mixed, and the result laid over what is under the track.
   *
   * Limit: a clip that reads what is below it (a freeze failure effect, which takes the colour out
   * of the frame so far) sees only its own transparent picture here, so a dissolve between such a
   * clip and another loses that effect on what lies under the track.
   */
  private drawDissolve(
    layer: Extract<Layer, { kind: 'dissolve' }>,
    time: number,
    target: RenderTexture | null,
    canvas: Canvas,
  ): void {
    this.ensureBase(target, canvas);
    const sides = [layer.from, layer.to].map((side, index) => {
      const picture = this.kit.texture(`dissolve:${index}`);
      this.kit.clearTransparent(picture);
      this.drawClip(side, time, picture, { cleared: true }, [], false);
      return picture;
    });
    const mixed = this.kit.texture('dissolve:mix');
    this.kit.mix(sides[0]!, sides[1]!, layer.amount, mixed);
    this.kit.drawTexture(mixed, IDENTITY, 1, null, target);
  }

  /** Lays black over the whole of `target` so far, `amount` (0 to 1) of the way to all black. */
  private drawBlack(amount: number, target: RenderTexture | null): void {
    this.black.alpha = Math.min(1, amount);
    this.kit.drawMapped([this.black], IDENTITY, 1, null, target);
  }

  // ---- sessions ------------------------------------------------------------------------------

  /**
   * Sets `used`'s shot to beatmap time `time`: forward from where it is, else over from the start.
   * The caller then steps the session (`update` to draw, `advance` to go through).
   */
  private bring(used: { shot: Shot }, time: number): Shot {
    const { shot } = used;
    if (Number.isNaN(shot.time) || time < shot.time) {
      shot.session.prepare(time);
      shot.session.begin();
    }
    shot.music.set(time);
    shot.time = time;
    return shot;
  }

  // ---- the target ----------------------------------------------------------------------------

  /** Black under the first thing drawn that does not clear the target itself. */
  private ensureBase(target: RenderTexture | null, canvas: Canvas): void {
    if (canvas.cleared) return;
    this.kit.clearBlack(target);
    canvas.cleared = true;
  }

  // ---- plays ---------------------------------------------------------------------------------

  /** The box of what a play-like layer is: its clip's rectangle, else the playfield's. */
  private boxOfPlay(rect: LayoutRect | null): Readonly<LayoutRect> {
    return boxOfPlay(rect, this.input.resolvedRects);
  }

  /**
   * Draws `shot`'s play at its time over what is in `target` with the playfield in `rect`: the
   * background is a clip of its own, so the play is drawn without one and clears nothing.
   */
  private drawStage(
    shot: Shot,
    look: Readonly<PlayfieldLook>,
    rect: LayoutRect | null,
    time: number,
    target: RenderTexture | null,
  ): void {
    const game = this.input.games.of(look);
    game.setPlayfield(rect, 'auto');
    game.setPlayLook(look);
    game.drawTo(capturedFrame(shot.captured, time), target, {
      hud: 'hidden',
      hudOpacity: 0,
      shot: shot.index,
      clear: false,
    });
    if (game.contextLost) {
      throw new Error(
        'The graphics driver stopped drawing (its WebGL context was lost); the video was not finished.',
      );
    }
  }

  /** What a frame that is gone through does of drawing a play: the cursor's trail and the shakes. */
  private trackStage(
    shot: Shot,
    look: Readonly<PlayfieldLook>,
    rect: LayoutRect | null,
    time: number,
  ): void {
    const game = this.input.games.of(look);
    game.setPlayfield(rect, 'auto');
    game.setPlayLook(look);
    game.trackShot(capturedFrame(shot.captured, time), shot.index);
  }

  private drawPlay(
    layer: PlayLayer,
    shot: Shot,
    time: number,
    target: RenderTexture | null,
    canvas: Canvas,
  ): void {
    const { placement } = layer;
    this.ensureBase(target, canvas);
    // A play at rest goes straight onto what is drawn; any other is drawn apart and laid on it.
    if (placement.opacity === 1 && isRest(placement)) {
      this.drawStage(shot, layer.look, placement.rect, time, target);
      return;
    }
    const picture = this.kit.texture(`play:${shot.index}`);
    this.kit.clearTransparent(picture);
    this.drawStage(shot, layer.look, placement.rect, time, picture);
    const map = placementMap(
      placement,
      centreOf(this.boxOfPlay(placement.rect)),
      this.perReference,
    );
    // A play's picture is the whole rendered frame: `rect` only places the playfield inside it.
    // So the crop is of the whole frame, not of the rectangle (cropping by the rectangle would
    // hide the rest of the frame as soon as anything is cropped).
    const crop = croppedBox(REFERENCE_FRAME, placement.crop, this.perReference);
    this.kit.drawTexture(picture, map, placement.opacity, crop, target);
  }

  // ---- background, cards ------------------------------------------------------------------------

  /**
   * The beatmap's picture over the whole frame, as the background clip says; without a picture,
   * the clip's colour (nothing when it has none).
   */
  private drawBackground(
    layer: BackgroundLayer,
    target: RenderTexture | null,
    canvas: Canvas,
  ): void {
    this.ensureBase(target, canvas);
    const picture = this.input.games.host.backgroundPicture;
    let shown: Container;
    if (picture !== null) {
      this.background ??= new BackgroundView(picture);
      this.background.update(this.input.size, {
        blur: layer.blur * this.perReference,
        dim: layer.dim,
      });
      shown = this.background.display;
    } else if (layer.colour !== null) {
      if (this.solidColour !== layer.colour) {
        const { width, height } = this.input.size;
        this.solid.clear().rect(0, 0, width, height).fill(parseColour(layer.colour, 0x000000));
        this.solidColour = layer.colour;
      }
      shown = this.solid;
    } else {
      return;
    }
    const { placement } = layer;
    const map = placementMap(placement, centreOf(REFERENCE_FRAME), this.perReference);
    const crop = croppedBox(REFERENCE_FRAME, placement.crop, this.perReference);
    this.kit.drawMapped([shown], map, placement.opacity, crop, target);
  }

  /**
   * The skin a storyboard layer looks its pictures up in first: its clip's when the storyboard asks
   * for the skin's pictures (`UseSkinSprites`); none otherwise, or for a clip without one (the
   * beatmap's own files alone).
   */
  private storyboardSkinOf(layer: StoryboardLayer): StoryboardSkin | null {
    if (this.input.storyboard?.contents.skinSprites !== true) return null;
    return layer.skin ?? null;
  }

  /** The view of the part of the storyboard a layer draws, made when first asked for; null without a storyboard. */
  private viewOfStoryboard(
    layer: StoryboardLayer,
  ): { readonly view: StoryboardView; readonly pictures: StoryboardPictures } | null {
    const source = this.input.storyboard;
    if (source === null) return null;
    const part: StoryboardPart = layer.part ?? 'back';
    const skin = this.storyboardSkinOf(layer);
    const key = JSON.stringify([part, skin?.skinId ?? null, skin?.ignoreBeatmapSkin ?? null]);
    let found = this.storyboardViews.get(key);
    if (found === undefined) {
      const pictures = source.pictures(skin);
      found = { view: new StoryboardView(source.storyboard, pictures, part), pictures };
      this.storyboardViews.set(key, found);
    }
    return found;
  }

  /** When the trigger groups fire in the play; undefined when the storyboard has none that can. */
  private triggerSchedule(): TriggerSchedule | undefined {
    const { facts } = this.input;
    if (this.triggers === null || this.triggers.of !== facts.storyboardTriggers) {
      const events = facts.storyboardTriggers;
      this.triggers = {
        of: events,
        schedule:
          events === undefined ? null : new TriggerSchedule(events, facts.storyboardFailing),
      };
    }
    return this.triggers.schedule ?? undefined;
  }

  /** Adds to `into` the pictures the storyboard layers of `layers` show, by the names the storyboard's textures hold them by. */
  storyboardPictures(layers: readonly ClipLayer[], into: Set<string>): void {
    for (const layer of layers) {
      if (layer.kind !== 'storyboard') continue;
      const found = this.viewOfStoryboard(layer);
      if (found === null) continue;
      const paths = new Set<string>();
      found.view.picturesAt(
        layer.time,
        paths,
        passingAt(this.input.facts.storyboardFailing, layer.time),
        this.triggerSchedule(),
      );
      for (const path of paths) into.add(found.pictures.name(path));
    }
  }

  /** The beatmap's storyboard at the layer's time, over the whole frame, dimmed and framed as its clip says. */
  private drawStoryboard(
    layer: StoryboardLayer,
    target: RenderTexture | null,
    canvas: Canvas,
  ): void {
    this.ensureBase(target, canvas);
    const view = this.viewOfStoryboard(layer)?.view;
    if (view === undefined) return;
    const wide =
      layer.frame === '16:9' ||
      (layer.frame === 'beatmap' && this.input.storyboard?.storyboard.widescreen === true);
    const passing = passingAt(this.input.facts.storyboardFailing, layer.time);
    view.update(
      layer.time,
      this.input.size,
      wide ? 'wide' : 'narrow',
      layer.dim,
      passing,
      this.triggerSchedule(),
    );
    const { placement } = layer;
    const map = placementMap(placement, centreOf(REFERENCE_FRAME), this.perReference);
    const crop = croppedBox(REFERENCE_FRAME, placement.crop, this.perReference);
    // The part in front of the objects never stands on black: it is drawn over the play.
    if (layer.part === 'front' || this.input.storyboard?.replacesBackground !== true) {
      this.kit.drawMapped([view.display], map, placement.opacity, crop, target);
      return;
    }
    // A storyboard that draws the background picture itself stands on black over the whole
    // frame, as in the game. The black and the sprites make one picture first, so the clip's
    // opacity and transform apply to them together: a half faded clip shows what is under it at
    // half, not through the gaps between the sprites.
    const picture = this.kit.texture('storyboard');
    this.kit.clearTransparent(picture);
    this.kit.draw(this.storyboardBase, picture);
    this.kit.draw(view.display, picture);
    this.kit.drawTexture(picture, map, placement.opacity, crop, target);
  }

  private drawScene(layer: SceneLayer, target: RenderTexture | null, canvas: Canvas): void {
    this.ensureBase(target, canvas);
    const view = this.input.scenes.get(layer.look);
    if (view === undefined) return;
    view.update(layer.sceneTime, layer.sceneDuration);
    const { placement } = layer;
    const map = placementMap(placement, centreOf(REFERENCE_FRAME), this.perReference);
    const crop = croppedBox(REFERENCE_FRAME, placement.crop, this.perReference);
    this.kit.drawMapped([view.display], map, placement.opacity, crop, target);
  }

  // ---- the failure effect ------------------------------------------------------------------------

  /** The failure effect of the clip of `layer`, made in the clip's own theme; null without scene data (or the clip). */
  private effectFor(layer: Pick<FailLayer, 'style' | 'clipId'>): FailureEffect | null {
    const { sceneData } = this.input;
    const clip = this.failClips.get(layer.clipId);
    if (sceneData === null || clip === undefined) return null;
    const made = this.effects.get(clip.id);
    // An effect is drawn in its clip's theme: a clip given another theme gets another effect.
    if (made !== undefined && (made.theme === clip.theme || sameData(made.theme, clip.theme))) {
      return made.effect;
    }
    made?.effect.destroy();
    const effect = createFailureEffect(layer.style, {
      data: sceneData,
      theme: clip.theme,
      colour: 'below',
    });
    this.effects.set(clip.id, { effect, theme: clip.theme });
    return effect;
  }

  /** The beatmap time the playback of a failure effect's clip shows at the layer's progress. */
  private failTimeOf(layer: Pick<FailLayer, 'style' | 'clipId' | 'progress'>): number {
    const { facts } = this.input;
    const effect = this.effectFor(layer);
    const failAt = facts.play.failTime ?? playEnd(facts.play);
    if (effect === null) return failAt;
    const effectMs = this.failClips.get(layer.clipId)?.duration ?? 1;
    return effect.gameplayTime(failAt, layer.progress, effectMs, facts.play.clockRate);
  }

  private drawFail(
    layer: FailLayer,
    time: number,
    target: RenderTexture | null,
    canvas: Canvas,
  ): void {
    const { games, size } = this.input;
    // The failure effect changes the picture of the renderer that draws the failure's play, in
    // the skin of the failure clip's own look.
    const failLook = this.failLookOf(layer.clipId);
    const game = games.of(failLook);
    const { placement } = layer;
    const effect = this.effectFor(layer);
    const shot = this.bring(this.pool.use(`fail:${layer.clipId}`), this.failTimeOf(layer));
    shot.session.update();
    const look = game.stageLook;
    const { stage, play } = look;
    // The renderer gives no filters as null, though its type says a list.
    const before = {
      stage: { y: stage.y, alpha: stage.alpha, filters: [...(stage.filters ?? [])] },
      play: { y: play.y, alpha: play.alpha },
    };
    // The effect changes the gameplay picture (the play sinks and fades, the colour goes).
    effect?.update(look, layer.progress, size);
    try {
      this.ensureBase(target, canvas);
      // The colour the effect takes away is that of everything drawn so far, the play included.
      const below = effect?.filterBelow ?? null;
      if (placement.opacity === 1 && isRest(placement)) {
        this.drawStage(shot, failLook, placement.rect, time, target);
        if (below !== null && target !== null) this.kit.filterBelow(target, below);
        if (effect !== null) this.kit.draw(effect.display, target);
        return;
      }
      const picture = this.kit.texture(`play:${shot.index}`);
      this.kit.clearTransparent(picture);
      this.drawStage(shot, failLook, placement.rect, time, picture);
      if (effect !== null && below === null) this.kit.draw(effect.display, picture);
      const map = placementMap(
        placement,
        centreOf(this.boxOfPlay(placement.rect)),
        this.perReference,
      );
      // The whole frame, as for a play (see `drawPlay`).
      const crop = croppedBox(REFERENCE_FRAME, placement.crop, this.perReference);
      this.kit.drawTexture(picture, map, placement.opacity, crop, target);
      if (below !== null && target !== null) {
        // The colour fades with the layer (the failure effect's end dissolve).
        this.kit.filterBelow(target, below, placement.opacity);
        if (effect !== null) {
          this.kit.drawMapped([effect.display], map, placement.opacity, crop, target);
        }
      }
    } finally {
      stage.y = before.stage.y;
      stage.alpha = before.stage.alpha;
      stage.filters = before.stage.filters.length === 0 ? null : before.stage.filters;
      play.y = before.play.y;
      play.alpha = before.play.alpha;
    }
  }

  // ---- elements -------------------------------------------------------------------------------

  /** The state an element layer shows, and the beatmap time it shows. */
  /** The skin of the play the picture of the plan being composed draws (its own layers decide). */
  private drawnSkin(): string {
    return drawnPlayfieldLook(this.input.timeline, this.plan?.layers ?? []).skinId;
  }

  private dataOf(
    layer: ElementLayer,
    time: number,
  ): { state: Readonly<HudState>; beatmapTime: number } | null {
    const { data } = layer;
    let found: { state: Readonly<HudState>; beatmapTime: number };
    if (data.kind === 'result') {
      found = { state: this.input.result, beatmapTime: this.input.facts.play.end };
    } else {
      const shot = this.shotsOfSession.get(data.session);
      if (shot === undefined) return null;
      found = { state: capturedFrame(shot.captured, time).hud, beatmapTime: data.time };
    }
    // A text writes the skin drawn at the video time it is drawn at, whatever it reads; the other
    // elements do not read it.
    if (layer.type !== 'text') return found;
    return { ...found, state: { ...found.state, skinId: this.drawnSkin() } };
  }

  private drawElement(
    layer: ElementLayer,
    time: number,
    target: RenderTexture | null,
    canvas: Canvas,
    waiting: (() => void)[],
    frontWaits: boolean,
  ): void {
    const { placement, look: key } = layer;
    const data = this.dataOf(layer, time);
    if (data === null) return;
    const opacity = placement.opacity;
    const { elements, resolvedRects } = this.input;
    const rect = placement.rect;
    if (layer.offline !== null) {
      if (!(opacity > 0)) return;
      const box = elements.has(key)
        ? elements.box(key, rect)
        : (rect ?? resolvedRects.get(key) ?? REFERENCE_FRAME);
      this.ensureBase(target, canvas);
      this.offline.update(box.width, box.height, layer.offline.fileName);
      const card = this.offline.display;
      card.scale.set(this.perReference);
      card.position.set(box.x * this.perReference, box.y * this.perReference);
      const map = placementMap(placement, centreOf(box), this.perReference);
      const crop = croppedBox(box, placement.crop, this.perReference);
      this.kit.drawMapped([card], map, opacity, crop, target);
      return;
    }
    if (!elements.has(key)) return;
    const box = elements.box(key, rect);
    // The part is shared by every clip of its look: it is brought to this layer's state right
    // before it is drawn, and again when a deferred front is drawn.
    const show = (): ShownElement =>
      elements.show(key, rect, layer.anchor, data.state, data.beatmapTime, layer.clock);
    const shown = show();
    // The part is shared: what a text drew is kept with the clip that made it, for the monitor.
    if (layer.type === 'text') this.textBoxes.set(layer.clipId, elements.textLines(key));
    // An element at no opacity (the first frame of a dissolve in) still counts as there, so that
    // it starts fresh and its media is brought to the frame; it just draws nothing.
    if (!(opacity > 0)) return;
    this.ensureBase(target, canvas);
    const map = placementMap(placement, centreOf(box), this.perReference);
    const crop = croppedBox(box, placement.crop, this.perReference);
    const k = this.kit;
    if (shown.under !== null) k.drawMapped([shown.under], map, opacity, crop, target);
    if (shown.under !== null && frontWaits) {
      // Drawn later: another clip of the look may have drawn the part since, so it shows this
      // layer's state again then.
      waiting.push(() => k.drawMapped([show().front], map, opacity, crop, target));
    } else {
      k.drawMapped([shown.front], map, opacity, crop, target);
    }
    if (elements.styleOf(key) === SKIN_HEALTH_STYLE) {
      for (const draw of waiting.splice(0)) draw();
    }
  }

  // ---- the end ----------------------------------------------------------------------------------

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const shot of this.pool.shots()) shot.session.stop();
    for (const { effect } of this.effects.values()) effect.destroy();
    this.effects.clear();
    this.offline.destroy();
    this.black.destroy();
    this.storyboardBase.destroy();
    this.solid.destroy();
    this.background?.destroy();
    // The views' sprites only; the pictures belong to the storyboard source.
    for (const { view } of this.storyboardViews.values()) view.destroy();
    this.storyboardViews.clear();
    this.kit.destroy();
  }
}

/** `#rrggbb` as a number; the fallback for anything else. */
function parseColour(hex: string, fallback: number): number {
  return /^#[0-9a-f]{6}$/i.test(hex) ? Number.parseInt(hex.slice(1), 16) : fallback;
}
