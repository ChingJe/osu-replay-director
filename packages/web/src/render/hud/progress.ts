/**
 * The song progress pie, left of the accuracy: a pie that fills through the
 * play (and empties through the intro), a white border and a centre dot.
 *
 * Built in, after osu!lazer's `LegacySongProgress` and its placement in
 * `LegacySkin` (Copyright (c) ppy Pty Ltd, MIT Licence; see
 * THIRD_PARTY_NOTICES.md).
 */

import { Container, Graphics } from 'pixi.js';
import { clamp01 } from '../anim/easing.ts';
import { formatAccuracy } from '../font-layout.ts';
import type { GlyphMap } from '../skin-textures.ts';
import { SpriteText } from '../sprite-text.ts';
import type { HudState, SongProgressState } from '../types.ts';
import { skinFrameSize } from './element.ts';
import type { FrameLayout, HudElement, HudSkin, SkinBox } from './element.ts';
import type { Layout } from '../layout.ts';
import { ACCURACY_SCALE, accuracyTop, shownScore } from './score-layout.ts';

/**
 * The pie: its right edge is this far left of the accuracy's width from the
 * right edge (in the parent's space, so not scaled; lazer's `LegacySkin`).
 */
const PIE_GAP = 18;
const PIE_DIAMETER = 33;
const PIE_BORDER = 2;
/** Diameter of the progress inside the border, relative to the pie's. */
const PIE_FILL = 0.92;
const PIE_DOT = 4;
export const PIE_INTRO_COLOUR = { color: 0xc7ff2f, alpha: 153 / 255 } as const;
export const PIE_PLAY_COLOUR = { color: 0xffffff, alpha: 153 / 255 } as const;
/** The pie is drawn this many times larger and scaled down, so its arcs stay smooth. */
const PIE_DETAIL = 8;
/** Progress steps the pie is redrawn at (a full turn). */
const PIE_STEPS = 2000;
/** The accuracy text the pie is placed by (lazer places it once, by the starting 100.00%). */
const PIE_REFERENCE_ACCURACY = 1;

/**
 * The filled part of the pie, as clockwise angles in radians from 12 o'clock:
 * in the play it grows clockwise from the top; in the intro the part left
 * (`1 - progress`) is drawn mirrored, so it empties clockwise from the top
 * (stable's counter-clockwise intro pie). Null when nothing is filled.
 */
export function pieSector(
  progress: number,
  intro: boolean,
): { readonly start: number; readonly end: number } | null {
  const p = clamp01(progress);
  const turn = 2 * Math.PI;
  if (intro) return p >= 1 ? null : { start: p * turn, end: turn };
  return p <= 0 ? null : { start: 0, end: p * turn };
}

export class SongProgressPie implements HudElement {
  /** The pie's border and centre dot, in front of the health bar (as in stable). */
  readonly display = new Container();
  /**
   * The pie's progress fill, behind the health bar (as in stable); the HUD
   * puts it below the health bar. Placed like `display`.
   */
  readonly underlay = new Container();
  private readonly frame = new Container();
  private readonly fill = new Graphics();
  private readonly scoreFont: GlyphMap;
  /** Width and height of the accuracy's reference text, in skin pixels. */
  private readonly reference: { readonly width: number; readonly height: number };
  private frameWidth = 0;
  /** The score the pie was placed by (the accuracy below it moves with its height). */
  private placedFor = -1;
  /** Progress step and phase the fill was drawn for. */
  private shown = Number.NaN;

  constructor({ textures, ini }: HudSkin) {
    this.scoreFont = textures.font('score');
    // Measured as the accuracy counter lays the text out; never drawn.
    const reference = new SpriteText({
      glyphs: this.scoreFont,
      overlap: ini.fonts.scoreOverlap,
      originX: 1,
      originY: 0,
      fixedWidthDigits: true,
    });
    reference.setText(formatAccuracy(PIE_REFERENCE_ACCURACY));
    this.reference = { width: reference.width, height: reference.height };
    reference.container.destroy({ children: true });
    const d = PIE_DETAIL;
    const outline = new Graphics()
      .circle(0, 0, (PIE_DIAMETER / 2 - PIE_BORDER / 2) * d)
      .stroke({ width: PIE_BORDER * d, color: 0xffffff })
      .circle(0, 0, (PIE_DOT / 2) * d)
      .fill(0xffffff);
    this.frame.addChild(outline);
    this.frame.scale.set(1 / d);
    this.fill.scale.set(1 / d);
    this.display.addChild(this.frame);
    this.underlay.addChild(this.fill);
  }

  layout({ frame }: FrameLayout): void {
    this.display.scale.set(frame.skinScale);
    this.underlay.scale.set(frame.skinScale);
    this.frameWidth = skinFrameSize(frame).width;
    this.place(Math.max(0, this.placedFor));
  }

  /** The pie where a score of 0 puts it, its centre staying put. */
  naturalBox(frame: Layout): SkinBox {
    const centre = this.centre(skinFrameSize(frame).width, 0);
    const half = PIE_DIAMETER / 2;
    return {
      x: centre.x - half,
      y: centre.y - half,
      width: PIE_DIAMETER,
      height: PIE_DIAMETER,
      alignX: 0.5,
      alignY: 0.5,
    };
  }

  /** The pie's centre in a frame `frameWidth` skin pixels wide, below a score of `score`. */
  private centre(frameWidth: number, score: number): { x: number; y: number } {
    const top = accuracyTop(this.scoreFont, score);
    return {
      x: frameWidth - this.reference.width * ACCURACY_SCALE - PIE_GAP - PIE_DIAMETER / 2,
      y: top + (this.reference.height * ACCURACY_SCALE) / 2,
    };
  }

  /**
   * Left of the accuracy, vertically centred on it (lazer's `LegacySkin`).
   * It goes by the accuracy's starting text, so it stays put as the text
   * changes, but moves down with the score above the accuracy.
   */
  private place(score: number): void {
    this.placedFor = score;
    const centre = this.centre(this.frameWidth, score);
    this.frame.position.set(centre.x, centre.y);
    this.fill.position.copyFrom(this.frame.position);
  }

  update(state: Readonly<HudState>): void {
    const score = shownScore(state.score);
    if (score !== this.placedFor) this.place(score);
    this.draw(state.songProgress);
  }

  private draw(state: SongProgressState | null): void {
    this.frame.visible = state !== null;
    this.fill.visible = state !== null;
    if (state === null) return;
    const step = Math.round(clamp01(state.progress) * PIE_STEPS);
    const key = state.intro ? -1 - step : step;
    if (key === this.shown) return;
    this.shown = key;
    const fill = this.fill.clear();
    const sector = pieSector(step / PIE_STEPS, state.intro);
    if (!sector) return;
    const radius = ((PIE_DIAMETER * PIE_FILL) / 2) * PIE_DETAIL;
    const top = -Math.PI / 2;
    fill
      .moveTo(0, 0)
      .arc(0, 0, radius, top + sector.start, top + sector.end)
      .closePath()
      .fill(state.intro ? PIE_INTRO_COLOUR : PIE_PLAY_COLOUR);
  }

  setVisible(visible: boolean): void {
    this.display.visible = visible;
    this.underlay.visible = visible;
  }

  destroy(): void {
    this.display.destroy({ children: true });
    this.underlay.destroy({ children: true });
  }
}
