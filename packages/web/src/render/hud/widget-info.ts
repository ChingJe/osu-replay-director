/**
 * The information widgets that show one value: pp, stars, BPM, health and progress. Each shows
 * nothing while the play's widget values are unknown (`HudState.widgets` absent or null).
 */

import { Graphics } from 'pixi.js';
import type { Text } from 'pixi.js';
import type { WidgetFrame } from '@ord/core';
import type { HudState } from '../types.ts';
import type { HudElementId } from './element.ts';
import { HUD_FONT_METRICS } from './font.ts';
import { colourNumber, formatClock, formatPp, formatStars } from './info-format.ts';
import { MUTED_TEXT_COLOUR, THEME_COLOUR, Widget, setText, widgetText } from './widget.ts';
import type { WidgetRect } from './widget.ts';

/**
 * A widget drawn from the play's widget values: hidden while they are unknown, otherwise
 * `show` draws them.
 */
export abstract class InfoWidget extends Widget {
  constructor(id: HudElementId, rect: WidgetRect) {
    super(id, rect);
    this.root.visible = false;
  }

  update(state: Readonly<HudState>, time: number): void {
    const values = state.widgets ?? null;
    this.root.visible = values !== null && this.show(values, state, time);
  }

  /** Draws `values`; returns whether there is anything to show. */
  protected abstract show(values: WidgetFrame, state: Readonly<HudState>, time: number): boolean;
}

/** The small uppercase unit after a value (`PP`, `BPM`), in the theme colour. */
function unit(text: string, anchorX: 0 | 1): Text {
  const label = widgetText({
    size: 16,
    weight: '600',
    fill: THEME_COLOUR,
    letterSpacing: 16 * 0.08,
    anchorX,
    anchorY: 0.5,
  });
  label.text = text;
  return label;
}

/** Room for the `PP` unit and the gap before it, right of the number. */
const PP_UNIT_WIDTH = 30;

/** The play's pp so far, right-aligned, with the FC pp below when it differs. */
export class PpWidget extends InfoWidget {
  private readonly value: Text;
  private readonly fc: Text | null;

  constructor(rect: WidgetRect, showFc: boolean) {
    super('pp', rect);
    this.value = this.addText(widgetText({ size: 26, weight: '600', anchorX: 1, anchorY: 0.5 }));
    this.value.position.set(rect.width - PP_UNIT_WIDTH, 20);
    this.addText(unit('PP', 1)).position.set(rect.width, 21);
    this.fc = showFc
      ? this.addText(
          widgetText({
            size: 15,
            weight: '600',
            fill: MUTED_TEXT_COLOUR,
            anchorX: 1,
            anchorY: 0.5,
          }),
        )
      : null;
    this.fc?.position.set(rect.width, 50);
  }

  protected show({ pp }: WidgetFrame): boolean {
    const current = formatPp(pp.current);
    setText(this.value, current);
    if (this.fc !== null) {
      const fc = pp.fc === null || pp.current === null ? null : formatPp(pp.fc);
      this.fc.visible = fc !== null && fc !== current;
      if (fc !== null) setText(this.fc, `FC ${fc}`);
    }
    return true;
  }
}

/** The points of a five-pointed star of `radius` around (0, 0), the first at the top. */
function starPoints(radius: number): number[] {
  const points: number[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? radius : radius * 0.45;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    points.push(r * Math.cos(angle), r * Math.sin(angle));
  }
  return points;
}

/** The star rating so far: a star and the rating, both in the rating's colour. */
export class StarsWidget extends InfoWidget {
  private readonly star = new Graphics();
  private readonly value: Text;
  private readonly colourOf: (stars: number) => string;

  constructor(rect: WidgetRect, colourOf: ((stars: number) => string) | undefined) {
    super('stars', rect);
    this.colourOf = colourOf ?? (() => '#ffffff');
    // The star is white; a tint gives it the rating's colour.
    this.star.poly(starPoints(11)).fill(0xffffff);
    this.star.position.set(12, rect.height / 2);
    this.root.addChild(this.star);
    this.value = this.addText(widgetText({ size: 26, weight: '600', anchorX: 0, anchorY: 0.5 }));
    this.value.position.set(30, rect.height / 2);
  }

  protected show({ stars }: WidgetFrame): boolean {
    if (stars === null) return false;
    const text = formatStars(stars);
    setText(this.value, text);
    const colour = colourNumber(this.colourOf(Number(text)));
    this.value.tint = colour;
    this.star.tint = colour;
    return true;
  }
}

/** The tempo as heard, rounded, with its unit. */
export class BpmWidget extends InfoWidget {
  private readonly value: Text;
  private readonly unit: Text;

  constructor(rect: WidgetRect) {
    super('bpm', rect);
    const y = rect.height / 2;
    this.value = this.addText(widgetText({ size: 26, weight: '600', anchorX: 0, anchorY: 0.5 }));
    this.value.position.set(0, y);
    this.unit = this.addText(unit('BPM', 0));
    this.unit.y = y + 1;
  }

  protected show({ bpm }: WidgetFrame): boolean {
    if (bpm === null) return false;
    const text = String(Math.round(bpm));
    setText(this.value, text);
    // After the number: its digits are all as wide.
    this.unit.x = text.length * HUD_FONT_METRICS.digitAdvance * 26 + 6;
    return true;
  }
}

/** A rounded bar: its track, and the fill drawn over it up to a fraction. */
class Bar {
  readonly track = new Graphics();
  readonly fill = new Graphics();
  private readonly width: number;
  private readonly height: number;
  private shown = Number.NaN;

  constructor(width: number, height: number, trackAlpha: number) {
    this.width = width;
    this.height = height;
    this.track
      .roundRect(0, 0, width, height, height / 2)
      .fill({ color: 0xffffff, alpha: trackAlpha });
  }

  /** Fills `fraction` (0–1) of the bar, redrawn by the half pixel. */
  set(fraction: number): void {
    const width = Math.round(Math.min(1, Math.max(0, fraction)) * this.width * 2) / 2;
    if (width === this.shown) return;
    this.shown = width;
    this.fill.clear();
    if (width > 0) {
      this.fill
        .roundRect(0, 0, width, this.height, Math.min(this.height, width) / 2)
        .fill(THEME_COLOUR);
    }
  }
}

/** The engine's health as a bar in the theme colour. */
export class HealthWidget extends InfoWidget {
  private readonly bar: Bar;

  constructor(rect: WidgetRect) {
    super('health', rect);
    this.bar = new Bar(rect.width, rect.height, 0.14);
    this.root.addChild(this.bar.track, this.bar.fill);
  }

  protected show({ health }: WidgetFrame): boolean {
    this.bar.set(health);
    return true;
  }
}

/** The bar of the progress widget: its height and where it starts under the times. */
const PROGRESS_BAR = { height: 6, y: 22 } as const;

/** The time played and the play's length above a bar of the progress. */
export class ProgressWidget extends InfoWidget {
  private readonly elapsed: Text;
  private readonly total: Text;
  private readonly bar: Bar;

  constructor(rect: WidgetRect) {
    super('progress', rect);
    const text = (anchorX: 0 | 1) =>
      this.addText(
        widgetText({ size: 16, weight: '500', fill: MUTED_TEXT_COLOUR, anchorX, anchorY: 0.5 }),
      );
    this.elapsed = text(0);
    this.elapsed.position.set(0, 10);
    this.total = text(1);
    this.total.position.set(rect.width, 10);
    this.bar = new Bar(rect.width, PROGRESS_BAR.height, 0.15);
    this.bar.track.y = PROGRESS_BAR.y;
    this.bar.fill.y = PROGRESS_BAR.y;
    this.root.addChild(this.bar.track, this.bar.fill);
  }

  protected show({ progress }: WidgetFrame): boolean {
    setText(this.elapsed, formatClock(progress.elapsedMs));
    setText(this.total, formatClock(progress.totalMs));
    this.bar.set(progress.fraction);
    return true;
  }
}
