/**
 * The `strainGraph.area` style: the aim and speed strain of the beatmap as two lines over a
 * filled aim area, on the theme's plate with a small legend. With option `progress` the part not
 * played yet is dimmed and a line marks where the play is.
 */

import { Container, Graphics } from 'pixi.js';
import type { ComponentTheme, StrainPeaks, WidgetFrame } from '@ord/core';
import type { HudState } from '../types.ts';
import { boxOf, drawPlate, labelText, panelLook } from './panel.ts';
import type { WidgetSize } from './widget.ts';
import { InfoWidget } from './widget-info.ts';
import { areaUnder } from './widget-strain.ts';

type Point = { x: number; y: number };

/**
 * The aim and speed curves in a `width` x `height` box: one point per section at its middle,
 * each skill smoothed with weights ¼, ½, ¼, both scaled so that the highest of the two reaches
 * the top. Empty without sections; on the baseline where a skill has no strain.
 */
export function skillCurves(
  strains: StrainPeaks,
  width: number,
  height: number,
): { aim: Point[]; speed: Point[] } {
  const smooth = (values: readonly number[] = []): number[] => {
    const clean = values.map((value) => (Number.isFinite(value) && value > 0 ? value : 0));
    return clean.map(
      (value, i) => (clean[i - 1] ?? 0) * 0.25 + value * 0.5 + (clean[i + 1] ?? 0) * 0.25,
    );
  };
  const aim = smooth(strains.skills.aim);
  const speed = smooth(strains.skills.speed);
  const sections = Math.max(aim.length, speed.length);
  if (sections === 0) return { aim: [], speed: [] };
  const highest = Math.max(0, ...aim, ...speed);
  const points = (values: number[]): Point[] =>
    Array.from({ length: sections }, (_, i) => ({
      x: ((i + 0.5) * width) / sections,
      y: highest > 0 ? height - ((values[i] ?? 0) / highest) * height : height,
    }));
  return { aim: points(aim), speed: points(speed) };
}

/** `curve` from its left edge up to `right`, with a point where it crosses `right`. */
export function curveUpTo(curve: readonly Point[], right: number): number[] {
  const line: number[] = [];
  let previous: Point | null = null;
  for (const point of curve) {
    if (point.x > right) {
      if (previous !== null) {
        const t = (right - previous.x) / (point.x - previous.x);
        line.push(right, previous.y + (point.y - previous.y) * t);
      }
      return line;
    }
    line.push(point.x, point.y);
    previous = point;
  }
  return line;
}

/** The layout in pixels: the margins, the graph's top below the legend, the bottom margin. */
const GRAPH = { margin: 12, top: 32, bottom: 14 } as const;

export interface StrainAreaOptions {
  readonly aim: number;
  readonly speed: number;
  readonly progress: boolean;
}

export class StrainArea extends InfoWidget {
  private readonly options: StrainAreaOptions;
  private readonly graphWidth: number;
  private readonly graphHeight: number;
  private readonly graph = new Container();
  private readonly ahead = new Graphics();
  private readonly played = new Graphics();
  private readonly marker = new Graphics();
  private drawnFor: StrainPeaks | null = null;
  private curves: { aim: Point[]; speed: Point[] } = { aim: [], speed: [] };
  private playedTo = Number.NaN;

  constructor(theme: Readonly<ComponentTheme>, size: WidgetSize, options: StrainAreaOptions) {
    const look = panelLook(theme);
    super(look.colours);
    this.options = options;
    this.graphWidth = size.width - 2 * GRAPH.margin;
    this.graphHeight = size.height - GRAPH.top - GRAPH.bottom;
    this.root.addChild(drawPlate(new Graphics(), boxOf(size), look));
    this.addText(labelText(look, 'Strain', { size: 11 })).position.set(GRAPH.margin, 16);
    const legend = new Graphics();
    const key = (label: string, x: number, colour: number) => {
      legend.rect(x, 15, 12, 3).fill(colour);
      this.addText(labelText(look, label, { size: 11 })).position.set(x + 16, 16);
    };
    key('Aim', size.width - 120, options.aim);
    key('Spd', size.width - 64, options.speed);
    this.root.addChild(legend);
    this.graph.position.set(GRAPH.margin, GRAPH.top);
    this.ahead.alpha = options.progress ? 0.35 : 1;
    this.marker.rect(-1, -4, 2, this.graphHeight + 8).fill(0xffffff);
    const baseline = new Graphics()
      .rect(0, this.graphHeight, this.graphWidth, 1)
      .fill({ color: look.border, alpha: look.borderAlpha });
    this.graph.addChild(this.ahead, this.played, baseline, this.marker);
    this.root.addChild(this.graph);
  }

  protected show(values: WidgetFrame, state: Readonly<HudState>): boolean {
    const strains = state.widgetSources?.difficulty?.strains ?? null;
    if (strains === null) return false;
    if (strains !== this.drawnFor) this.draw(strains);
    if (this.curves.aim.length === 0) return false;
    if (!this.options.progress) return true;
    const position = values.strainPosition ?? 0;
    const right = Math.round(position * this.graphWidth * 2) / 2;
    if (right !== this.playedTo) {
      this.playedTo = right;
      this.played.clear();
      this.drawCurves(this.played, right, 0.28, 2);
    }
    this.marker.x = right;
    this.marker.visible = right > 0 && right < this.graphWidth;
    return true;
  }

  private draw(strains: StrainPeaks): void {
    this.drawnFor = strains;
    this.curves = skillCurves(strains, this.graphWidth, this.graphHeight);
    this.playedTo = Number.NaN;
    this.ahead.clear();
    this.played.clear();
    this.marker.visible = false;
    this.drawCurves(this.ahead, this.graphWidth, this.options.progress ? 0.18 : 0.28, 1.5);
  }

  /** The aim area and both lines up to `right`. */
  private drawCurves(graphics: Graphics, right: number, areaAlpha: number, width: number): void {
    const area = areaUnder(this.curves.aim, right, this.graphHeight);
    if (area.length > 0) graphics.poly(area).fill({ color: this.options.aim, alpha: areaAlpha });
    for (const [curve, colour] of [
      [this.curves.aim, this.options.aim],
      [this.curves.speed, this.options.speed],
    ] as const) {
      const line = curveUpTo(curve, right);
      if (line.length >= 4) graphics.poly(line, false).stroke({ color: colour, width });
    }
  }
}
