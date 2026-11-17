/**
 * The skin's key overlay, as stable draws it with a skin's `inputoverlay-*` images: the
 * background turned on its side at the right edge of the frame, and four keys over it (K1, K2,
 * M1, M2, top to bottom), each `inputoverlay-key` with the key's name, then its count, written
 * on it: the name in the application's font, the count in the skin's `scoreentry` digits, both in the
 * skin's `InputOverlayText` colour. A held key is tinted (yellow for the keyboard, pink for the mouse) and shrinks.
 *
 * The overlay has the play's two keys (left and right, `HudState.keys`): they are K1 and K2 or
 * M1 and M2 by their labels, and the other pair is the mouse buttons clicked in a play on the
 * keyboard (`HudState.keys.other`). Not shown by default (the
 * application's own key overlay is), and not at all when the skin has no key image.
 *
 * The arrangement follows osu!lazer's `LegacyKeyCounterDisplay` and `LegacyKeyCounter`
 * (Copyright (c) ppy Pty Ltd <contact@ppy.sh>, MIT Licence; see THIRD_PARTY_NOTICES.md): the
 * background is rotated a quarter turn and widened 1.05 times, the keys are a column 24 / 4 *
 * 1.05 pixels in from its edge, and a held key shrinks to 0.75.
 */

import { Container, Sprite, Texture } from 'pixi.js';
import type { Text } from 'pixi.js';
import { rgbToTint } from '../context.ts';
import { SpriteText } from '../sprite-text.ts';
import type { HudState } from '../types.ts';
import { skinFrameSize } from './element.ts';
import type { FrameLayout, HudElement, HudSkin, SkinBox } from './element.ts';
import type { Layout } from '../layout.ts';
import { widgetText } from './widget.ts';

/** The keys, top to bottom. */
export const SKIN_KEY_NAMES = ['K1', 'K2', 'M1', 'M2'] as const;

/** The tint of a held key: keyboard keys yellow, mouse buttons pink. */
export const SKIN_KEY_COLOURS = { keyboard: 0xffde00, mouse: 0xf8009e } as const;

/** Where the overlay's top is, in skin pixels from the top of the frame. */
const OVERLAY_TOP = 300;
/** The background's widening (along the frame's height once rotated). */
const BACKGROUND_STRETCH = 1.05;
/** The keys' column: in from the right edge, and the distance between their centres. */
const KEY_COLUMN = { inset: (24 / 4) * BACKGROUND_STRETCH, pitch: 47 } as const;
/** A held key's size. */
const HELD_SCALE = 0.75;
/** The size of the text on a key, in skin pixels. */
const KEY_TEXT_SIZE = 14;
/** The overlap of the `scoreentry` digits; lazer fixes it, whatever the skin says. */
const COUNT_OVERLAP = 1;

/**
 * What each of the four keys shows: whether it is held, and its text (its name until it was
 * first pressed, then its count, 0 when none of its presses was counted). The play's two keys are
 * the keyboard's or the mouse's by their labels; the other pair is the other kind.
 */
export function skinKeyStates(
  keys: HudState['keys'],
): readonly { readonly held: boolean; readonly text: string }[] {
  const mouse = keys.labels[0].startsWith('M');
  return SKIN_KEY_NAMES.map((name, index) => {
    const pair = index >= 2 === mouse ? keys : keys.other;
    const key = (index % 2) as 0 | 1;
    return { held: pair.down[key], text: pair.pressed[key] ? String(pair.counts[key]) : name };
  });
}

interface KeyView {
  readonly box: Container;
  readonly sprite: Sprite;
  /** The key's name, shown until its first press. */
  readonly name: Text;
  /** The press count, shown from then on. */
  readonly count: SpriteText;
}

export class SkinKeyOverlay implements HudElement {
  readonly display = new Container();
  /** Everything drawn; empty and hidden when the skin has no key image. */
  private readonly root = new Container();
  private readonly background: Sprite | null;
  private readonly keys: readonly KeyView[];
  private readonly drawn: boolean;
  private readonly keyWidth: number;

  constructor({ textures, ini }: HudSkin) {
    const textColour = rgbToTint(ini.colours.inputOverlayText);
    const background = textures.image('inputoverlay-background');
    const key = textures.image('inputoverlay-key');
    this.drawn = key !== null;
    this.keyWidth = key?.width ?? 0;
    this.background = background === null ? null : new Sprite(background);
    if (this.background !== null) {
      // A quarter turn clockwise about its top left corner lays the image down from there, its
      // top edge on the right; the corner goes at the frame's right edge.
      this.background.rotation = Math.PI / 2;
      this.background.scale.set(BACKGROUND_STRETCH, 1);
      this.root.addChild(this.background);
    }
    this.keys = SKIN_KEY_NAMES.map((name) => {
      const box = new Container();
      const sprite = new Sprite(key ?? Texture.EMPTY);
      sprite.anchor.set(0.5);
      const label = widgetText({
        size: KEY_TEXT_SIZE,
        weight: '400',
        fill: textColour,
        shadow: false,
        anchorX: 0.5,
        anchorY: 0.5,
      });
      label.text = name;
      const count = new SpriteText({
        glyphs: textures.font('scoreEntry'),
        overlap: COUNT_OVERLAP,
        originX: 0.5,
        originY: 0.5,
      });
      count.container.tint = textColour;
      count.container.visible = false;
      box.addChild(sprite, label, count.container);
      this.root.addChild(box);
      return { box, sprite, name: label, count };
    });
    this.root.visible = this.drawn;
    this.display.addChild(this.root);
  }

  layout({ frame, resolution }: FrameLayout): void {
    this.display.scale.set(frame.skinScale);
    const { width } = skinFrameSize(frame);
    this.background?.position.set(width, OVERLAY_TOP);
    const x = width - KEY_COLUMN.inset - this.keyWidth / 2;
    this.keys.forEach((view, index) => {
      view.box.position.set(x, OVERLAY_TOP + KEY_COLUMN.pitch * (index + 0.5));
      view.name.resolution = Math.max(1, frame.skinScale * resolution);
    });
  }

  /**
   * The background laid down from the frame's right edge (or the keys' column without one),
   * its top right corner staying put.
   */
  naturalBox(frame: Layout): SkinBox {
    const { width } = skinFrameSize(frame);
    const texture = this.background?.texture ?? null;
    // Turned a quarter: the image's height runs across the frame, its width (stretched) down.
    const across = texture?.height ?? KEY_COLUMN.inset + this.keyWidth;
    const down =
      texture === null
        ? KEY_COLUMN.pitch * SKIN_KEY_NAMES.length
        : texture.width * BACKGROUND_STRETCH;
    return { x: width - across, y: OVERLAY_TOP, width: across, height: down, alignX: 1, alignY: 0 };
  }

  update(state: Readonly<HudState>): void {
    if (!this.drawn) return;
    skinKeyStates(state.keys).forEach(({ held, text }, index) => {
      const view = this.keys[index]!;
      view.box.scale.set(held ? HELD_SCALE : 1);
      view.sprite.tint = held
        ? index < 2
          ? SKIN_KEY_COLOURS.keyboard
          : SKIN_KEY_COLOURS.mouse
        : 0xffffff;
      // A count is all digits, a name never is.
      const counted = /^\d+$/.test(text);
      view.name.visible = !counted;
      view.count.container.visible = counted;
      if (counted) view.count.setText(text);
      else if (view.name.text !== text) view.name.text = text;
      const weight = held ? '700' : '400';
      if (view.name.style.fontWeight !== weight) view.name.style.fontWeight = weight;
    });
  }

  setVisible(visible: boolean): void {
    this.display.visible = visible;
  }

  destroy(): void {
    this.display.destroy({ children: true });
  }
}
