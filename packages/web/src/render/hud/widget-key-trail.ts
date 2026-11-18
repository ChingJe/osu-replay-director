/**
 * The `keys.trail` style: a lane for each of the two keys, along which every press leaves a bar
 * as long as the key was held, drifting left at the `speed` option (pixels per real second) and
 * fading (`fade` %) as it goes, so that the viewer sees the player's tapping. Right of each lane
 * the key's label and (option `counts`) its count, framed in the key's colour while it is held.
 *
 * The bars come from the whole play's presses (`HudState.keyHistory`; see `key-trail.ts`), not
 * from frames drawn before, so a frame looks the same however the playback reached it.
 */

import { Graphics } from 'pixi.js';
import type { Text } from 'pixi.js';
import type { ComponentTheme } from '@ord/core';
import type { HudState } from '../types.ts';
import { trailBarsAt, trailPixelsPerMs } from './key-trail.ts';
import { drawCorners, drawPlate, labelText, numberText, panelLook } from './panel.ts';
import type { PanelLook } from './panel.ts';
import { Widget, setText } from './widget.ts';
import type { WidgetSize } from './widget.ts';

export interface KeyTrailOptions {
  /** Pixels per real second. */
  readonly speed: number;
  readonly colours: readonly [number, number];
  /** 0–100. */
  readonly fade: number;
  readonly counts: boolean;
}

/** The layout in pixels: the gap between the lanes, the label boxes, the bars' inset. */
const TRAIL = { gap: 8, labelWidth: 64, labelGap: 6, barInset: 6 } as const;

interface LaneView {
  readonly bars: Graphics;
  readonly idle: Graphics;
  readonly held: Graphics;
  readonly label: Text;
  readonly count: Text | null;
  readonly colour: number;
  readonly y: number;
  shownLabel: string;
}

export class KeyTrail extends Widget {
  private readonly lanes: readonly [LaneView, LaneView];
  private readonly look: PanelLook;
  private readonly trackWidth: number;
  private readonly laneHeight: number;
  private readonly options: KeyTrailOptions;

  constructor(theme: Readonly<ComponentTheme>, size: WidgetSize, options: KeyTrailOptions) {
    const look = panelLook(theme);
    super(look.colours);
    this.look = look;
    this.options = options;
    this.laneHeight = (size.height - TRAIL.gap) / 2;
    this.trackWidth = size.width - TRAIL.labelWidth - TRAIL.labelGap;
    this.lanes = [this.lane(0), this.lane(1)];
  }

  private lane(index: 0 | 1): LaneView {
    const look = this.look;
    const y = index * (this.laneHeight + TRAIL.gap);
    const height = this.laneHeight;
    const colour = this.options.colours[index];
    const track = drawPlate(new Graphics(), { x: 0, y, width: this.trackWidth, height }, look);
    const bars = new Graphics();
    const box = { x: this.trackWidth + TRAIL.labelGap, y, width: TRAIL.labelWidth, height };
    const idle = drawPlate(new Graphics(), box, look);
    const held = new Graphics()
      .roundRect(box.x + 0.5, y + 0.5, box.width - 1, height - 1, 3)
      .stroke({ color: colour, width: 1 });
    drawCorners(held, box, 9, 2, colour);
    held.visible = false;
    this.root.addChild(track, bars, idle, held);
    const centre = box.x + box.width / 2;
    const counts = this.options.counts;
    const label = this.addText(numberText(look, { size: 18, anchorX: 0.5, fill: 0xffffff }));
    label.position.set(centre, y + (counts ? height / 2 - 7 : height / 2));
    let count: Text | null = null;
    if (counts) {
      count = this.addText(labelText(look, '', { size: 12, anchorX: 0.5 }));
      count.position.set(centre, y + height / 2 + 10);
    }
    return { bars, idle, held, label, count, colour, y, shownLabel: '' };
  }

  update(state: Readonly<HudState>, time: number): void {
    const history = state.keyHistory ?? null;
    const lane = {
      width: this.trackWidth,
      pixelsPerMs: trailPixelsPerMs(this.options.speed, history?.clockRate ?? 1),
      fade: this.options.fade / 100,
    };
    for (const index of [0, 1] as const) {
      const view = this.lanes[index];
      const held = state.keys.down[index];
      view.held.visible = held;
      // White text, tinted: the key's colour while held.
      view.label.tint = held ? view.colour : this.look.text;
      const label = state.keys.labels[index];
      if (label !== view.shownLabel) {
        view.shownLabel = label;
        setText(view.label, label);
      }
      if (view.count !== null) setText(view.count, String(state.keys.counts[index]));
      view.bars.clear();
      if (history === null) continue;
      const top = view.y + TRAIL.barInset;
      const height = this.laneHeight - 2 * TRAIL.barInset;
      for (const bar of trailBarsAt(history.presses[index], time, lane)) {
        view.bars
          .rect(bar.x, top, bar.width, height)
          .fill({ color: view.colour, alpha: bar.alpha });
      }
    }
  }
}
