/**
 * What the application's own HUD widgets (as opposed to the skin's HUD
 * elements) share: their look (white text with a soft shadow, the theme's
 * accent and judgement colours, Inter) and how they are drawn.
 *
 * A widget draws at its natural size in pixels of the 1920x1080 reference
 * frame, from its top left corner; the HUD places it (see `placement.ts`):
 * it scales it to the box the layout gives it and to the output frame, turns
 * it and sets its opacity.
 */

import { Container, Text } from 'pixi.js';
import { CLASSIC_THEME, referenceScale } from '@ord/core';
import type { ComponentTheme } from '@ord/core';
import type { TextStyleFontWeight } from 'pixi.js';
import type { FrameLayout, HudElement } from './element.ts';
import { HUD_FONT_FAMILY } from './font.ts';
import type { HudState } from '../types.ts';

/** A widget's natural size, in pixels of the reference frame. */
export interface WidgetSize {
  readonly width: number;
  readonly height: number;
}

/** The colours of the component theme the widgets use, as Pixi numbers. */
export interface WidgetColours {
  /** The accent: labels, units, held keys, bars, the live leaderboard row. */
  readonly accent: number;
  /** The colours of the judgements. */
  readonly judgement: {
    readonly 300: number;
    readonly 100: number;
    readonly 50: number;
    readonly miss: number;
  };
}

/** `#rrggbb` as a Pixi colour number. */
export function colourOf(hex: string): number {
  return Number.parseInt(hex.slice(1), 16);
}

/** The widget colours of a theme. */
export function widgetColours(theme: Readonly<ComponentTheme>): WidgetColours {
  const { judgement } = theme.colours;
  return {
    accent: colourOf(theme.accent),
    judgement: {
      300: colourOf(judgement.great),
      100: colourOf(judgement.ok),
      50: colourOf(judgement.meh),
      miss: colourOf(judgement.miss),
    },
  };
}

/**
 * The judgement colours of the classic theme: the design system's `--color-judge-*` in
 * `ui/tokens.css`, which Pixi cannot read (a test keeps the two equal). The scenes use them
 * until they take the video's theme.
 */
export const JUDGEMENT_COLOURS = widgetColours(CLASSIC_THEME).judgement;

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
 * The common part of a widget: its root container, which it draws into in reference pixels,
 * its texts kept sharp at the size the frame is shown at, and showing and hiding.
 */
export abstract class Widget implements HudElement {
  readonly display = new Container();
  /** What the widget draws, in pixels of the reference frame from its top left corner. */
  protected readonly root = new Container();
  protected readonly colours: WidgetColours;
  private readonly texts: Text[] = [];

  constructor(colours: WidgetColours) {
    this.colours = colours;
    this.display.addChild(this.root);
  }

  /** Adds a text that is kept sharp, to the widget or to one of its parts. */
  protected addText(text: Text, parent: Container = this.root): Text {
    this.texts.push(text);
    parent.addChild(text);
    return text;
  }

  /**
   * Keeps the texts sharp: `resolution` counts the device pixels per frame pixel and any
   * scaling the HUD's placement adds; the reference frame is scaled to the frame's height.
   */
  layout({ frame, resolution }: FrameLayout): void {
    const scale = referenceScale(frame.height);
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

/** Sets a text's content when it changed (a new content redraws its texture). */
export function setText(text: Text, content: string): void {
  if (text.text !== content) text.text = content;
}
