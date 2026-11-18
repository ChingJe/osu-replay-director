/**
 * The base of the information widgets (the strain graph, the beatmap's live leaderboard, player
 * info, map info) and the progress widget. Like the other widgets they are `Widget`s placed by a
 * rectangle of the 1920x1080 frame. They draw only from the frame's state: `HudState.widgets`
 * (`widgetFrameAt`) and the fixed `HudState.widgetSources` it was worked out from, so the
 * preview and the video show the same; nothing shows while they are null.
 *
 * - `progress`: elapsed / total time and a bar (the skin's pie is separate).
 */

import { Graphics } from 'pixi.js';
import type { Text } from 'pixi.js';
import type { WidgetFrame } from '@ord/core';
import type { HudState } from '../types.ts';
import { formatClock } from './info-format.ts';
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
