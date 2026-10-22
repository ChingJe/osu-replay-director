/**
 * What the application's own HUD widgets (as opposed to the skin's HUD
 * elements) share: their look (white text with a soft shadow, the theme
 * colour, the judgement colours, Inter) and their placement.
 *
 * A widget is placed by a rectangle in the pixels of a 1920x1080 output
 * frame, as the layout editor shows it, and drawn at its natural size in
 * those pixels. A frame of another size scales it with the frame's height
 * (as the skin's HUD) and keeps it at the same scaled distance from the
 * nearest horizontal edge or the centre (see `widgetX`), so that on a frame
 * of another shape it neither leaves the frame nor runs into its neighbours.
 */

import { Container, Text } from 'pixi.js';
import type { TextStyleFontWeight } from 'pixi.js';
import type { FrameLayout, HudElement, HudElementId } from './element.ts';
import { HUD_FONT_FAMILY } from './font.ts';
import type { HudState } from '../types.ts';

/** The frame the widgets' rectangles are given in. */
const REFERENCE_FRAME = { width: 1920, height: 1080 } as const;

/** Where a widget is, in the pixels of a 1920x1080 frame. */
export interface WidgetRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The theme colour (Sky; themes come later). */
export const THEME_COLOUR = 0x7cc4ff;

/**
 * The colours of the judgements: the design system's `--color-judge-*` in `ui/tokens.css`, which
 * Pixi cannot read (a test keeps the two equal).
 */
export const JUDGEMENT_COLOURS = {
  300: 0x62b8ff,
  100: 0x7fdc8a,
  50: 0xefc659,
  miss: 0xff6b78,
} as const;

/** Muted text: the names next to the judgement counts. */
export const MUTED_TEXT_COLOUR = 0xcfd4de;

export interface WidgetTextOptions {
  readonly size: number;
  readonly weight: TextStyleFontWeight;
  /** Default: white. */
  readonly fill?: number;
  /** Extra space after each letter, in pixels. Default: none. */
  readonly letterSpacing?: number;
  /** The soft shadow under the widgets' text. Default: on. */
  readonly shadow?: boolean;
  /** Which point of the text its position is: 0 left / top, 1 right / bottom. */
  readonly anchorX: number;
  readonly anchorY: number;
}

/** A line of widget text. */
export function widgetText(options: WidgetTextOptions): Text {
  const text = new Text({
    text: '',
    style: {
      fontFamily: HUD_FONT_FAMILY,
      fontSize: options.size,
      fontWeight: options.weight,
      fill: options.fill ?? 0xffffff,
      letterSpacing: options.letterSpacing ?? 0,
      // CSS `text-shadow: 0 2px 6px rgba(0, 0, 0, 0.7)`.
      dropShadow:
        options.shadow === false
          ? false
          : { color: 0x000000, alpha: 0.7, blur: 6, distance: 2, angle: Math.PI / 2 },
    },
  });
  text.anchor.set(options.anchorX, options.anchorY);
  return text;
}

/**
 * The common part of a widget: its root container placed at its rectangle,
 * its texts kept sharp at the size the frame is shown at, and showing and
 * hiding.
 */
export abstract class Widget implements HudElement {
  readonly display = new Container();
  /** What the widget draws, in pixels of the reference frame from its top left corner. */
  protected readonly root = new Container();
  readonly id: HudElementId;
  private readonly rect: WidgetRect;
  private readonly texts: Text[] = [];

  constructor(id: HudElementId, rect: WidgetRect) {
    this.id = id;
    this.rect = rect;
    this.display.addChild(this.root);
  }

  /** Adds a text that is kept sharp, to the widget or to one of its parts. */
  protected addText(text: Text, parent: Container = this.root): Text {
    this.texts.push(text);
    parent.addChild(text);
    return text;
  }

  layout({ frame, resolution }: FrameLayout): void {
    const scale = frame.height / REFERENCE_FRAME.height;
    this.root.position.set(widgetX(this.rect, frame.width, scale), this.rect.y * scale);
    this.root.scale.set(scale);
    for (const text of this.texts) text.resolution = Math.max(1, scale * resolution);
  }

  abstract update(state: Readonly<HudState>, time: number): void;

  setVisible(visible: boolean): void {
    this.display.visible = visible;
  }

  destroy(): void {
    this.display.destroy({ children: true });
  }
}

/**
 * Where a widget's left edge is in a frame `frameWidth` wide whose pixels
 * are `scale` reference pixels: a widget whose centre is in the left third
 * of the reference frame keeps its distance from the left edge, one in the
 * right third from the right edge, and one in the middle third from the
 * centre. In a 1920 pixel wide frame (scale 1) this is `rect.x`.
 */
export function widgetX(rect: WidgetRect, frameWidth: number, scale: number): number {
  const centre = rect.x + rect.width / 2;
  const third = REFERENCE_FRAME.width / 3;
  if (centre < third) return rect.x * scale;
  if (centre > 2 * third) return frameWidth - (REFERENCE_FRAME.width - rect.x) * scale;
  return frameWidth / 2 + (rect.x - REFERENCE_FRAME.width / 2) * scale;
}

/** Sets a text's content when it changed (a new content redraws its texture). */
export function setText(text: Text, content: string): void {
  if (text.text !== content) text.text = content;
}
