/**
 * The failure effect over the gameplay at the fail, drawn on top of (and changing) the
 * renderer's picture, at `progress` 0–1 of `FailureSettings.effectMs`:
 *
 * - `classic` (as the game): time slows to a stop (the gameplay is drawn at
 *   `at + effectMs × clockRate × (progress − progress² / 2)`, so its speed falls linearly to 0),
 *   the play (objects, spinners, the cursor) sinks (down by 0–20 % of the frame's height,
 *   ease-in) and fades, while the background stays where it is and only darkens, with a red
 *   tint rising to 40 %.
 * - `freeze`: the frame at the fail, desaturated over the first 300 ms, then a FAILED stamp lands
 *   (scale 1.6 → 1 with a slight rotation, 250 ms) and stays, with where the play failed and how
 *   much of the beatmap it got through under it.
 *
 * Times within the effect (the 300 ms of desaturation, the stamp's 250 ms) are measured with the
 * effect length last given to `gameplayTime`, which the caller asks for every frame before
 * drawing it.
 */

import { ColorMatrixFilter, Container, Graphics } from 'pixi.js';
import type { ColorMatrix, Filter } from 'pixi.js';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import { clampUnit } from '@ord/core';
import type { ComponentTheme, FailureStyle, SceneData, SceneElement } from '@ord/core';
import type { LookTarget, StageLook } from '../render/types.ts';
import { drawStamp } from './scene-elements.ts';
import { elementShown, fillSceneText } from './scene-rules.ts';
import { labelOptions, placeText, sceneLabel, scenePalette } from './scene-style.ts';
import type { ScenePalette } from './scene-style.ts';
import { easeOut } from './scene-timing.ts';

export interface FailureEffect {
  readonly display: Container;
  /**
   * A filter for the picture drawn so far, below the effect (everything of the frame that lies
   * under the failure effect's layer); set by `update` with `FailureEffectOptions.colour:
   * 'below'`, else null.
   */
  readonly filterBelow: Filter | null;
  /**
   * The beatmap time the gameplay should be drawn at for `progress` (classic: slowing down from
   * `at`; freeze: `at`).
   */
  gameplayTime(at: number, progress: number, effectMs: number, clockRate: number): number;
  /** Applies the effect at `progress` to `gameplay` (the renderer's stage) and draws its overlay. */
  update(gameplay: StageLook, progress: number, frame: { width: number; height: number }): void;
  destroy(): void;
}

/** What the effect shows of the play. */
export interface FailureEffectOptions {
  /**
   * The play (its `play.failed` gives the line under the freeze stamp); null where it is not
   * known (the player), when the stamp has no line under it.
   */
  data: SceneData | null;
  /** The video's component theme: the stamp's colour and the line's font. */
  theme: Readonly<ComponentTheme>;
  /**
   * Where the freeze takes the colour away: `stage`, from the renderer's picture (the player's:
   * its stage holds the background too); `below`, from everything drawn under the effect's
   * layer (`FailureEffect.filterBelow`, for a composed frame whose background is a clip of its
   * own). `stage` when absent.
   */
  colour?: 'stage' | 'below';
}

/** How far the classic effect sinks the playfield (of the frame's height) and its red at most. */
const SINK = 0.2;
const TINT_ALPHA = 0.4;
const TINT_COLOUR = 0x8a0a16;
/** How dark the background gets under the classic effect, at most (black over it). */
const DARKEN_ALPHA = 0.3;

/** The freeze effect's timing (ms into the effect) and the stamp's landing. */
const DESATURATE_MS = 300;
const STAMP_MS = 250;
const STAMP_FROM_SCALE = 1.6;
/** Extra turn of the stamp before it lands, radians (it settles at its own slight tilt). */
const STAMP_TURN = (-6 * Math.PI) / 180;
/** How much darker the frozen frame gets with its colour. */
const FREEZE_DARKEN = 0.35;
const FRAME_WIDTH = 1920;
const FRAME_HEIGHT = 1080;

/** The freeze stamp and the line under it, as scene elements centred in the 1920x1080 frame. */
const STAMP: SceneElement = {
  id: 'stamp',
  type: 'stamp',
  rect: { x: 550, y: 330, width: 820, height: 220 },
  style: { size: 150, weight: 800, colour: 'judgement', align: 'center', font: 'display' },
  enter: { delayMs: 0, durationMs: 200, effect: 'fade' },
  requires: [],
};
const STAMP_NOTE: SceneElement = {
  id: 'stamp-note',
  type: 'text',
  rect: { x: 550, y: 600, width: 820, height: 50 },
  text: 'Failed at {play.failedAt} · {play.failedFraction} of the map',
  style: { size: 38, weight: 600, colour: 'text', align: 'center', font: 'body' },
  enter: { delayMs: 0, durationMs: 200, effect: 'fade' },
  requires: ['failed'],
};

const IDENTITY: ColorMatrix = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];

/**
 * The colour matrix of the frozen frame: `amount` (0–1) of the way from the picture as it is to
 * grey (Rec. 709 luma) and darker.
 */
export function freezeMatrix(amount: number): ColorMatrix {
  const a = clampUnit(amount);
  const bright = 1 - FREEZE_DARKEN * a;
  const luma = [0.2126, 0.7152, 0.0722];
  const matrix = [...IDENTITY] as ColorMatrix;
  for (let row = 0; row < 3; row++) {
    for (let column = 0; column < 3; column++) {
      const own = row === column ? 1 : 0;
      matrix[row * 5 + column] = (own + (luma[column]! - own) * a) * bright;
    }
  }
  return matrix;
}

/** The time of the classic slow-down: speed falling linearly from the play's to 0. */
export function slowedTime(
  at: number,
  progress: number,
  effectMs: number,
  clockRate: number,
): number {
  const p = clampUnit(progress);
  return at + effectMs * clockRate * (p - (p * p) / 2);
}

/** What the effect changed on a part of the gameplay picture, to put back. */
interface Saved {
  y: number;
  alpha: number;
  /** The filters the part had; null for none, undefined for a part that takes none. */
  filters: readonly Filter[] | null | undefined;
}

/** A part of the picture that takes filters (the whole stage). */
type Filtered = StageLook['stage'];

abstract class BaseEffect implements FailureEffect {
  readonly display = new Container();
  filterBelow: Filter | null = null;
  private readonly saved = new Map<LookTarget, Saved>();
  protected effectMs: number = DEFAULT_TIMELINE_RULES.failure.effectMs;

  gameplayTime(at: number, progress: number, effectMs: number, clockRate: number): number {
    this.effectMs = effectMs;
    return this.time(at, progress, effectMs, clockRate);
  }

  protected abstract time(
    at: number,
    progress: number,
    effectMs: number,
    clockRate: number,
  ): number;

  abstract update(
    gameplay: StageLook,
    progress: number,
    frame: { width: number; height: number },
  ): void;

  /** How `part` was before the effect first touched it. */
  protected original(part: LookTarget | Filtered): Saved {
    let saved = this.saved.get(part);
    if (!saved) {
      const filters = 'filters' in part ? part.filters : undefined;
      saved = {
        y: part.y,
        alpha: part.alpha,
        filters: filters === undefined ? undefined : filters ? [...filters] : null,
      };
      this.saved.set(part, saved);
    }
    return saved;
  }

  destroy(): void {
    for (const [part, saved] of this.saved) {
      if (part.destroyed) continue;
      part.y = saved.y;
      part.alpha = saved.alpha;
      if (saved.filters !== undefined && 'filters' in part) {
        part.filters = saved.filters ? [...saved.filters] : null;
      }
    }
    this.saved.clear();
    this.display.destroy({ children: true });
  }
}

class ClassicEffect extends BaseEffect {
  private readonly dark = new Graphics();
  private readonly tint = new Graphics();

  constructor() {
    super();
    this.display.addChild(this.dark, this.tint);
  }

  protected time(at: number, progress: number, effectMs: number, clockRate: number): number {
    return slowedTime(at, progress, effectMs, clockRate);
  }

  update(gameplay: StageLook, progress: number, frame: { width: number; height: number }): void {
    const play = gameplay.play;
    const saved = this.original(play);
    const p = clampUnit(progress);
    const sink = p * p;
    // Only the play sinks and fades; the background stays and darkens under the tint.
    play.y = saved.y + SINK * frame.height * sink;
    play.alpha = saved.alpha * (1 - sink);
    this.dark
      .clear()
      .rect(0, 0, frame.width, frame.height)
      .fill({ color: 0x000000, alpha: DARKEN_ALPHA * p });
    this.tint
      .clear()
      .rect(0, 0, frame.width, frame.height)
      .fill({ color: TINT_COLOUR, alpha: TINT_ALPHA * p });
  }
}

class FreezeEffect extends BaseEffect {
  /** Made on the first update: a filter needs the page's WebGL support to be made. */
  private filter: ColorMatrixFilter | null = null;
  /** The stamp and the line under it, turning and scaling about the stamp's centre. */
  private readonly stamp = new Container();
  /** Whether the stamp is drawn (on the first update, like the filter). */
  private stampDrawn = false;
  private readonly data: SceneData | null;
  private readonly palette: ScenePalette;
  /** The line under the stamp; null when the play has no fail to tell. */
  private readonly note: string | null;
  private readonly below: boolean;

  constructor(options: FailureEffectOptions) {
    super();
    this.below = options.colour === 'below';
    this.display.addChild(this.stamp);
    const { data } = options;
    this.data = data;
    this.palette = scenePalette(options.theme);
    this.note =
      data !== null && elementShown(STAMP_NOTE, data)
        ? fillSceneText(STAMP_NOTE.text ?? '', data)
        : null;
  }

  protected time(at: number): number {
    return at;
  }

  /** Draws the stamp and its line, in template pixels about the stamp's centre. */
  private drawStamp(): void {
    for (const child of this.stamp.removeChildren()) child.destroy({ children: true });
    const { rect, style } = STAMP;
    const centre = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    const drawn = drawStamp(style.size, rect, this.palette);
    drawn.position.set(-rect.width / 2, -rect.height / 2);
    this.stamp.addChild(drawn);
    if (this.note !== null && this.data !== null) {
      const note = STAMP_NOTE;
      const label = sceneLabel(
        this.note,
        labelOptions(note.style, { palette: this.palette, data: this.data }),
        this.palette,
      );
      placeText(label, note.style.align, note.rect.x - centre.x, 0, note.rect.width);
      label.anchor.y = 0.5;
      label.y = note.rect.y + note.rect.height / 2 - centre.y;
      this.stamp.addChild(label);
    }
  }

  update(gameplay: StageLook, progress: number, frame: { width: number; height: number }): void {
    const elapsed = clampUnit(progress) * this.effectMs;
    this.filter ??= new ColorMatrixFilter();
    this.filter.matrix = freezeMatrix(easeOut(clampUnit(elapsed / DESATURATE_MS)));
    if (this.below) {
      this.filterBelow = this.filter;
    } else {
      const stage = gameplay.stage;
      const saved = this.original(stage);
      stage.filters = [...(saved.filters ?? []), this.filter];
    }

    const scale = frame.height / FRAME_HEIGHT;
    if (!this.stampDrawn) {
      this.stampDrawn = true;
      this.drawStamp();
    }
    const landing = Math.max(1, Math.min(STAMP_MS, this.effectMs - DESATURATE_MS));
    const u = clampUnit((elapsed - DESATURATE_MS) / landing);
    const settle = easeOut(u);
    const { rect } = STAMP;
    this.stamp.visible = elapsed > DESATURATE_MS;
    this.stamp.alpha = clampUnit(u * 3);
    this.stamp.scale.set(scale * (STAMP_FROM_SCALE - (STAMP_FROM_SCALE - 1) * settle));
    this.stamp.rotation = STAMP_TURN * (1 - settle);
    this.stamp.position.set(
      frame.width / 2 + (rect.x + rect.width / 2 - FRAME_WIDTH / 2) * scale,
      (rect.y + rect.height / 2) * scale,
    );
  }

  override destroy(): void {
    super.destroy();
    this.filter?.destroy();
  }
}

/** The failure effect of `style` for a play (`classic` uses nothing of `options`). */
export function createFailureEffect(
  style: FailureStyle,
  options: FailureEffectOptions,
): FailureEffect {
  return style === 'classic' ? new ClassicEffect() : new FreezeEffect(options);
}
