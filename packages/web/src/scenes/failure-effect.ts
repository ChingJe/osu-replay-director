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
import { DEFAULT_TIMELINE_RULES, slowedTime } from '@ord/core/edit';
import { REFERENCE_FRAMES, clampUnit, referenceFrameOf, referenceScale } from '@ord/core';
import type { ComponentTheme, FailureStyle } from '@ord/core';
import type { LookTarget, StageLook } from '../render/types.ts';
import { drawStamp, drawStampNote, stampNote, stampPalette, stampShadow } from './failure-stamp.ts';
import type { StampData, StampPalette } from './failure-stamp.ts';
import { easeOut } from './scene-timing.ts';

interface FrameSize {
  readonly width: number;
  readonly height: number;
}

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
  /**
   * Applies the effect at `progress` to `gameplay` (the renderer's stage) and draws its overlay,
   * both at `opacity` (1 when absent, as for a composed frame, which fades the drawn layer).
   */
  update(gameplay: StageLook, progress: number, frame: FrameSize, opacity?: number): void;
  destroy(): void;
}

/** What the effect shows of the play. */
export interface FailureEffectOptions {
  /** The play (its `play.failed` gives the line under the freeze stamp); null: no line. */
  data: StampData | null;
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

/** The frame the stamp's places are written in; a taller one keeps their distance from its middle. */
const STAMP_FRAME = REFERENCE_FRAMES.horizontal;
/** The freeze stamp and the line under it. */
const STAMP = { rect: { x: 550, y: 330, width: 820, height: 220 }, size: 150 } as const;
/** The line under the stamp: its box in the frame. */
const NOTE = { x: 550, y: 600, width: 820, height: 50 } as const;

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

/** What the effect changed on a part of the gameplay picture, to put back. */
interface Saved {
  y: number;
  alpha: number;
  /** The filters the part had; null for a part that takes none. */
  filters: readonly Filter[] | null;
}

/** A part of the picture that takes filters (the whole stage). */
type Filtered = StageLook['stage'];

abstract class BaseEffect implements FailureEffect {
  readonly display = new Container({ label: 'failure' });
  filterBelow: Filter | null = null;
  private readonly saved = new Map<LookTarget, Saved>();
  private picture: StageLook | null = null;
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

  abstract update(gameplay: StageLook, progress: number, frame: FrameSize, opacity?: number): void;

  /** Changes `picture` from now on; the one before is put back first, as the two may share parts. */
  protected use(picture: StageLook): void {
    if (this.picture === picture) return;
    this.restore();
    this.picture = picture;
  }

  /** How `part` was before the effect first touched it. */
  protected original(part: LookTarget | Filtered): Saved {
    let saved = this.saved.get(part);
    if (!saved) {
      // A PixiJS container that never had a filter gives undefined, though its type says a list.
      const filters = 'filters' in part ? [...(part.filters ?? [])] : null;
      saved = { y: part.y, alpha: part.alpha, filters };
      this.saved.set(part, saved);
    }
    return saved;
  }

  private restore(): void {
    for (const [part, saved] of this.saved) {
      if (part.destroyed) continue;
      part.y = saved.y;
      part.alpha = saved.alpha;
      if (saved.filters !== null && 'filters' in part) part.filters = [...saved.filters];
    }
    this.saved.clear();
  }

  destroy(): void {
    this.restore();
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

  update(gameplay: StageLook, progress: number, frame: FrameSize, opacity = 1): void {
    this.use(gameplay);
    const play = gameplay.play;
    const saved = this.original(play);
    const p = clampUnit(progress);
    const sink = p * p;
    // Only the play sinks and fades; the background stays and darkens under the tint.
    play.y = saved.y + SINK * frame.height * sink;
    play.alpha = saved.alpha * (1 - sink) * opacity;
    this.display.alpha = opacity;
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
  private readonly palette: StampPalette;
  /** The line under the stamp; null when the play has no fail to tell. */
  private readonly note: string | null;
  private readonly below: boolean;

  constructor(options: FailureEffectOptions) {
    super();
    this.below = options.colour === 'below';
    this.display.addChild(this.stamp);
    this.palette = stampPalette(options.theme);
    this.note = stampNote(options.data);
  }

  protected time(at: number): number {
    return at;
  }

  /** Draws the stamp and its line, in template pixels about the stamp's centre. */
  private drawStamp(): void {
    for (const child of this.stamp.removeChildren()) child.destroy({ children: true });
    const { rect } = STAMP;
    const centre = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    const drawn = drawStamp(STAMP.size, rect, this.palette);
    drawn.position.set(-rect.width / 2, -rect.height / 2);
    this.stamp.addChild(drawn);
    if (this.note !== null) {
      const note = drawStampNote(
        this.note,
        { width: NOTE.width, y: NOTE.y + NOTE.height / 2 - centre.y },
        this.palette,
      );
      const under = stampShadow(note, this.palette);
      this.stamp.addChild(...(under === null ? [] : [under]), note);
    }
  }

  update(gameplay: StageLook, progress: number, frame: FrameSize, opacity = 1): void {
    this.use(gameplay);
    const elapsed = clampUnit(progress) * this.effectMs;
    this.filter ??= new ColorMatrixFilter({ resolution: 'inherit' });
    this.filter.matrix = freezeMatrix(easeOut(clampUnit(elapsed / DESATURATE_MS)));
    if (this.below) {
      this.filterBelow = this.filter;
    } else {
      const stage = gameplay.stage;
      const saved = this.original(stage);
      stage.filters = [...(saved.filters ?? []), this.filter];
      this.filter.alpha = opacity;
      gameplay.play.alpha = this.original(gameplay.play).alpha * opacity;
      this.display.alpha = opacity;
    }

    const scale = referenceScale(frame);
    const lower = (referenceFrameOf(frame).height - STAMP_FRAME.height) / 2;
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
      frame.width / 2 + (rect.x + rect.width / 2 - STAMP_FRAME.width / 2) * scale,
      (rect.y + rect.height / 2 + lower) * scale,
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
