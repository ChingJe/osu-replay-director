/**
 * The failure effect over the gameplay at the fail, drawn on top of (and changing) the
 * renderer's picture, at `progress` 0–1 of `FailureSettings.effectMs`:
 *
 * - `classic` (as the game): time slows to a stop (the gameplay is drawn at
 *   `at + effectMs × clockRate × (progress − progress² / 2)`, so its speed falls linearly to 0),
 *   the playfield sinks (down by 0–20 % of the frame's height, ease-in) and fades, with a red
 *   tint rising to 40 %.
 * - `freeze`: the frame at the fail, desaturated over the first 300 ms, then a FAILED stamp lands
 *   (scale 1.6 → 1 with a slight rotation, 250 ms) and stays, with where the play failed and how
 *   much of the beatmap it got through under it.
 *
 * The failure card that may follow is a scene (`failCard` template). When one follows and has a
 * stamp (the partial result card: left of centre, beside the result), the stamp and its line land
 * where the card shows them, so that the card takes over without them jumping; otherwise they are
 * centred. Their place, size and text are taken from that card (or from the built-in partial
 * result card when it has none), so the two always agree.
 *
 * Times within the effect (the 300 ms of desaturation, the stamp's 250 ms) are measured with the
 * effect length last given to `gameplayTime`, which the caller asks for every frame before
 * drawing it.
 */

import { ColorMatrixFilter, Container, Graphics } from 'pixi.js';
import type { ColorMatrix, Filter } from 'pixi.js';
import { builtinSceneTemplate } from '@ord/core';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import type {
  ComponentTheme,
  FailureStyle,
  SceneData,
  SceneElement,
  SceneTemplate,
} from '@ord/core';
import type { StageLook } from '../render/types.ts';
import { drawStamp } from './scene-elements.ts';
import { elementShown, fillSceneText } from './scene-rules.ts';
import { labelOptions, placeText, sceneLabel, scenePalette } from './scene-style.ts';
import type { ScenePalette } from './scene-style.ts';
import { clampUnit, easeOut } from './scene-timing.ts';

export interface FailureEffect {
  readonly display: Container;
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
  /** The play (its `play.failed` gives the line under the freeze stamp). */
  data: SceneData;
  /**
   * The failure card that follows the effect; null when none does. The freeze stamp lands where
   * its stamp is, centred when it has none.
   */
  card: SceneTemplate | null;
  /** The video's component theme: the stamp's colour and the line's font. */
  theme: Readonly<ComponentTheme>;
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
const FRAME_WIDTH = 1920;
const FRAME_HEIGHT = 1080;

/**
 * The stamp and the line under it of `card`, and whether they come from it: the built-in
 * `freeze` failure card's when it has no stamp (or there is no card).
 */
function stampElements(card: SceneTemplate | null): {
  stamp: SceneElement;
  note: SceneElement;
  own: boolean;
} {
  const find = (template: SceneTemplate) => ({
    stamp: template.elements.find((e) => e.type === 'stamp'),
    note: template.elements.find((e) => e.id === 'stamp-note'),
  });
  const own = card === null ? null : find(card);
  if (own?.stamp !== undefined && own.note !== undefined) {
    return { stamp: own.stamp, note: own.note, own: true };
  }
  const builtin = find(
    builtinSceneTemplate('failCard', { failureStyle: 'freeze', align: 'center' }),
  );
  if (!builtin.stamp || !builtin.note) throw new Error('The freeze failure card has no stamp');
  return { stamp: builtin.stamp, note: builtin.note, own: false };
}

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
  private readonly saved = new Map<StageLook, Saved>();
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

  /** How `gameplay` was before the effect first touched it. */
  protected original(gameplay: StageLook): Saved {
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

  update(gameplay: StageLook, progress: number, frame: { width: number; height: number }): void {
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
  /** The stamp and the line under it, turning and scaling about the stamp's centre. */
  private readonly stamp = new Container();
  /** Whether the stamp is drawn (on the first update, like the filter). */
  private stampDrawn = false;
  private readonly stampElement: SceneElement;
  private readonly noteElement: SceneElement;
  private readonly data: SceneData;
  private readonly palette: ScenePalette;
  /** The line under the stamp; null when the play has no fail to tell. */
  private readonly note: string | null;
  /** How far (template pixels) the stamp moves right of the card's place: 0, or to the centre. */
  private readonly shift: number;

  constructor(options: FailureEffectOptions) {
    super();
    this.display.addChild(this.stamp);
    const { data } = options;
    const elements = stampElements(options.card);
    this.stampElement = elements.stamp;
    this.noteElement = elements.note;
    this.data = data;
    this.palette = scenePalette(options.theme);
    const text = this.noteElement.text ?? '';
    this.note = elementShown(this.noteElement, data) ? fillSceneText(text, data) : null;
    const { rect } = this.stampElement;
    this.shift = elements.own ? 0 : FRAME_WIDTH / 2 - (rect.x + rect.width / 2);
  }

  protected time(at: number): number {
    return at;
  }

  /** Draws the stamp and its line, in template pixels about the stamp's centre. */
  private drawStamp(): void {
    for (const child of this.stamp.removeChildren()) child.destroy({ children: true });
    const { rect, style } = this.stampElement;
    const centre = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    const drawn = drawStamp(style.size, rect, this.palette);
    drawn.position.set(-rect.width / 2, -rect.height / 2);
    this.stamp.addChild(drawn);
    if (this.note !== null) {
      const note = this.noteElement;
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
    const saved = this.original(gameplay);
    const elapsed = clampUnit(progress) * this.effectMs;
    this.filter ??= new ColorMatrixFilter();
    this.filter.matrix = freezeMatrix(easeOut(clampUnit(elapsed / DESATURATE_MS)));
    gameplay.filters = [...(saved.filters ?? []), this.filter];

    const scale = frame.height / FRAME_HEIGHT;
    if (!this.stampDrawn) {
      this.stampDrawn = true;
      this.drawStamp();
    }
    const landing = Math.max(1, Math.min(STAMP_MS, this.effectMs - DESATURATE_MS));
    const u = clampUnit((elapsed - DESATURATE_MS) / landing);
    const settle = easeOut(u);
    const { rect } = this.stampElement;
    this.stamp.visible = elapsed > DESATURATE_MS;
    this.stamp.alpha = clampUnit(u * 3);
    this.stamp.scale.set(scale * (STAMP_FROM_SCALE - (STAMP_FROM_SCALE - 1) * settle));
    this.stamp.rotation = STAMP_TURN * (1 - settle);
    this.stamp.position.set(
      frame.width / 2 + (rect.x + rect.width / 2 + this.shift - FRAME_WIDTH / 2) * scale,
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
