/**
 * Draws a frame's plan (`FramePlan`) with the same renderer, widgets and scenes as the player:
 * the layers back to front, each where and how its placement says. The plan decides what shows;
 * this only draws it.
 *
 * - **A play** is a session's picture (`Shot`, one per session key). A play that is the first
 *   thing drawn and has no transform, mix or group is drawn straight onto the target; any other
 *   (a picture in picture, a crossfade's right side, a play above something) is drawn into a
 *   texture of its own and laid on the target after its map, crop and opacity.
 * - **A fast-forward's ghosts**: the last pictures at multiples of the play's ghost step, each
 *   drawn once from a playback of its own, blended under the newest.
 * - **Covers** (a fade's black, a time skip's dimming and card), **failure effects** and **cards**
 *   are drawn with the same map as the play they belong to.
 * - **The fade to black** at the ends of an exported range is a black layer over the finished
 *   frame (`FramePlan.fadeToBlack`); a clip's own fade is in its placement's opacity.
 * - **An element** is a part of the layout (`ElementLayers`) brought to the state of the play it
 *   reads (the HUD's numbers, carried from the earlier clip when the plan says so) or of the
 *   play's result, and drawn under its clip's transform. An element whose file is missing is
 *   replaced by the "Media offline" card.
 * - **Going on and starting over**: a session or an element that was in the previous frame goes
 *   on; any other starts fresh (see `ShotPool`). `dry` goes through a frame doing only what
 *   later frames depend on (the sessions, the cursor trails and shakes, the elements' state),
 *   which is how an export that starts in the middle of a video comes to draw the same frames.
 */

import { playEnd } from '@ord/core/edit';
import { referenceScale } from '@ord/core';
import type {
  Anchor,
  ComponentTheme,
  LayoutRect,
  SceneData,
  SceneKind,
  SceneLook,
} from '@ord/core';
import type { EditTimeline, FailClip, FramePlan, Layer, PlayFacts } from '@ord/core/edit';
import { Graphics } from 'pixi.js';
import type { RenderTexture } from 'pixi.js';
import { createFailureEffect } from '../../scenes/failure-effect.ts';
import type { FailureEffect } from '../../scenes/failure-effect.ts';
import { cardAlpha } from '../../scenes/scene-timing.ts';
import type { SceneView } from '../../scenes/scene-view.ts';
import { SKIN_HEALTH_STYLE } from '../../render/hud/element-layers.ts';
import type { ElementLayers } from '../../render/hud/element-layers.ts';
import type { GameRenderer } from '../../render/renderer.ts';
import type { HudState } from '../../render/types.ts';
import { carryHud, hudNumbers } from '../hud-carry.ts';
import type { HudNumbers } from '../hud-carry.ts';
import { capturedFrame } from '../shot-capture.ts';
import { FastForwardBadge, SkipCard } from '../transition-overlays.ts';
import { IDENTITY, croppedBox, isRest, placementMap } from '../../geometry/affine.ts';
import {
  REFERENCE_FRAME,
  boxOfPlay,
  centreOf,
  elementOpacity,
} from '../../geometry/layer-place.ts';
import { DrawKit } from './draw-kit.ts';
import { OfflineCard } from './offline-card.ts';
import { ShotPool } from './shot-pool.ts';
import type { Shot } from './shot-pool.ts';

type PlayLayer = Extract<Layer, { kind: 'play' }>;
type CoverLayer = Extract<Layer, { kind: 'cover' }>;
type FailLayer = Extract<Layer, { kind: 'fail' }>;
type SceneLayer = Extract<Layer, { kind: 'scene' }>;
type ElementLayer = Extract<Layer, { kind: 'element' }>;

/** How many ghosts (earlier pictures) a fast-forward blends under the newest. */
export const GHOSTS = 4;
/** How much of what is below each newer ghost covers, and the newest picture. */
const GHOST_ALPHA = 0.5;
const NEWEST_ALPHA = 0.6;
/** What the compositor draws from (all made once for an export, then kept). */
export interface CompositorInput {
  readonly game: GameRenderer;
  readonly timeline: EditTimeline;
  readonly facts: PlayFacts;
  readonly size: { readonly width: number; readonly height: number };
  /** Makes the shot `index` of the renderer: a playback of the play on its own clock. */
  readonly makeShot: (index: number) => Shot;
  /** The scenes' views by kind (none without scene data). */
  readonly scenes: ReadonlyMap<SceneKind, SceneView>;
  readonly sceneLooks: Readonly<Record<SceneKind, SceneLook>>;
  /** What the failure effect reads; null without it (a failure shows the play only). */
  readonly sceneData: SceneData | null;
  readonly theme: Readonly<ComponentTheme>;
  readonly elements: ElementLayers;
  /** What elements show where the play's result is (cards, or no play). */
  readonly result: Readonly<HudState>;
  /** The playfield element's anchor (a play clip's box is placed by it). */
  readonly playfieldAnchor: Anchor;
  /** Boxes of the clips whose `rect` is null (`PlanInput.resolvedRects`). */
  readonly resolvedRects: ReadonlyMap<string, LayoutRect>;
}

/** Whether anything has been drawn onto the target of the plan being composed. */
interface Canvas {
  cleared: boolean;
}

function mod(value: number, by: number): number {
  return ((value % by) + by) % by;
}

export class Compositor {
  private readonly input: CompositorInput;
  private readonly kit: DrawKit;
  private readonly pool: ShotPool;
  private readonly perReference: number;
  private readonly badge: FastForwardBadge;
  private readonly card: SkipCard;
  private readonly offline = new OfflineCard();
  private readonly black = new Graphics();
  private readonly effects = new Map<string, FailureEffect>();
  private readonly failClips = new Map<string, FailClip>();
  /** Whether the time line has a failure card after its failure effects. */
  private hasFailCard: boolean;
  /** The ghost pictures of each session: the multiple of the step each of the slots holds. */
  private ghostsNow = new Map<string, number[]>();
  private ghostsBefore = new Map<string, number[]>();
  private readonly numbers = new Map<number, HudNumbers>();
  /** The elements drawn in the frame being drawn and in the one before. */
  private elementsNow = new Set<string>();
  private elementsBefore = new Set<string>();
  /** Where each play layer of the plan being composed got to, by its index in the plan. */
  private shotsOfPlan = new Map<number, Shot>();
  private disposed = false;

  constructor(input: CompositorInput) {
    this.input = input;
    const { size } = input;
    this.kit = new DrawKit(input.game.pixiRenderer, size);
    this.pool = new ShotPool(input.makeShot);
    this.perReference = referenceScale(size.height);
    this.badge = new FastForwardBadge(size);
    this.card = new SkipCard(size);
    this.black.rect(0, 0, size.width, size.height).fill(0x000000);
    this.hasFailCard = this.readFailures(input.timeline);
  }

  /** Takes the failure effects of `timeline`; whether it has a failure card after them. */
  private readFailures(timeline: EditTimeline): boolean {
    this.failClips.clear();
    let failCard = false;
    for (const track of timeline.video) {
      for (const clip of track.clips) {
        if (clip.kind === 'fail') this.failClips.set(clip.id, clip);
        if (clip.kind === 'scene' && clip.scene === 'failCard' && !clip.disabled) failCard = true;
      }
    }
    return failCard;
  }

  /** The time line changed without changing the parts the compositor draws (see `PlanRenderer.setTimeline`). */
  setTimeline(timeline: EditTimeline): void {
    this.hasFailCard = this.readFailures(timeline);
    // A failure effect is made for the card that follows it.
    for (const effect of this.effects.values()) effect.destroy();
    this.effects.clear();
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
    this.elementsNow = new Set();
    this.ghostsNow = new Map();
  }

  /** Ends the frame: what it did not use starts fresh next time. */
  endFrame(): void {
    this.pool.endFrame();
    this.elementsBefore = this.elementsNow;
    this.ghostsBefore = this.ghostsNow;
  }

  /** Forgets that any frame was drawn: everything starts fresh. */
  restart(): void {
    this.pool.restart();
    this.elementsBefore = new Set();
    this.elementsNow = new Set();
    this.ghostsBefore = new Map();
    this.ghostsNow = new Map();
  }

  /**
   * Draws `plan` for the instant `time` (video ms: the real-time animations' clock) onto
   * `target`, or only brings what later frames depend on up to date when `dry`.
   */
  compose(
    plan: Readonly<FramePlan>,
    time: number,
    target: RenderTexture | null,
    dry: boolean,
  ): void {
    if (this.disposed) throw new Error('The compositor was disposed.');
    const { layers } = plan;
    this.shotsOfPlan = new Map();
    layers.forEach((layer, index) => {
      if (layer.kind !== 'play') return;
      this.shotsOfPlan.set(index, this.advance(this.pool.use(layer.session), layer.time));
    });
    const canvas: Canvas = { cleared: false };
    // The last element of the skin's health bar: an underlaid element's front waits for it.
    let healthAt = -1;
    layers.forEach((layer, index) => {
      if (
        layer.kind === 'element' &&
        this.input.elements.styleOf(layer.elementId) === SKIN_HEALTH_STYLE
      ) {
        healthAt = index;
      }
    });
    const waiting: (() => void)[] = [];
    layers.forEach((layer, index) => {
      switch (layer.kind) {
        case 'play':
          this.drawPlay(layer, this.shotsOfPlan.get(index)!, time, target, dry, canvas);
          break;
        case 'cover':
          if (!dry) this.drawCover(layer, target, canvas);
          break;
        case 'fail':
          this.drawFail(layer, time, target, dry, canvas);
          break;
        case 'scene':
          if (!dry) this.drawScene(layer, target, canvas);
          break;
        case 'element':
          this.drawElement(layer, layers, time, target, dry, canvas, waiting, index < healthAt);
          break;
      }
    });
    for (const draw of waiting.splice(0)) draw();
    this.ensureBase(target, canvas, dry);
    if (!dry && plan.fadeToBlack > 0) this.drawFadeToBlack(plan.fadeToBlack, target);
  }

  /** Lays black over the whole finished frame, `amount` (0 to 1) of the way to all black. */
  private drawFadeToBlack(amount: number, target: RenderTexture | null): void {
    this.black.alpha = Math.min(1, amount);
    this.kit.drawMapped([this.black], IDENTITY, 1, null, target);
  }

  // ---- sessions ------------------------------------------------------------------------------

  /** Brings `used`'s shot to beatmap time `time`: forward from where it is, else over from the start. */
  private advance(used: { shot: Shot }, time: number): Shot {
    const { shot } = used;
    if (Number.isNaN(shot.time) || time < shot.time) {
      shot.session.prepare(time);
      shot.session.begin();
    }
    shot.music.set(time);
    shot.time = time;
    shot.session.update();
    return shot;
  }

  /** The HUD's numbers at beatmap time `from` (what a carry runs from), from a playback of its own. */
  private numbersAt(from: number): HudNumbers {
    const known = this.numbers.get(from);
    if (known !== undefined) return known;
    const shot = this.advance(this.pool.use('numbers'), from);
    const numbers = hudNumbers(capturedFrame(shot.captured, 0).hud);
    if (this.numbers.size >= 16) this.numbers.delete(this.numbers.keys().next().value!);
    this.numbers.set(from, numbers);
    return numbers;
  }

  // ---- the target ----------------------------------------------------------------------------

  /** Black under the first thing drawn that does not clear the target itself. */
  private ensureBase(target: RenderTexture | null, canvas: Canvas, dry = false): void {
    if (canvas.cleared || dry) return;
    this.kit.clearBlack(target);
    canvas.cleared = true;
  }

  // ---- plays ---------------------------------------------------------------------------------

  /** The box of what a play-like layer is: its clip's rectangle, else the playfield's. */
  private boxOfPlay(rect: LayoutRect | null): Readonly<LayoutRect> {
    return boxOfPlay(rect, this.input.resolvedRects);
  }

  /** Draws `shot`'s play at its time into `target` with the playfield in `rect`. */
  private drawStage(
    shot: Shot,
    rect: LayoutRect | null,
    time: number,
    target: RenderTexture | null,
  ): void {
    const { game, playfieldAnchor } = this.input;
    game.setPlayfield(rect, playfieldAnchor);
    game.drawTo(capturedFrame(shot.captured, time), target, {
      hud: 'hidden',
      hudOpacity: 0,
      shot: shot.index,
    });
    if (game.contextLost) {
      throw new Error(
        'The graphics driver stopped drawing (its WebGL context was lost); the video was not finished.',
      );
    }
  }

  /** What a dry frame does of drawing a play: the cursor's trail and the shakes. */
  private trackStage(shot: Shot, rect: LayoutRect | null, time: number): void {
    const { game, playfieldAnchor } = this.input;
    game.setPlayfield(rect, playfieldAnchor);
    game.trackShot(capturedFrame(shot.captured, time), shot.index);
  }

  private drawPlay(
    layer: PlayLayer,
    shot: Shot,
    time: number,
    target: RenderTexture | null,
    dry: boolean,
    canvas: Canvas,
  ): void {
    const { placement } = layer;
    if (layer.ghost !== null) this.drawGhosts(layer, time);
    if (dry) {
      this.trackStage(shot, placement.rect, time);
      return;
    }
    const direct =
      !canvas.cleared &&
      layer.ghost === null &&
      layer.mix === 1 &&
      placement.opacity === 1 &&
      isRest(placement);
    if (direct) {
      canvas.cleared = true;
      this.drawStage(shot, placement.rect, time, target);
      return;
    }
    const picture = this.kit.texture(`play:${shot.index}`);
    this.drawStage(shot, placement.rect, time, picture);
    const source = layer.ghost === null ? picture : this.blendGhosts(layer, shot, picture);
    this.ensureBase(target, canvas);
    const map = placementMap(
      placement,
      centreOf(this.boxOfPlay(placement.rect)),
      this.perReference,
    );
    // A play's picture is the whole rendered frame, background and dimming included: `rect` only
    // places the playfield inside it. So the crop is of the whole frame, not of the rectangle
    // (cropping by the rectangle would hide the background as soon as anything is cropped).
    const crop = croppedBox(REFERENCE_FRAME, placement.crop, this.perReference);
    this.kit.drawTexture(source, map, placement.opacity * layer.mix, crop, target);
  }

  // ---- a fast-forward's ghosts ------------------------------------------------------------------

  /**
   * Draws the ghosts of `layer` that are not drawn yet: the pictures at the last `GHOSTS`
   * multiples of its step up to its time, each into the slot of its multiple (the same slot a
   * multiple `GHOSTS` later takes), from a playback of their own that only goes forward.
   */
  private drawGhosts(layer: PlayLayer, time: number): void {
    const { step } = layer.ghost!;
    const newest = Math.floor(layer.time / step);
    const slots = this.ghostsBefore.get(layer.session) ?? Array.from({ length: GHOSTS }, () => -1);
    this.ghostsNow.set(layer.session, slots);
    // Kept for this frame whether or not a new ghost is due: the playback goes on from here.
    const used = this.pool.use(`${layer.session}#ghost`);
    for (let multiple = Math.max(0, newest - GHOSTS + 1); multiple <= newest; multiple++) {
      const slot = mod(multiple, GHOSTS);
      if (slots[slot] === multiple) continue;
      const ghostShot = this.advance(used, multiple * step);
      const texture = this.kit.texture(`ghost:${ghostShot.index}:${slot}`);
      this.drawStage(ghostShot, layer.placement.rect, time, texture);
      slots[slot] = multiple;
    }
  }

  /** The newest picture over its ghosts, with the speed badge, in a texture of its own. */
  private blendGhosts(layer: PlayLayer, shot: Shot, newest: RenderTexture): RenderTexture {
    const { step, speed } = layer.ghost!;
    const last = Math.floor(layer.time / step);
    const ghostIndex = this.pool.use(`${layer.session}#ghost`).shot.index;
    const textures: RenderTexture[] = [];
    for (let multiple = Math.max(0, last - GHOSTS + 1); multiple <= last; multiple++) {
      textures.push(this.kit.texture(`ghost:${ghostIndex}:${mod(multiple, GHOSTS)}`));
    }
    textures.push(newest);
    const alphas = textures.map((_, i) =>
      i === 0 ? 1 : i === textures.length - 1 ? NEWEST_ALPHA : GHOST_ALPHA,
    );
    const out = this.kit.texture(`blend:${shot.index}`);
    this.kit.blend(textures, alphas, out, 'black');
    this.badge.update({ speed, time: layer.time });
    this.kit.draw(this.badge.display, out);
    return out;
  }

  // ---- covers, cards ---------------------------------------------------------------------------

  private drawCover(layer: CoverLayer, target: RenderTexture | null, canvas: Canvas): void {
    this.ensureBase(target, canvas);
    const { placement, cover } = layer;
    const map = placementMap(
      placement,
      centreOf(this.boxOfPlay(placement.rect)),
      this.perReference,
    );
    const crop = croppedBox(REFERENCE_FRAME, placement.crop, this.perReference);
    this.black.alpha = Math.min(1, cover.kind === 'black' ? cover.opacity : cover.dim);
    this.kit.drawMapped([this.black], map, placement.opacity, crop, target);
    if (cover.kind === 'timeJump') {
      this.card.update({
        skippedFrom: cover.skippedFrom,
        skippedTo: cover.skippedTo,
        progress: cover.progress,
      });
      this.kit.drawMapped([this.card.display], map, placement.opacity, crop, target);
    }
  }

  private drawScene(layer: SceneLayer, target: RenderTexture | null, canvas: Canvas): void {
    this.ensureBase(target, canvas);
    const view = this.input.scenes.get(layer.scene);
    if (view === undefined) return;
    // The card settles into the play's background: the play's own dimming is the one it settles to.
    view.update(layer.sceneTime, layer.sceneDuration, {
      edges: layer.edges,
      settle: layer.settle,
      playDim: this.input.game.backgroundDim,
    });
    const { placement } = layer;
    const map = placementMap(placement, centreOf(REFERENCE_FRAME), this.perReference);
    const crop = croppedBox(REFERENCE_FRAME, placement.crop, this.perReference);
    this.kit.drawMapped([view.display], map, placement.opacity * layer.mix, crop, target);
  }

  // ---- the failure effect ------------------------------------------------------------------------

  private effectFor(style: FailLayer['style']): FailureEffect | null {
    const { sceneData, sceneLooks, theme } = this.input;
    if (sceneData === null) return null;
    let effect = this.effects.get(style);
    if (effect === undefined) {
      effect = createFailureEffect(style, {
        data: sceneData,
        card: this.hasFailCard ? sceneLooks.failCard.template : null,
        theme,
      });
      this.effects.set(style, effect);
    }
    return effect;
  }

  private drawFail(
    layer: FailLayer,
    time: number,
    target: RenderTexture | null,
    dry: boolean,
    canvas: Canvas,
  ): void {
    const { facts, game, size } = this.input;
    const { placement } = layer;
    const clip = this.failClips.get(layer.clipId);
    const effect = this.effectFor(layer.style);
    const failAt = facts.play.failTime ?? playEnd(facts.play);
    const effectMs = clip?.duration ?? 1;
    const beatmapTime =
      effect === null
        ? failAt
        : effect.gameplayTime(failAt, layer.progress, effectMs, facts.play.clockRate);
    const shot = this.advance(this.pool.use(`fail:${layer.clipId}`), beatmapTime);
    if (dry) {
      this.trackStage(shot, placement.rect, time);
      return;
    }
    const stage = game.stageLook;
    // The renderer gives no filters as null, though its type says a list.
    const before = { y: stage.y, alpha: stage.alpha, filters: [...(stage.filters ?? [])] };
    // The effect changes the gameplay's stage (it sinks, fades, loses its colour).
    effect?.update(stage, layer.progress, size);
    try {
      if (!canvas.cleared && placement.opacity === 1 && isRest(placement)) {
        canvas.cleared = true;
        this.drawStage(shot, placement.rect, time, target);
        if (effect !== null) this.kit.draw(effect.display, target);
        return;
      }
      const picture = this.kit.texture(`play:${shot.index}`);
      this.drawStage(shot, placement.rect, time, picture);
      if (effect !== null) this.kit.draw(effect.display, picture);
      this.ensureBase(target, canvas);
      const map = placementMap(
        placement,
        centreOf(this.boxOfPlay(placement.rect)),
        this.perReference,
      );
      // The whole frame, as for a play (see `drawPlay`).
      const crop = croppedBox(REFERENCE_FRAME, placement.crop, this.perReference);
      this.kit.drawTexture(picture, map, placement.opacity, crop, target);
    } finally {
      stage.y = before.y;
      stage.alpha = before.alpha;
      stage.filters = before.filters.length === 0 ? null : before.filters;
    }
  }

  // ---- elements -------------------------------------------------------------------------------

  /** The state an element layer shows, and the beatmap time it shows. */
  private dataOf(
    layer: ElementLayer,
    layers: readonly Layer[],
    time: number,
  ): { state: Readonly<HudState>; beatmapTime: number } | null {
    const { data } = layer;
    if (data.kind === 'result') {
      return { state: this.input.result, beatmapTime: this.input.facts.play.end };
    }
    const shot = this.shotsOfPlan.get(data.play);
    const play = layers[data.play];
    if (shot === undefined || play?.kind !== 'play') return null;
    const base = capturedFrame(shot.captured, time).hud;
    const { carry } = data.hud;
    let state: Readonly<HudState> = base;
    if (carry !== null) {
      const carried = { ...base };
      carryHud(carried, this.numbersAt(carry.from), carry.amount);
      state = carried;
    }
    return { state, beatmapTime: play.time };
  }

  private drawElement(
    layer: ElementLayer,
    layers: readonly Layer[],
    time: number,
    target: RenderTexture | null,
    dry: boolean,
    canvas: Canvas,
    waiting: (() => void)[],
    frontWaits: boolean,
  ): void {
    const { placement, elementId } = layer;
    const data = this.dataOf(layer, layers, time);
    if (data === null) return;
    const opacity = elementOpacity(layer, ({ scene, sceneTime, sceneDuration, edges }) =>
      cardAlpha(this.input.sceneLooks[scene].template, sceneTime, sceneDuration, edges),
    );
    if (!(opacity > 0)) return;
    const { elements, resolvedRects } = this.input;
    const rect = placement.rect;
    if (layer.offline !== null) {
      if (dry) return;
      const box = elements.has(elementId)
        ? elements.box(elementId, rect)
        : (rect ?? resolvedRects.get(elementId) ?? REFERENCE_FRAME);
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
    if (!elements.has(elementId)) return;
    if (!this.elementsNow.has(elementId)) {
      this.elementsNow.add(elementId);
      if (!this.elementsBefore.has(elementId)) elements.reset(elementId);
    }
    const box = elements.box(elementId, rect);
    const shown = elements.show(elementId, rect, data.state, data.beatmapTime, layer.clock);
    if (dry) return;
    this.ensureBase(target, canvas);
    const map = placementMap(placement, centreOf(box), this.perReference);
    const crop = croppedBox(box, placement.crop, this.perReference);
    const k = this.kit;
    if (shown.under !== null) k.drawMapped([shown.under], map, opacity, crop, target);
    const front = (): void => k.drawMapped([shown.front], map, opacity, crop, target);
    if (shown.under !== null && frontWaits) waiting.push(front);
    else front();
    if (elements.styleOf(elementId) === SKIN_HEALTH_STYLE) {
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
    this.badge.destroy();
    this.card.destroy();
    this.offline.destroy();
    this.black.destroy();
    this.kit.destroy();
  }
}
