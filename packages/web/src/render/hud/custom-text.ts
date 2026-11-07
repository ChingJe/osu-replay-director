/**
 * The `text.plain` style: text the user writes, with tokens of the play (`{player}`, `{acc}`,
 * `{pp}`…, see core's `TEXT_TOKENS`) filled in as the play goes, in one of the shipped fonts.
 * It wraps at its box's width and is centred on its box's height, aligned left, centred or right.
 * It is drawn as Pixi text only, never as HTML, so that a layout preset's text cannot inject anything.
 *
 * In the gameplay the tokens take what is known at the frame's instant: the beatmap's metadata,
 * the player, the mods, the date of the play, the skin and the beatmap's page are fixed; the
 * accuracy, the combo (the highest so far), the misses, the status (FC or the misses), the pp,
 * the stars, the grade and the leaderboard place are those so far. In the other scenes they are
 * the play's result. A token without a value (the pp without the calculator) writes nothing.
 */

import { CanvasTextMetrics, Text } from 'pixi.js';
import {
  FONT_ROLES,
  formatAccuracyFloor,
  formatTemplate,
  gradeLetter,
  statusToken,
} from '@ord/core';
import type { ComponentTheme, FontId, LayoutRect, OptionValues, TextValues } from '@ord/core';
import type { HudState } from '../types.ts';
import { videoFontFamily } from './font.ts';
import { optionColour, panelLook } from './panel.ts';
import { Widget, setText } from './widget.ts';

/** The values of the text tokens at the frame of `state`. */
export function liveTextValues(state: Readonly<HudState>): TextValues {
  const sources = state.widgetSources ?? null;
  const frame = state.widgets ?? null;
  const values: Record<string, string> = { ...sources?.playText };
  values.acc = formatAccuracyFloor(state.accuracy);
  values.combo = String(state.maxCombo ?? state.combo);
  values.misses = String(state.judgements.countMiss);
  // As the thumbnail's: FC, or the misses so far.
  values.status = statusToken({ rank: null, topPlay: null, misses: state.judgements.countMiss });
  const maxCombo = sources?.difficulty?.maxCombo;
  if (maxCombo !== undefined) values.maxcombo = String(maxCombo);
  if (frame !== null) {
    if (frame.stars !== null) values.stars = frame.stars.toFixed(2);
    if (frame.pp.current !== null) values.pp = String(Math.round(frame.pp.current));
    values.grade = gradeLetter(frame.grade);
    if (frame.leaderboard !== null) values.rank = `#${frame.leaderboard.liveRank}`;
  }
  return values;
}

/** A font option's value as a shipped font: a role of the theme takes the theme's font. */
export function optionFont(value: unknown, theme: Readonly<ComponentTheme>): FontId {
  const role = FONT_ROLES.find((entry) => entry === value);
  return role === undefined ? (value as FontId) : theme.fonts[role];
}

const ANCHOR_X: Readonly<Record<string, number>> = { left: 0, center: 0.5, right: 1 };

export class CustomText extends Widget {
  private readonly text: Text;
  private readonly template: string;
  /** Whether the template has a token to fill in (else its text is set once). */
  private readonly live: boolean;
  private readonly anchorX: number;
  private width = 0;
  private height = 0;

  constructor(theme: Readonly<ComponentTheme>, options: OptionValues) {
    const look = panelLook(theme);
    super(look.colours);
    this.template = String(options.text);
    this.live = this.template.includes('{');
    this.anchorX = ANCHOR_X[String(options.align)] ?? 0.5;
    const shadow = look.shadow > 0;
    this.text = this.addText(
      new Text({
        text: '',
        style: {
          fontFamily: videoFontFamily(optionFont(options.font, theme)),
          fontSize: Number(options.size),
          fontWeight: options.weight === 'bold' ? '700' : '400',
          fill: optionColour(options.colour ?? 'text', look),
          align: String(options.align) as 'left' | 'center' | 'right',
          wordWrap: true,
          breakWords: true,
          wordWrapWidth: 1,
          dropShadow: shadow
            ? {
                color: 0x000000,
                alpha: Math.min(1, look.shadow * 2),
                blur: 4,
                distance: 1,
                angle: Math.PI / 2,
              }
            : false,
        },
      }),
    );
    this.text.anchor.set(this.anchorX, 0.5);
    if (!this.live) setText(this.text, this.fill({}));
  }

  private fill(values: TextValues): string {
    return formatTemplate(this.template, values, { purpose: 'scene' }).text;
  }

  /** Lays the text out in a box of `width`×`height` reference pixels. */
  resize(width: number, height: number): void {
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.text.style.wordWrapWidth = Math.max(1, width);
    this.text.position.set(this.anchorX * width, height / 2);
  }

  update(state: Readonly<HudState>): void {
    if (this.live) setText(this.text, this.fill(liveTextValues(state)));
  }

  /**
   * The line boxes of the text as it is drawn, in the element's own coordinates (reference
   * pixels from its top left): each line's width as measured, the height of a line, placed by the
   * alignment about the point the text is anchored at.
   */
  lineBoxes(): LayoutRect[] {
    const metrics = CanvasTextMetrics.measureText(this.text.text, this.text.style);
    const { lines, lineWidths, lineHeight, maxLineWidth } = metrics;
    const left = this.text.position.x - this.anchorX * maxLineWidth;
    const top = this.text.position.y - (lineHeight * lines.length) / 2;
    const align = this.text.style.align;
    return lines.map((_, index) => {
      const width = lineWidths[index] ?? 0;
      const gap = maxLineWidth - width;
      const shift = align === 'center' ? gap / 2 : align === 'right' ? gap : 0;
      return { x: left + shift, y: top + index * lineHeight, width, height: lineHeight };
    });
  }
}
