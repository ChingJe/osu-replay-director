/**
 * The failure effect over the gameplay at the fail, drawn on top of (and changing) the
 * renderer's picture, at `progress` 0–1 of `FailureSettings.effectMs`:
 *
 * - `classic` (as the game): time slows to a stop (the gameplay is drawn at
 *   `at + effectMs × clockRate × (progress − progress² / 2)`, so its speed falls linearly to 0),
 *   the playfield sinks (down by 0–20 % of the frame's height, ease-in) and fades, with a red
 *   tint rising to 40 %.
 * - `freeze`: the frame at the fail, desaturated over the first 300 ms, then a FAILED stamp lands
 *   (scale 1.6 → 1 with a slight rotation, 250 ms) and stays, with the progress reached under it.
 *
 * The failure card that may follow is a scene (`failCard` template).
 *
 * The stamp lands where the `freeze` failure card shows it (left of centre, beside the partial
 * result), so that the card takes over without it jumping. The effect itself has no data about
 * the play, so the progress reached is shown by the card. Times within the effect (the 300 ms of
 * desaturation, the stamp's 250 ms) are measured with the effect length last given to
 * `gameplayTime`, which the caller asks for every frame before drawing it.
 */

import { ColorMatrixFilter, Container, Graphics } from 'pixi.js';
import type { ColorMatrix, Filter } from 'pixi.js';
import { DEFAULT_PROGRAM_SETTINGS } from '@ord/core';
import type { FailureStyle } from '@ord/core';
import { drawStamp } from './scene-elements.ts';
import { clampUnit, easeOut } from './scene-timing.ts';

export interface FailureEffect {
  readonly display: Container;
  /**
   * The beatmap time the gameplay should be drawn at for `progress` (classic: slowing down from
   * `at`; freeze: `at`).
   */
  gameplayTime(at: number, progress: number, effectMs: number, clockRate: number): number;
  /** Applies the effect at `progress` to `gameplay` (the renderer's stage) and draws its overlay. */
  update(gameplay: Container, progress: number, frame: { width: number; height: number }): void;
  destroy(): void;
}

/** How far the classic effect sinks the playfield (of the frame's height) and its red at most. */
const SINK = 0.2;
const TINT_ALPHA = 0.4;
const TINT_COLOUR = 0x8a0a16;

/** The freeze effect's timing (ms into the effect) and the stamp's landing. */
const DESATURATE_MS = 300;
const STAMP_MS = 250;
const STAMP_FROM_SCALE = 1.6;
/** Extra turn of the stamp before it lands, radians (it settles at its own slight tilt). */
const STAMP_TURN = (-6 * Math.PI) / 180;
/** How much darker the frozen frame gets with its colour. */
const FREEZE_DARKEN = 0.35;
/** Where the stamp lands and how large, in a 1920x1080 frame (the freeze card's stamp). */
const STAMP = { x: 170, y: 330, width: 820, height: 220, fontSize: 150 } as const;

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

/** What the effect changed on a gameplay container, to put back. */
interface Saved {
  y: number;
  alpha: number;
  filters: readonly Filter[] | null;
}

abstract class BaseEffect implements FailureEffect {
  readonly display = new Container();
  private readonly saved = new Map<Container, Saved>();
  protected effectMs: number = DEFAULT_PROGRAM_SETTINGS.failure.effectMs;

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
    gameplay: Container,
    progress: number,
    frame: { width: number; height: number },
  ): void;

  /** How `gameplay` was before the effect first touched it. */
  protected original(gameplay: Container): Saved {
    let saved = this.saved.get(gameplay);
    if (!saved) {
      const filters = gameplay.filters;
      saved = { y: gameplay.y, alpha: gameplay.alpha, filters: filters ? [...filters] : null };
      this.saved.set(gameplay, saved);
    }
    return saved;
  }

  destroy(): void {
    for (const [gameplay, saved] of this.saved) {
      if (gameplay.destroyed) continue;
      gameplay.y = saved.y;
      gameplay.alpha = saved.alpha;
      gameplay.filters = saved.filters ? [...saved.filters] : null;
    }
    this.saved.clear();
    this.display.destroy({ children: true });
  }
}

class ClassicEffect extends BaseEffect {
  private readonly tint = new Graphics();

  constructor() {
    super();
    this.display.addChild(this.tint);
  }

  protected time(at: number, progress: number, effectMs: number, clockRate: number): number {
    return slowedTime(at, progress, effectMs, clockRate);
  }

  update(gameplay: Container, progress: number, frame: { width: number; height: number }): void {
    const saved = this.original(gameplay);
    const p = clampUnit(progress);
    const sink = p * p;
    gameplay.y = saved.y + SINK * frame.height * sink;
    gameplay.alpha = saved.alpha * (1 - sink);
    this.tint
      .clear()
      .rect(0, 0, frame.width, frame.height)
      .fill({ color: TINT_COLOUR, alpha: TINT_ALPHA * p });
  }
}

class FreezeEffect extends BaseEffect {
  /** Made on the first update: a filter needs the page's WebGL support to be made. */
  private filter: ColorMatrixFilter | null = null;
  private readonly stamp = new Container();
  private stampSize = 0;

  constructor() {
    super();
    this.display.addChild(this.stamp);
  }

  protected time(at: number): number {
    return at;
  }

  update(gameplay: Container, progress: number, frame: { width: number; height: number }): void {
    const saved = this.original(gameplay);
    const elapsed = clampUnit(progress) * this.effectMs;
    this.filter ??= new ColorMatrixFilter();
    this.filter.matrix = freezeMatrix(easeOut(clampUnit(elapsed / DESATURATE_MS)));
    gameplay.filters = [...(saved.filters ?? []), this.filter];

    const scale = frame.height / 1080;
    if (this.stampSize !== frame.height) {
      this.stampSize = frame.height;
      for (const child of this.stamp.removeChildren()) child.destroy({ children: true });
      const drawn = drawStamp(STAMP.fontSize, STAMP);
      drawn.position.set(-STAMP.width / 2, -STAMP.height / 2);
      this.stamp.addChild(drawn);
    }
    const landing = Math.max(1, Math.min(STAMP_MS, this.effectMs - DESATURATE_MS));
    const u = clampUnit((elapsed - DESATURATE_MS) / landing);
    const settle = easeOut(u);
    this.stamp.visible = elapsed > DESATURATE_MS;
    this.stamp.alpha = clampUnit(u * 3);
    this.stamp.scale.set(scale * (STAMP_FROM_SCALE - (STAMP_FROM_SCALE - 1) * settle));
    this.stamp.rotation = STAMP_TURN * (1 - settle);
    this.stamp.position.set(
      frame.width / 2 + (STAMP.x + STAMP.width / 2 - 960) * scale,
      (STAMP.y + STAMP.height / 2) * scale,
    );
  }

  override destroy(): void {
    super.destroy();
    this.filter?.destroy();
  }
}

export function createFailureEffect(style: FailureStyle): FailureEffect {
  return style === 'classic' ? new ClassicEffect() : new FreezeEffect();
}
