/**
 * The combo and pp styles drawn on the theme's plate (or none):
 *
 * - `combo.box`: an info box: `COMBO` on the left, the combo on the right, with (option `max`)
 *   ` / <the beatmap's max combo>x` in the muted colour once the difficulty is known.
 * - `pp.box`: an info box framed by corner marks in the accent: the `label` option on the left,
 *   the pp so far on the right, with (option `fc`) ` / <the FC pp>` muted.
 * - `pp.plain`: the pp so far right-aligned at the `size` option with `PP` after it, `decimals`
 *   decimals, on a plate or (option `plate` off) on its own.
 * - `pp.fc`: the pp at `size` on a plate, and below it the `fcLabel` option and the FC pp.
 *
 * The pp styles show nothing until the play's widget values are known; the pp itself reads `—`
 * until the pp calculator has answered (without the helper it never does).
 */

import { Graphics } from 'pixi.js';
import type { Container, Text } from 'pixi.js';
import type { ComponentTheme, WidgetFrame } from '@ord/core';
import type { HudState } from '../types.ts';
import { formatPp, formatPpDecimals, groupDigits } from './info-format.ts';
import { boxOf, drawCorners, drawPlate, labelText, numberText, panelLook } from './panel.ts';
import type { PanelLook } from './panel.ts';
import { Widget, setText } from './widget.ts';
import type { WidgetSize } from './widget.ts';
import { InfoWidget } from './widget-info.ts';

/** The inner margin of a box and the size of its texts, in pixels. */
const BOX = { padding: 16, label: 13, value: 32, rest: 22 } as const;

/** The value and the muted part after it, right-aligned on a shared baseline. */
class ValuePair {
  private readonly value: Text;
  private readonly rest: Text;

  constructor(value: Text, rest: Text) {
    this.value = value;
    this.rest = rest;
  }

  set(value: string, rest: string): void {
    setText(this.value, value);
    setText(this.rest, rest);
    this.rest.visible = rest !== '';
    this.value.x = this.rest.x - (rest === '' ? 0 : this.rest.width);
  }
}

/** A box's plate, its label on the left and a value pair on the right. */
function infoBox(
  widget: { readonly add: (text: Text) => Text; readonly root: Container },
  look: PanelLook,
  size: WidgetSize,
  label: string,
): ValuePair {
  widget.root.addChild(drawPlate(new Graphics(), boxOf(size), look));
  const middle = size.height / 2;
  widget.add(labelText(look, label, { size: BOX.label })).position.set(BOX.padding, middle);
  const value = widget.add(numberText(look, { size: BOX.value, anchorX: 1 }));
  value.y = middle;
  const rest = widget.add(numberText(look, { size: BOX.rest, anchorX: 1, fill: look.muted }));
  rest.position.set(size.width - BOX.padding, middle + (BOX.value - BOX.rest) * 0.22);
  return new ValuePair(value, rest);
}

export class ComboBox extends Widget {
  private readonly pair: ValuePair;
  private readonly max: boolean;

  constructor(theme: Readonly<ComponentTheme>, size: WidgetSize, max: boolean) {
    const look = panelLook(theme);
    super(look.colours);
    this.max = max;
    this.pair = infoBox(
      { add: (text) => this.addText(text), root: this.root },
      look,
      size,
      'Combo',
    );
  }

  update(state: Readonly<HudState>): void {
    const maxCombo = this.max ? (state.widgetSources?.difficulty?.maxCombo ?? null) : null;
    this.pair.set(String(state.combo), maxCombo === null ? 'x' : ` / ${groupDigits(maxCombo)}x`);
  }
}

export class PpBox extends InfoWidget {
  private readonly pair: ValuePair;
  private readonly fc: boolean;

  constructor(theme: Readonly<ComponentTheme>, size: WidgetSize, label: string, fc: boolean) {
    const look = panelLook(theme);
    super(look.colours);
    this.fc = fc;
    this.pair = infoBox({ add: (text) => this.addText(text), root: this.root }, look, size, label);
    this.root.addChild(drawCorners(new Graphics(), boxOf(size), 14, 2, look.accent));
  }

  protected show({ pp }: WidgetFrame): boolean {
    const fc = this.fc && pp.fc !== null && pp.current !== null ? ` / ${formatPp(pp.fc)}` : '';
    this.pair.set(formatPp(pp.current), fc);
    return true;
  }
}

/** The inner margin of the plain and FC pp styles, and the size of their `PP` label. */
const PLAIN = { padding: 12, unit: 13, gap: 6 } as const;

export interface PpPlainOptions {
  readonly size: number;
  readonly decimals: number;
  readonly plate: boolean;
}

export class PpPlain extends InfoWidget {
  private readonly value: Text;
  private readonly decimals: number;

  constructor(theme: Readonly<ComponentTheme>, size: WidgetSize, options: PpPlainOptions) {
    const look = panelLook(theme);
    super(look.colours);
    this.decimals = options.decimals;
    if (options.plate) {
      this.root.addChild(drawPlate(new Graphics(), boxOf(size), look));
    }
    const free = !options.plate;
    const middle = size.height / 2;
    const unit = this.addText(labelText(look, 'PP', { size: PLAIN.unit, anchorX: 1, free }));
    unit.position.set(size.width - PLAIN.padding, middle + (options.size - PLAIN.unit) * 0.22);
    this.value = this.addText(numberText(look, { size: options.size, anchorX: 1, free }));
    this.value.position.set(unit.x - unit.width - PLAIN.gap, middle);
  }

  protected show({ pp }: WidgetFrame): boolean {
    setText(this.value, formatPpDecimals(pp.current, this.decimals));
    return true;
  }
}

export class PpFc extends InfoWidget {
  private readonly value: Text;
  private readonly unit: Text;
  private readonly fc: Text;

  constructor(
    theme: Readonly<ComponentTheme>,
    size: WidgetSize,
    textSize: number,
    fcLabel: string,
  ) {
    const look = panelLook(theme);
    super(look.colours);
    this.root.addChild(drawPlate(new Graphics(), boxOf(size), look));
    const line = size.height - 16;
    const top = (line - 8) / 2 + 2;
    this.value = this.addText(numberText(look, { size: textSize }));
    this.value.position.set(PLAIN.padding, top);
    this.unit = this.addText(labelText(look, 'PP', { size: PLAIN.unit }));
    this.unit.y = top + (textSize - PLAIN.unit) * 0.22;
    const label = this.addText(labelText(look, fcLabel, { size: PLAIN.unit }));
    label.position.set(PLAIN.padding, line);
    this.fc = this.addText(numberText(look, { size: 16, fill: look.text2 }));
    this.fc.position.set(PLAIN.padding + label.width + (fcLabel === '' ? 0 : PLAIN.gap), line);
  }

  protected show({ pp }: WidgetFrame): boolean {
    setText(this.value, formatPp(pp.current));
    this.unit.x = this.value.x + this.value.width + PLAIN.gap;
    setText(this.fc, pp.current === null ? '—' : formatPp(pp.fc));
    return true;
  }
}
