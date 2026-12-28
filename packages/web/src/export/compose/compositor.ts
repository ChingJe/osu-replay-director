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
 * - **Failure effects** are drawn like the play, slowing down. **Cards** are transparent.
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

import { passingAt, referenceFrameOf, referenceScale } from '@ord/core';
import type { LayoutRect } from '@ord/core';
import {
  clipCursorAt,
  clipLayers,
  drawnPlayfieldLook,
  playEnd,
  playOf,
  slowedTime,
} from '@ord/core/edit';
import { playIsDecided, primaryPlayfieldLook } from '@ord/core/edit';
import type {
  ClipLayer,
  EditTimeline,
  FailClip,
  FrameAdvance,
  FramePlan,
  Layer,
  PerPlay,
  PlayFacts,
  PlayNumber,
  PlayPart,
  PlayfieldLook,
  ReplayData,
  SideData,
} from '@ord/core/edit';
import { Graphics } from 'pixi.js';
import type { RenderTexture } from 'pixi.js';
import { StoryboardViews } from './storyboard-views.ts';
import type { StoryboardSource } from '../../render/storyboard/storyboard-source.ts';
import { createFailureEffect } from '../../scenes/failure-effect.ts';
import type { FailureEffect } from '../../scenes/failure-effect.ts';
import type { HeldScenes, SceneView } from '../../scenes/scene-view.ts';
import { SKIN_HEALTH_STYLE } from '../../render/hud/element-layers.ts';
import type { ElementLayers, ShownElement } from '../../render/hud/element-layers.ts';
import type { GameRenderer } from '../../render/renderer.ts';
import type { PlayGames } from '../play-games.ts';
import type { PackFailure, UndrawnLog } from '../../render/pack/undrawn.ts';
import type { HudSide, HudState } from '../../render/types.ts';
import { gpuFailure } from '../gpu-failure.ts';
import { capturedFrame } from '../shot-capture.ts';
import { IDENTITY, croppedBox, isRest, placementMap } from '../../geometry/affine.ts';
import { boxOfPlay, centreOf } from '../../geometry/layer-place.ts';
import { DrawKit } from './draw-kit.ts';
import { BackgroundPictures, pictureArea } from './frame-pictures.ts';
import type { PictureArea } from './frame-pictures.ts';
import { OfflineCard } from './offline-card.ts';
import { sessionReads } from './session-reads.ts';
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
   * The renderers that draw each play, one for each skin environment; the first play's host owns
   * the WebGL context everything is drawn with.
   */
  readonly games: PerPlay<PlayGames>;
  readonly timeline: EditTimeline;
  readonly facts: PerPlay<PlayFacts>;
  readonly size: { readonly width: number; readonly height: number };
  /** Makes the shot `index` of the renderers: a playback of `play` on its own clock. */
  readonly makeShot: (index: number, play: PlayNumber) => Shot;
  /** The cards' views by look (`lookKey`; none without scene data). */
  readonly scenes: ReadonlyMap<string, SceneView>;
  readonly heldScenes?: HeldScenes | undefined;
  /** The beatmap's storyboard; null when it has none. */
  readonly storyboard: StoryboardSource | null;
  readonly elements: PerPlay<ElementLayers>;
  /** Told of the elements and cards a style could not draw. */
  readonly undrawn: UndrawnLog;
  /** What the elements of each play show where its result is (cards, or no play). */
  readonly results: PerPlay<Readonly<HudState>>;
  /** Boxes of the clips whose `rect` is null (`PlanInput.resolvedRects`). */
  readonly resolvedRects: ReadonlyMap<string, LayoutRect>;
}

/** Whether anything has been drawn onto the target of the plan being composed. */
interface Canvas {
  cleared: boolean;
}

/** Fails when the WebGL context `game` draws in was lost: nothing is drawn any more. */
function checkContext(game: { readonly contextLost: boolean }): void {
  if (!game.contextLost) return;
  throw gpuFailure('its WebGL context was lost while a frame was drawn');
}

export class Compositor {
  private input: CompositorInput;
  private readonly kit: DrawKit;
  private readonly pool: ShotPool;
  /** The frame the time line's boxes are in, and output pixels per pixel of it. */
  private readonly referenceFrame: Readonly<LayoutRect>;
  private readonly perReference: number;
  private readonly offline = new OfflineCard();
  private readonly black = new Graphics();
  /** The black a storyboard that replaces the background stands on. */
  private readonly storyboardBase = new Graphics({ label: 'storyboard base' });
  private readonly backgrounds: BackgroundPictures;
  /** The views of the beatmap's storyboard and when its triggers fire. */
  private readonly storyboard = new StoryboardViews();
  /** The failure effects, by the id of their clip. */
  private readonly effects = new Map<string, FailureEffect>();
  private readonly failClips = new Map<string, FailClip>();
  /** The playbacks the plan being composed reads, by session. */
  private shotsOfSession = new Map<string, Shot>();
  /** The plan being composed. */
  private plan: Readonly<FramePlan> | null = null;
  private disposed = false;

  constructor(input: CompositorInput) {
    this.input = input;
    const { size } = input;
    this.kit = new DrawKit(input.games.first.host.pixiRenderer, size);
    this.pool = new ShotPool(input.makeShot);
    this.referenceFrame = referenceFrameOf(size);
    this.perReference = referenceScale(size);
    this.backgrounds = new BackgroundPictures(size, this.perReference);
    this.black.rect(0, 0, size.width, size.height).fill(0x000000);
    this.storyboardBase.rect(0, 0, size.width, size.height).fill(0x000000);
    this.readFailures(input.timeline);
  }

  /**
   * The look the play of a failure effect is drawn with: its clip's own, or for one that stores none
   * (an earlier version's) that of the play's first playfield.
   */
  private failLookOf(part: Pick<FailLayer, 'clipId'> & PlayPart): Readonly<PlayfieldLook> {
    return (
      this.failClips.get(part.clipId)?.look ??
      primaryPlayfieldLook(this.input.timeline, playOf(part))
    );
  }

  /** Takes the failure effects of `timeline`. */
  private readFailures(timeline: EditTimeline): void {
    this.failClips.clear();
    for (const track of timeline.video) {
      for (const clip of track.clips) if (clip.kind === 'fail') this.failClips.set(clip.id, clip);
    }
    // The effect of a clip that is gone goes with it.
    for (const [id, effect] of this.effects) {
      if (this.failClips.has(id)) continue;
      effect.destroy();
      this.effects.delete(id);
    }
  }

  /** The time line changed without changing the parts the compositor draws (see `PlanRenderer.setTimeline`). */
  setTimeline(timeline: EditTimeline): void {
    this.input = { ...this.input, timeline };
    this.readFailures(timeline);
  }

  /**
   * The scenes' views changed (they were made after the compositor, or made again when a board
   * answered): cards are drawn from them from now on. Nothing the playbacks go on from changes.
   */
  setScenes(scenes: ReadonlyMap<string, SceneView>, heldScenes?: HeldScenes): void {
    this.input = { ...this.input, scenes, heldScenes };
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

  /**
   * Ends the frame: what it did not use starts fresh next time. Fails when the WebGL context was
   * lost, whatever the frame shows: it would be black.
   */
  endFrame(): void {
    this.pool.endFrame();
    checkContext(this.input.games.first.host);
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
    // The blur under a card reads what is drawn so far from a texture, which the canvas is not:
    // the frame is composed in one and copied over.
    const filtered = layers.some((layer) => layer.kind === 'behind' && layer.blur > 0);
    const target = output === null && filtered ? this.kit.texture('canvas') : output;
    // Every session the plan reads goes to its time once, whether a playfield or only a HUD
    // reads it (the layers of one session show the same time).
    this.shotsOfSession = new Map();
    for (const [session, read] of sessionReads(clips)) {
      const shot = this.bring(this.pool.use(session, read.play), read.time);
      shot.session.update();
      this.shotsOfSession.set(session, shot);
    }
    const canvas: Canvas = { cleared: false };
    // The last element of the skin's health bar: an underlaid element's front waits for it.
    let healthAt = -1;
    layers.forEach((layer, index) => {
      if (
        layer.kind === 'element' &&
        this.input.elements.of(playOf(layer)).styleOf(layer.look) === SKIN_HEALTH_STYLE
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
      } else if (layer.kind === 'behind') {
        this.ensureBase(target, canvas);
        for (const draw of waiting.splice(0)) draw();
        if (target !== null) this.kit.blurBelow(target, layer.blur * this.perReference);
        this.drawBlack(layer.dim, target);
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
    for (const read of step.reads) {
      const shot = this.bring(this.pool.use(read.session, playOf(read)), read.time);
      shot.session.advance();
      this.shotsOfSession.set(read.session, shot);
    }
    for (const stage of step.stages) {
      if (stage.kind === 'play') {
        const shot = this.shotsOfSession.get(stage.session)!;
        this.trackStage(shot, this.gameOf(stage, stage.look), stage.look, stage.rect, time);
      } else {
        const used = this.pool.use(`fail:${stage.clipId}`, playOf(stage));
        const shot = this.bring(used, this.failTimeOf(stage));
        shot.session.advance();
        const look = this.failLookOf(stage);
        this.trackStage(shot, this.gameOf(stage, look), look, stage.rect, time);
      }
    }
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
        this.drawScene(layer, time, target, canvas);
        break;
      case 'element':
        this.drawElement(layer, time, target, canvas, waiting, frontWaits);
        break;
    }
  }

  /**
   * A cross dissolve on a join: both clips are drawn on a transparent picture of their own, the
   * two mixed, and the result laid over what is under the track.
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

  private gameOf(part: PlayPart, look: Readonly<PlayfieldLook>): GameRenderer {
    return this.input.games.of(playOf(part)).of(look);
  }

  /** The box of what a play-like layer is: its clip's rectangle, else the playfield's. */
  private boxOfPlay(rect: LayoutRect | null): Readonly<LayoutRect> {
    return boxOfPlay(rect, this.input.resolvedRects, this.referenceFrame);
  }

  /**
   * Draws `shot`'s play at its time over what is in `target` with the playfield in `rect`: the
   * background is a clip of its own, so the play is drawn without one and clears nothing.
   */
  private drawStage(
    shot: Shot,
    game: GameRenderer,
    look: Readonly<PlayfieldLook>,
    rect: LayoutRect | null,
    time: number,
    target: RenderTexture | null,
  ): void {
    game.setPlayfield(rect, 'auto');
    game.setPlayLook(look);
    game.drawTo(capturedFrame(shot.captured, time), target, {
      shot: shot.index,
      clear: false,
    });
    checkContext(game);
  }

  /** What a frame that is gone through does of drawing a play: the cursor's trail and the shakes. */
  private trackStage(
    shot: Shot,
    game: GameRenderer,
    look: Readonly<PlayfieldLook>,
    rect: LayoutRect | null,
    time: number,
  ): void {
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
    const game = this.gameOf(layer, layer.look);
    this.ensureBase(target, canvas);
    // A play at rest goes straight onto what is drawn; any other is drawn apart and laid on it.
    if (placement.opacity === 1 && isRest(placement)) {
      this.drawStage(shot, game, layer.look, placement.rect, time, target);
      return;
    }
    const picture = this.kit.texture(`play:${shot.index}`);
    this.kit.clearTransparent(picture);
    this.drawStage(shot, game, layer.look, placement.rect, time, picture);
    const map = placementMap(
      placement,
      centreOf(this.boxOfPlay(placement.rect)),
      this.perReference,
    );
    // A play's picture is the whole rendered frame: `rect` only places the playfield inside it.
    // So the crop is of the whole frame, not of the rectangle (cropping by the rectangle would
    // hide the rest of the frame as soon as anything is cropped).
    const crop = croppedBox(this.referenceFrame, placement.crop, this.perReference);
    this.kit.drawTexture(picture, map, placement.opacity, crop, target);
  }

  // ---- background, cards ------------------------------------------------------------------------

  /**
   * The beatmap's picture over the whole frame, or in the clip's box, as the background clip says; without a picture,
   * the clip's colour (nothing when it has none).
   */
  private drawBackground(
    layer: BackgroundLayer,
    target: RenderTexture | null,
    canvas: Canvas,
  ): void {
    this.ensureBase(target, canvas);
    const area = this.areaOf(layer);
    const { backgroundPicture } = this.input.games.first.host;
    const shown = this.backgrounds.contentsOf(layer, area, backgroundPicture);
    if (shown === null) return;
    this.kit.drawMapped([shown], area.map, layer.placement.opacity, area.crop, target);
  }

  private areaOf({ placement }: BackgroundLayer | StoryboardLayer): PictureArea {
    return pictureArea(placement, this.input.size, this.referenceFrame, this.perReference);
  }

  /** Adds to `into` the pictures the storyboard layers of `layers` show, by the names the storyboard's textures hold them by. */
  storyboardPictures(layers: readonly ClipLayer[], into: Set<string>): void {
    for (const layer of layers) {
      if (layer.kind !== 'storyboard') continue;
      const found = this.storyboard.of(this.input.storyboard, layer);
      if (found === null) continue;
      const paths = new Set<string>();
      found.view.picturesAt(
        layer.time,
        paths,
        passingAt(this.input.facts.first.storyboardFailing, layer.time),
        this.storyboard.schedule(this.input.storyboard, this.input.facts.first),
      );
      for (const path of paths) into.add(found.pictures.name(path));
    }
  }

  /** The beatmap's storyboard at the layer's time, over the whole frame or in the clip's box, dimmed and framed as its clip says. */
  private drawStoryboard(
    layer: StoryboardLayer,
    target: RenderTexture | null,
    canvas: Canvas,
  ): void {
    this.ensureBase(target, canvas);
    const view = this.storyboard.of(this.input.storyboard, layer)?.view;
    if (view === undefined) return;
    const wide =
      layer.frame === '16:9' ||
      (layer.frame === 'beatmap' && this.input.storyboard?.storyboard.widescreen === true);
    const facts = this.input.facts.first;
    const passing = passingAt(facts.storyboardFailing, layer.time);
    const area = this.areaOf(layer);
    view.update(
      layer.time,
      area.size,
      wide ? 'wide' : 'narrow',
      layer.dim,
      passing,
      this.storyboard.schedule(this.input.storyboard, facts),
    );
    const { opacity } = layer.placement;
    // The part in front of the objects never stands on black: it is drawn over the play.
    if (layer.part === 'front' || this.input.storyboard?.replacesBackground !== true) {
      this.kit.drawMapped([view.display], area.map, opacity, area.crop, target);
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
    this.kit.drawTexture(picture, area.map, opacity, area.crop, target);
  }

  private drawScene(
    layer: SceneLayer,
    time: number,
    target: RenderTexture | null,
    canvas: Canvas,
  ): void {
    this.ensureBase(target, canvas);
    const { scenes, heldScenes } = this.input;
    const own = scenes.get(layer.look);
    const held = own === undefined ? heldScenes?.get(layer.clipId) : undefined;
    const view = own ?? held?.view;
    const { data, placement, finalTag = false } = layer;
    // From the last judgement on the card tells the result itself, as the game recorded it.
    const decided = data === undefined || playIsDecided(this.input.facts.first, data.time);
    const live = decided ? null : this.hudOf(data, time);
    if (view === undefined || (!decided && live === null)) return;
    view.update(layer.sceneTime, layer.sceneDuration, {
      live,
      finalTag,
      own: held === undefined ? layer.own : held.own,
      clip: layer.clipId,
      timedLength: layer.timedLength,
    });
    // A held view draws the look the card had before, so it says nothing of this one.
    if (held === undefined && placement.opacity > 0) {
      this.noteDrawn(layer.clipId, time, view.failure?.() ?? null);
    }
    const map = placementMap(placement, centreOf(this.referenceFrame), this.perReference);
    const crop = croppedBox(this.referenceFrame, placement.crop, this.perReference);
    this.kit.drawMapped([view.display], map, placement.opacity, crop, target);
  }

  private noteDrawn(clipId: string, time: number, failure: PackFailure | null): void {
    if (failure === null) this.input.undrawn.drew(clipId, time);
    else this.input.undrawn.note(clipId, time, failure);
  }

  // ---- the failure effect ------------------------------------------------------------------------

  private effectFor(clipId: string): FailureEffect {
    let effect = this.effects.get(clipId);
    if (effect === undefined) {
      effect = createFailureEffect();
      this.effects.set(clipId, effect);
    }
    return effect;
  }

  /** The beatmap time the playback of a failure effect's clip shows at the layer's progress. */
  private failTimeOf(layer: Pick<FailLayer, 'clipId' | 'progress'> & PlayPart): number {
    const facts = this.input.facts.of(playOf(layer));
    const failAt = facts.play.failTime ?? playEnd(facts.play);
    const effectMs = this.failClips.get(layer.clipId)?.duration ?? 1;
    return slowedTime(failAt, layer.progress, effectMs, facts.play.clockRate);
  }

  private drawFail(
    layer: FailLayer,
    time: number,
    target: RenderTexture | null,
    canvas: Canvas,
  ): void {
    const { size } = this.input;
    // The failure effect changes the picture of the renderer that draws the failure's play, in
    // the skin of the failure clip's own look.
    const failLook = this.failLookOf(layer);
    const game = this.gameOf(layer, failLook);
    const { placement } = layer;
    const effect = this.effectFor(layer.clipId);
    const used = this.pool.use(`fail:${layer.clipId}`, playOf(layer));
    const shot = this.bring(used, this.failTimeOf(layer));
    shot.session.update();
    const play = game.playPicture;
    const before = { y: play.y, alpha: play.alpha };
    // The effect changes the gameplay picture: the play sinks and fades.
    effect.update(play, layer.progress, size);
    try {
      this.ensureBase(target, canvas);
      if (placement.opacity === 1 && isRest(placement)) {
        this.drawStage(shot, game, failLook, placement.rect, time, target);
        this.kit.draw(effect.display, target);
        return;
      }
      const picture = this.kit.texture(`play:${shot.index}`);
      this.kit.clearTransparent(picture);
      this.drawStage(shot, game, failLook, placement.rect, time, picture);
      this.kit.draw(effect.display, picture);
      const map = placementMap(
        placement,
        centreOf(this.boxOfPlay(placement.rect)),
        this.perReference,
      );
      // The whole frame, as for a play (see `drawPlay`).
      const crop = croppedBox(this.referenceFrame, placement.crop, this.perReference);
      this.kit.drawTexture(picture, map, placement.opacity, crop, target);
    } finally {
      play.y = before.y;
      play.alpha = before.alpha;
    }
  }

  // ---- elements -------------------------------------------------------------------------------

  /** The skin `play` is drawn in by the plan being composed (its own layers decide). */
  private drawnSkin(play: PlayNumber): string {
    return drawnPlayfieldLook(this.input.timeline, this.plan?.layers ?? [], play).skinId;
  }

  private hudOf(data: Readonly<ReplayData>, time: number): Readonly<HudState> | null {
    const shot = this.shotsOfSession.get(data.session);
    return shot === undefined ? null : capturedFrame(shot.captured, time).hud;
  }

  /** What `data` shows of `play`: the play at a time, or its result. */
  private playShown(
    data: ElementLayer['data'],
    play: PlayNumber,
    time: number,
  ): { state: Readonly<HudState>; time: number } | null {
    if (data.kind === 'result') {
      return { state: this.input.results.of(play), time: this.input.facts.of(play).play.end };
    }
    const state = this.hudOf(data, time);
    return state === null ? null : { state, time: data.time };
  }

  private sideShown(data: SideData, time: number): HudSide | null {
    const shown = this.playShown(data, playOf(data), time);
    if (shown === null) return null;
    // A result has the last values: every glide is over.
    const glideTime = data.kind === 'replay' ? data.glideTime : Number.POSITIVE_INFINITY;
    return { state: shown.state, glideTime };
  }

  /** The state an element layer shows, and the beatmap time it shows. */
  private dataOf(
    layer: ElementLayer,
    time: number,
  ): { state: Readonly<HudState>; beatmapTime: number } | null {
    const { data } = layer;
    const read = this.playShown(data, playOf(layer), time);
    if (read === null) return null;
    let found = { state: read.state, beatmapTime: read.time };
    if (data.kind === 'replay') {
      const cursor = clipCursorAt(this.input.timeline, this.input.facts, layer.clipId, time);
      if (cursor !== null) found = { ...found, state: { ...found.state, cursor } };
    }
    // A result has the last values: every glide is over.
    const glideTime = data.kind === 'replay' ? data.glideTime : Number.POSITIVE_INFINITY;
    if (glideTime !== undefined) found = { ...found, state: { ...found.state, glideTime } };
    if (layer.sides !== undefined) {
      const [left, right] = layer.sides.map((side) => this.sideShown(side, time));
      if (left == null || right == null) return null;
      return { ...found, state: { ...found.state, sides: { left, right } } };
    }
    // A text writes the skin drawn at the video time it is drawn at, whatever it reads; the other
    // elements do not read it.
    if (layer.type !== 'text') return found;
    return { ...found, state: { ...found.state, skinId: this.drawnSkin(playOf(layer)) } };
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
    const { resolvedRects } = this.input;
    const elements = this.input.elements.of(playOf(layer));
    const rect = placement.rect;
    if (layer.offline !== null) {
      if (!(opacity > 0)) return;
      const box = elements.has(key)
        ? elements.box(key, rect)
        : (rect ?? resolvedRects.get(key) ?? this.referenceFrame);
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
      elements.show(
        key,
        rect,
        layer.anchor,
        data.state,
        data.beatmapTime,
        layer.clock,
        layer.clipId,
        layer.own,
      );
    const shown = show();
    // The part is shared: what a text drew is kept with the clip that made it, for the monitor.
    if (layer.type === 'text') this.textBoxes.set(layer.clipId, elements.textLines(key));
    // An element at no opacity (the first frame of a dissolve in) still counts as there, so that
    // it starts fresh and its media is brought to the frame; it just draws nothing.
    if (!(opacity > 0)) return;
    this.noteDrawn(layer.clipId, time, elements.failureOf(key));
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
    for (const effect of this.effects.values()) effect.destroy();
    this.effects.clear();
    this.offline.destroy();
    this.black.destroy();
    this.storyboardBase.destroy();
    this.backgrounds.destroy();
    this.storyboard.destroy();
    this.kit.destroy();
  }
}
