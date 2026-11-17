/**
 * What an element in a style pack's style shows until packs are drawn: a plain box with the
 * pack's name, so that the element can be placed, sized and selected like any other. It takes
 * no data of the play.
 */

import { Graphics, Text } from 'pixi.js';
import type { HudState } from '../types.ts';
import { HUD_FONT_FAMILY } from './font.ts';
import type { FillingElement } from './hud-styles.ts';
import { Widget } from './widget.ts';
import type { WidgetColours } from './widget.ts';

export class PackPlaceholder extends Widget implements FillingElement {
  private readonly frame = new Graphics();
  private readonly label: Text;

  constructor(colours: WidgetColours, name: string) {
    super(colours);
    this.root.addChild(this.frame);
    this.label = this.addText(
      new Text({
        text: name,
        style: { fontFamily: HUD_FONT_FAMILY, fontSize: 20, fontWeight: '600', fill: 0xffffff },
      }),
    );
    this.label.anchor.set(0.5);
  }

  /** Lays the box out at `width`×`height` reference pixels. */
  resize(width: number, height: number): void {
    this.frame
      .clear()
      .roundRect(0, 0, width, height, 6)
      .fill({ color: this.colours.accent, alpha: 0.18 })
      .stroke({ color: this.colours.accent, width: 2, alpha: 0.8 });
    this.label.position.set(width / 2, height / 2);
    this.label.style.wordWrap = true;
    this.label.style.wordWrapWidth = Math.max(1, width - 12);
  }

  update(_state: Readonly<HudState>): void {}
}
