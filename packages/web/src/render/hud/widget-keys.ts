/**
 * The key overlay: the two keys one above the other, each filled with the
 * theme colour while held, with its label and (option `counts`) the
 * presses counted so far.
 */

import { Container, Graphics } from 'pixi.js';
import type { Text } from 'pixi.js';
import type { HudState } from '../types.ts';
import { THEME_COLOUR, Widget, setText, widgetText } from './widget.ts';
import type { WidgetRect } from './widget.ts';

export interface KeyOverlayOptions {
  /** Whether the counts show under the labels. */
  readonly counts: boolean;
}

/** The size of a key and the gap between the two. */
const KEY = { size: 72, gap: 16, radius: 10, border: 2.5 } as const;
/** The text on a held key. */
const LIT_TEXT_COLOUR = 0x0b1220;
/** Where the label and the count are centred, from the top of the key. */
const LABEL_Y = { withCount: 25, alone: KEY.size / 2 } as const;
const COUNT_Y = 46;

interface KeyView {
  readonly lit: Graphics;
  readonly label: Text;
  readonly count: Text | null;
}

export class KeyOverlay extends Widget {
  private readonly keys: readonly [KeyView, KeyView];

  constructor(rect: WidgetRect, options: KeyOverlayOptions) {
    super('keys', rect);
    const key = (index: 0 | 1): KeyView => {
      const box = new Container();
      box.position.set(0, index * (KEY.size + KEY.gap));
      this.root.addChild(box);
      const inset = KEY.border / 2;
      const shape = (graphics: Graphics, fill: number, fillAlpha: number, borderAlpha: number) =>
        graphics
          .roundRect(inset, inset, KEY.size - KEY.border, KEY.size - KEY.border, KEY.radius - inset)
          .fill({ color: fill, alpha: fillAlpha })
          .stroke({ color: 0xffffff, alpha: borderAlpha, width: KEY.border });
      const idle = shape(new Graphics(), 0x0a0c12, 0.5, 0.4);
      const lit = shape(new Graphics(), THEME_COLOUR, 1, 1);
      lit.visible = false;
      box.addChild(idle, lit);
      const label = this.addText(
        widgetText({ size: 18, weight: '700', shadow: false, anchorX: 0.5, anchorY: 0.5 }),
      );
      label.position.set(
        KEY.size / 2,
        box.y + (options.counts ? LABEL_Y.withCount : LABEL_Y.alone),
      );
      let count: Text | null = null;
      if (options.counts) {
        count = this.addText(
          widgetText({ size: 15, weight: '400', shadow: false, anchorX: 0.5, anchorY: 0.5 }),
        );
        count.alpha = 0.85;
        count.position.set(KEY.size / 2, box.y + COUNT_Y);
      }
      return { lit, label, count };
    };
    this.keys = [key(0), key(1)];
  }

  update(state: Readonly<HudState>): void {
    const { labels, down, counts } = state.keys;
    for (const index of [0, 1] as const) {
      const view = this.keys[index];
      const held = down[index];
      view.lit.visible = held;
      // The text is white: a tint gives it the dark colour on a held key.
      const tint = held ? LIT_TEXT_COLOUR : 0xffffff;
      view.label.tint = tint;
      setText(view.label, labels[index]);
      if (view.count !== null) {
        view.count.tint = tint;
        setText(view.count, String(counts[index]));
      }
    }
  }
}
