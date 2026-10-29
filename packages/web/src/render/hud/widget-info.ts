/**
 * The information widgets: pp, stars, BPM, strain graph, the beatmap's live leaderboard, player
 * info, health and progress. Like the other widgets they are `Widget`s placed by a rectangle of
 * the 1920x1080 frame and drawn in the widgets' look (white text, soft shadow, the theme's
 * accent). They draw only from the frame's state: `HudState.widgets` (`widgetFrameAt`) and the
 * fixed `HudState.widgetSources` it was worked out from, so the preview and the video show the
 * same; nothing shows while they are null.
 *
 * - `pp`: the current pp (`123pp`), with the FC pp below when it differs (`FC 140`); `—` when
 *   unknown.
 * - `stars`: the star rating so far, two decimals, in its star colour (`starColor`).
 * - `bpm`: the BPM as heard, rounded.
 * - `strainGraph`: the strain peaks as a filled curve (the skills summed, smoothed over 3
 *   sections), the played part tinted with the accent up to `strainPosition`.
 * - `leaderboard`: up to `rows` rows (5 by default) around the live row: rank, name, pp (or
 *   score), the live row highlighted; a row moving up slides over 300 ms.
 * - `playerInfo`: a badge with the initial (no profile picture yet), name, country, global rank,
 *   the play's mods.
 * - `health`: a bar of the engine's health (the skin's health bar is a separate element).
 * - `progress`: elapsed / total time and a bar (the skin's pie is separate).
 */

import { Graphics } from 'pixi.js';
import type { Text } from 'pixi.js';
import type { WidgetFrame } from '@ord/core';
import type { HudState } from '../types.ts';
import { starColor } from '../star-colors.ts';
import { HUD_FONT_METRICS } from './font.ts';
import { colourNumber, formatClock, formatPp, formatStars } from './info-format.ts';
import { MUTED_TEXT_COLOUR, Widget, setText, widgetText } from './widget.ts';
import type { WidgetColours, WidgetSize } from './widget.ts';

/**
 * A widget drawn from the play's widget values: hidden while they are unknown, otherwise
 * `show` draws them.
 */
export abstract class InfoWidget extends Widget {
  constructor(colours: WidgetColours) {
    super(colours);
    this.root.visible = false;
  }

  update(state: Readonly<HudState>, time: number): void {
    const values = state.widgets ?? null;
    this.root.visible = values !== null && this.show(values, state, time);
  }

  /** Draws `values`; returns whether there is anything to show. */
  protected abstract show(values: WidgetFrame, state: Readonly<HudState>, time: number): boolean;
}

/** The small uppercase unit after a value (`PP`, `BPM`), in the accent colour. */
function unit(text: string, anchorX: 0 | 1, colour: number): Text {
  const label = widgetText({
    size: 16,
    weight: '600',
    fill: colour,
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

  constructor(size: WidgetSize, colours: WidgetColours, showFc: boolean) {
    super(colours);
    this.value = this.addText(widgetText({ size: 26, weight: '600', anchorX: 1, anchorY: 0.5 }));
    this.value.position.set(size.width - PP_UNIT_WIDTH, 20);
    this.addText(unit('PP', 1, colours.accent)).position.set(size.width, 21);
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
    this.fc?.position.set(size.width, 50);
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
export function starPoints(radius: number): number[] {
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

  constructor(size: WidgetSize, colours: WidgetColours) {
    super(colours);
    // The star is white; a tint gives it the rating's colour.
    this.star.poly(starPoints(11)).fill(0xffffff);
    this.star.position.set(12, size.height / 2);
    this.root.addChild(this.star);
    this.value = this.addText(widgetText({ size: 26, weight: '600', anchorX: 0, anchorY: 0.5 }));
    this.value.position.set(30, size.height / 2);
  }

  protected show({ stars }: WidgetFrame): boolean {
    if (stars === null) return false;
    const text = formatStars(stars);
    setText(this.value, text);
    const colour = colourNumber(starColor(Number(text)));
    this.value.tint = colour;
    this.star.tint = colour;
    return true;
  }
}

/** The tempo as heard, rounded, with its unit. */
export class BpmWidget extends InfoWidget {
  private readonly value: Text;
  private readonly unit: Text;

  constructor(size: WidgetSize, colours: WidgetColours) {
    super(colours);
    const y = size.height / 2;
    this.value = this.addText(widgetText({ size: 26, weight: '600', anchorX: 0, anchorY: 0.5 }));
    this.value.position.set(0, y);
    this.unit = this.addText(unit('BPM', 0, colours.accent));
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
  private readonly colour: number;
  private shown = Number.NaN;

  constructor(width: number, height: number, trackAlpha: number, colour: number) {
    this.width = width;
    this.height = height;
    this.colour = colour;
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
        .fill(this.colour);
    }
  }
}

/** The engine's health as a bar in the accent colour. */
export class HealthWidget extends InfoWidget {
  private readonly bar: Bar;

  constructor(size: WidgetSize, colours: WidgetColours) {
    super(colours);
    this.bar = new Bar(size.width, size.height, 0.14, colours.accent);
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

  constructor(size: WidgetSize, colours: WidgetColours) {
    super(colours);
    const text = (anchorX: 0 | 1) =>
      this.addText(
        widgetText({ size: 16, weight: '500', fill: MUTED_TEXT_COLOUR, anchorX, anchorY: 0.5 }),
      );
    this.elapsed = text(0);
    this.elapsed.position.set(0, 10);
    this.total = text(1);
    this.total.position.set(size.width, 10);
    this.bar = new Bar(size.width, PROGRESS_BAR.height, 0.15, colours.accent);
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
