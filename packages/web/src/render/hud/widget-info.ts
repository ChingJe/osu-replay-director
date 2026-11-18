/**
 * The base of the information widgets (the strain graph, the beatmap's live leaderboard, player
 * info, map info). Like the other widgets they are `Widget`s placed by a
 * rectangle of the 1920x1080 frame. They draw only from the frame's state: `HudState.widgets`
 * (`widgetFrameAt`) and the fixed `HudState.widgetSources` it was worked out from, so the
 * preview and the video show the same; nothing shows while they are null.
 */

import type { WidgetFrame } from '@ord/core';
import type { HudState } from '../types.ts';
import { Widget } from './widget.ts';
import type { WidgetColours } from './widget.ts';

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
