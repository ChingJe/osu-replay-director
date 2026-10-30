/**
 * The generated channel logos (`logo.ring`, `logo.badge`): the channel's initials (the first
 * letter of its first two words) in a ring or on a rounded badge of the logo's colour (the
 * theme's accent by default), with the channel's name under it in capitals. Drawn by code, no
 * file, in a square of 160 pixels scaled to fit its box, whole and centred.
 */

import { Container, Graphics, Text } from 'pixi.js';
import type { ComponentTheme, OptionValues } from '@ord/core';
import type { HudState } from '../types.ts';
import type { FrameLayout } from './element.ts';
import { videoFontFamily } from './font.ts';
import { optionColour, panelLook } from './panel.ts';
import { Widget } from './widget.ts';

/** The logo's own square, pixels. */
const SIZE = 160;
/** The dark of the ring's inside and of the initials on a badge. */
const INK = 0x0e1018;
/** Longest name shown under the logo, characters. */
const NAME_LENGTH = 18;

/** The initials of a channel's name: the first letter of each of its first two words. */
export function channelInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0] ?? '')
    .join('')
    .toUpperCase();
}

export class CustomLogo extends Widget {
  /** The logo in its own square, scaled into the box. */
  private readonly square = new Container();

  constructor(theme: Readonly<ComponentTheme>, options: OptionValues, shape: 'ring' | 'badge') {
    const look = panelLook(theme);
    super(look.colours);
    const colour = optionColour(options.colour ?? 'accent', look);
    const family = videoFontFamily(theme.fonts.display);
    const name = String(options.channel ?? '');
    const graphics = new Graphics();
    if (shape === 'ring') {
      graphics.circle(80, 70, 56).fill(INK).stroke({ color: colour, width: 9 });
      graphics.circle(80, 70, 40).stroke({ color: 0xffffff, alpha: 0.25, width: 2 });
    } else {
      graphics.roundRect(20, 14, 120, 112, 26).fill(colour);
    }
    const initials = this.addText(
      new Text({
        text: channelInitials(name),
        style: {
          fontFamily: family,
          fontSize: 40,
          fontWeight: '800',
          fill: shape === 'ring' ? 0xffffff : INK,
        },
      }),
      this.square,
    );
    initials.anchor.set(0.5, 0.5);
    initials.position.set(80, 72);
    const label = this.addText(
      new Text({
        text: [...name.toUpperCase()].slice(0, NAME_LENGTH).join(''),
        style: {
          fontFamily: family,
          fontSize: 15,
          fontWeight: '700',
          fill: 0xffffff,
          letterSpacing: 1,
        },
      }),
      this.square,
    );
    label.anchor.set(0.5, 1);
    label.position.set(80, 154);
    this.square.addChildAt(graphics, 0);
    this.root.addChild(this.square);
  }

  /** Fits the logo's square into a box of `width`×`height` reference pixels. */
  resize(width: number, height: number): void {
    const scale = Math.max(0, Math.min(width, height) / SIZE);
    this.square.scale.set(scale);
    this.square.position.set((width - SIZE * scale) / 2, (height - SIZE * scale) / 2);
  }

  /** Keeps the texts sharp at the square's scale too. */
  override layout(frame: FrameLayout): void {
    super.layout({ ...frame, resolution: frame.resolution * Math.max(1, this.square.scale.x) });
  }

  update(_state: Readonly<HudState>): void {}
}
