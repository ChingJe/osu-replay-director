/**
 * The strain graph: the beatmap's strain peaks as a filled curve (the skills summed, smoothed
 * over three sections), the part already played drawn again in the theme colour with a line
 * where the play is.
 */

import { Graphics } from 'pixi.js';
import type { StrainPeaks, WidgetFrame } from '@ord/core';
import type { HudState } from '../types.ts';
import { THEME_COLOUR } from './widget.ts';
import type { WidgetRect } from './widget.ts';
import { InfoWidget } from './widget-info.ts';

/**
 * The skills the graph adds up. `aimNoSliders` is aim measured another way, not a skill of its
 * own; skills a newer calculator adds are left out until they are known.
 */
const SUMMED_SKILLS = ['aim', 'speed', 'flashlight'] as const;

/** Room left above the highest peak and below the curve's baseline, in pixels. */
const CURVE_MARGIN = { top: 6, bottom: 2 } as const;

/**
 * The graph's curve in a `width` x `height` box: one point per section at its middle (x left to
 * right, y down from the top), the summed peaks smoothed with weights ¼, ½, ¼ and scaled so the
 * highest reaches the top margin. Empty without sections; flat on the baseline when every peak
 * is 0.
 */
export function strainCurve(
  strains: StrainPeaks,
  width: number,
  height: number,
): { x: number; y: number }[] {
  let sections = 0;
  for (const name of SUMMED_SKILLS)
    sections = Math.max(sections, strains.skills[name]?.length ?? 0);
  if (sections === 0) return [];
  const summed = Array.from({ length: sections }, (_, i) => {
    let sum = 0;
    for (const name of SUMMED_SKILLS) {
      const value = strains.skills[name]?.[i] ?? 0;
      if (Number.isFinite(value) && value > 0) sum += value;
    }
    return sum;
  });
  const smoothed = summed.map(
    (value, i) => (summed[i - 1] ?? 0) * 0.25 + value * 0.5 + (summed[i + 1] ?? 0) * 0.25,
  );
  const highest = Math.max(...smoothed);
  const baseline = height - CURVE_MARGIN.bottom;
  const range = baseline - CURVE_MARGIN.top;
  return smoothed.map((value, i) => ({
    x: ((i + 0.5) * width) / sections,
    y: highest > 0 ? baseline - (value / highest) * range : baseline,
  }));
}

/**
 * The closed outline of the area under `curve` from its left edge to `right` (at most `width`):
 * along the baseline at `height`, up the left edge, over the curve, down at `right`.
 */
export function areaUnder(
  curve: readonly { x: number; y: number }[],
  right: number,
  height: number,
): number[] {
  const first = curve[0];
  if (first === undefined || right <= 0) return [];
  const outline = [0, height, 0, first.y];
  let previous = { x: 0, y: first.y };
  for (const point of curve) {
    if (point.x >= right) {
      const t = point.x === previous.x ? 0 : (right - previous.x) / (point.x - previous.x);
      outline.push(right, previous.y + (point.y - previous.y) * t);
      return [...outline, right, height];
    }
    outline.push(point.x, point.y);
    previous = point;
  }
  outline.push(right, previous.y);
  return [...outline, right, height];
}

export class StrainGraphWidget extends InfoWidget {
  private readonly width: number;
  private readonly height: number;
  private readonly all = new Graphics();
  private readonly played = new Graphics();
  private readonly marker = new Graphics();
  /** The peaks the curve was drawn for, and the curve. */
  private drawnFor: StrainPeaks | null = null;
  private curve: readonly { x: number; y: number }[] = [];
  /** Where the played part was drawn up to, in half pixels. */
  private playedTo = Number.NaN;

  constructor(rect: WidgetRect) {
    super('strainGraph', rect);
    this.width = rect.width;
    this.height = rect.height;
    this.marker.rect(-1, 0, 2, rect.height).fill(THEME_COLOUR);
    this.root.addChild(this.all, this.played, this.marker);
  }

  protected show(values: WidgetFrame, state: Readonly<HudState>): boolean {
    const strains = state.widgetSources?.difficulty?.strains ?? null;
    if (strains === null || values.strainPosition === null) return false;
    if (strains !== this.drawnFor) this.draw(strains);
    if (this.curve.length === 0) return false;
    const right = Math.round(values.strainPosition * this.width * 2) / 2;
    if (right !== this.playedTo) {
      this.playedTo = right;
      const area = areaUnder(this.curve, right, this.height);
      this.played.clear();
      if (area.length > 0) this.played.poly(area).fill({ color: THEME_COLOUR, alpha: 0.45 });
    }
    this.marker.x = right;
    this.marker.visible = right > 0 && right < this.width;
    return true;
  }

  private draw(strains: StrainPeaks): void {
    this.drawnFor = strains;
    this.curve = strainCurve(strains, this.width, this.height);
    this.playedTo = Number.NaN;
    this.all.clear();
    const area = areaUnder(this.curve, this.width, this.height);
    if (area.length === 0) return;
    this.all
      .poly(area)
      .fill({ color: 0xffffff, alpha: 0.22 })
      .stroke({ color: 0xffffff, alpha: 0.55, width: 1.5 });
  }
}
