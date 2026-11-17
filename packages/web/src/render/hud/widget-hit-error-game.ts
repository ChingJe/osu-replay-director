/**
 * The `hitError.game` style: the game's own hit error meter, a horizontal bar along the bottom
 * of the frame. The 300, 100 and 50 windows are bands on a dark backing, a white line marks
 * zero, every recent hit leaves a thin additive line at its timing error that fades over ten
 * seconds, and a white arrow above the bar glides to the moving average of the errors. The
 * unstable rate (option `ur`) is a small text right of the bar.
 *
 * It is the meter osu!lazer shows with a legacy skin, which reproduces the one of osu!stable
 * (`LegacyBarHitErrorMeter`, MIT, (c) ppy Pty Ltd), with the colours of the play's client:
 * stable's own, or lazer's.
 *
 * Sizes are lazer's, scaled from its 768 px high UI to the 1080 px reference frame (which is
 * also how big the bar is in a 1080p recording of stable): a window of `w` ms is `2.25 * w`
 * pixels wide, so the bar is as wide as the 50 window and the box fits the widest one (OD 0).
 */

import { Graphics } from 'pixi.js';
import type { HitWindows, RulesClient } from '@ord/core';
import type { HudState } from '../types.ts';
import { MAX_HIT_ERROR_MARKS, placeMarks, windowBands } from './hit-error-scale.ts';
import type { ErrorScale, ErrorWindow } from './hit-error-scale.ts';
import { Widget, setText, widgetText } from './widget.ts';
import { formatUnstableRate } from './widget-hit-error.ts';
import type { WidgetColours } from './widget.ts';
import type { Text } from 'pixi.js';

/** One colour for each of the three windows. */
type Palette = Readonly<Record<ErrorWindow, number>>;

/** The bands' and marks' colours as the client draws them (sampled from stable's own meter). */
const PALETTES: Readonly<Record<RulesClient, Palette>> = {
  stable: { '300': 0x31bae6, '100': 0x55e112, '50': 0xd8ac45 },
  lazer: { '300': 0x66ccff, '100': 0x88b300, '50': 0xffcc22 },
};

/** Reference pixels per lazer unit of the legacy meter: 1.6 (its stable factor) x 1080 / 768. */
const UNIT = 2.25;
/** Reference pixels per unit of lazer's UI: the 1080 px frame over its 768 px. */
const UI = 1080 / 768;

/**
 * The zero line's width by client. Lazer's legacy meter draws it 1.5 legacy units wide (`UNIT`,
 * 3.4 px at 1080p; a lazer recording shows 4 px); the stable recording measures about 2 px, which
 * is 1.5 units of lazer's UI.
 */
const ZERO_LINE: Readonly<Record<RulesClient, number>> = { stable: 1.5 * UI, lazer: 1.5 * UNIT };

/** Room either side of the bar for the unstable rate text, which sits right of the bar. */
const TEXT_MARGIN = 110;

/**
 * The size of the meter's natural box: the bar as wide as the 50 window at OD 0 (200 ms) and
 * 12 units high, centred, with room for the unstable rate text either side. The text sits at the
 * bar's level, so it stays clear of the spinner's RPM box above the bar.
 */
export const HIT_ERROR_GAME_SIZE = {
  width: 200 * UNIT + 2 * TEXT_MARGIN,
  height: 12 * UNIT,
} as const;

export interface GameHitErrorOptions {
  /** Whether the unstable rate shows beside the bar. */
  readonly ur: boolean;
}

const BAR = {
  /** The colour bands' height. */
  band: 3 * UNIT,
  /** A mark's width. */
  mark: 3 * UI,
  /** The arrow, pointing down from the top edge. */
  arrowWidth: 10.2 * UI,
  arrowHeight: 4.8 * UI,
  /** The backing's opacity. */
  backing: 0.6,
  /** A new mark's opacity; it fades to nothing. */
  markAlpha: 0.4,
} as const;

export class GameHitError extends Widget {
  private readonly scale: ErrorScale;
  private readonly halfWindow: number;
  private readonly bands: Record<ErrorWindow, Graphics>;
  private readonly marks: Graphics[] = [];
  private readonly arrow: Graphics;
  /** One pixel wide; scaled to the client's width. */
  private readonly zeroLine: Graphics;
  private readonly text: Text | null;

  constructor(colours: WidgetColours, windows: Readonly<HitWindows>, options: GameHitErrorOptions) {
    super(colours);
    const { width, height } = HIT_ERROR_GAME_SIZE;
    const barWidth = Math.min(width - 2 * TEXT_MARGIN, UNIT * windows.hit50);
    const left = (width - barWidth) / 2;
    this.scale = { left, halfWidth: barWidth / 2 };
    this.halfWindow = windows.hit50;
    const bandTop = (height - BAR.band) / 2;

    this.root.addChild(
      new Graphics().rect(left, 0, barWidth, height).fill({ color: 0x000000, alpha: BAR.backing }),
    );
    // White, tinted with the client's colours when drawn.
    this.bands = { '300': new Graphics(), '100': new Graphics(), '50': new Graphics() };
    windowBands(windows, this.scale, (x, bandWidth, window) => {
      const band = this.bands[window];
      band.rect(x, bandTop, bandWidth, BAR.band).fill(0xffffff);
      this.root.addChild(band);
    });
    this.zeroLine = this.root.addChild(new Graphics().rect(-0.5, 0, 1, height).fill(0xffffff));
    this.zeroLine.x = width / 2;

    for (let index = 0; index < MAX_HIT_ERROR_MARKS; index++) {
      const mark = new Graphics().rect(-BAR.mark / 2, 0, BAR.mark, height).fill(0xffffff);
      mark.blendMode = 'add';
      mark.visible = false;
      this.marks.push(mark);
      this.root.addChild(mark);
    }
    this.arrow = new Graphics()
      .poly([-BAR.arrowWidth / 2, 0, BAR.arrowWidth / 2, 0, 0, BAR.arrowHeight])
      .fill(0xffffff);
    this.root.addChild(this.arrow);
    this.text = options.ur
      ? this.addText(widgetText({ size: 15, weight: '600', anchorX: 0, anchorY: 0.5 }))
      : null;
    this.text?.position.set(left + barWidth + 10, height - 10);
  }

  update(state: Readonly<HudState>): void {
    if (this.text !== null) setText(this.text, formatUnstableRate(state.hitError.unstableRate));
    this.zeroLine.scale.x = ZERO_LINE[state.client];
    const palette = PALETTES[state.client];
    for (const window of ['300', '100', '50'] as const) this.bands[window].tint = palette[window];
    placeMarks(this.marks, state.hitError.marks, this.halfWindow, this.scale, (view, mark) => {
      view.tint = palette[String(mark.result) as ErrorWindow];
      view.alpha = (1 - mark.fade) * BAR.markAlpha;
    });
    const position = Math.max(-1, Math.min(1, state.hitError.average / this.halfWindow));
    this.arrow.x = this.scale.left + this.scale.halfWidth * (1 + position);
  }
}
