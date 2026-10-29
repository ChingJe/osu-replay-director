/**
 * Text drawn with the sprites of a skin font.
 *
 * Fixed-width digits follow osu!lazer's legacy sprite text
 * (`FixedWidthReferenceCharacter`) (Copyright (c) ppy Pty Ltd, MIT Licence;
 * see THIRD_PARTY_NOTICES.md).
 */

import { Container, Sprite, Texture } from 'pixi.js';
import { layoutGlyphs } from './font-layout.ts';
import type { GlyphMap } from './skin-textures.ts';

/** The glyph whose width every digit gets with `fixedWidthDigits` (lazer's `FixedWidthReferenceCharacter`). */
const FIXED_WIDTH_REFERENCE = '5';

export interface SpriteTextOptions {
  glyphs: GlyphMap;
  /** The font's `*Overlap` from `skin.ini`, in skin pixels. */
  overlap: number;
  /** Horizontal origin: 0 = left edge, 0.5 = centre, 1 = right edge. */
  originX: number;
  /** Vertical origin: 0 = top, 0.5 = centre, 1 = bottom. */
  originY: number;
  /**
   * Give all digits the width of the `5` glyph (as lazer's legacy text does;
   * the widest digit when the font has no `5`) so that a changing number
   * does not jitter (score, accuracy). Punctuation keeps its own width.
   */
  fixedWidthDigits?: boolean;
}

/** Height of `text` in skin pixels: that of its tallest glyph (0 when it has none). */
export function textHeight(glyphs: GlyphMap, text: string): number {
  let height = 0;
  for (let i = 0; i < text.length; i++) {
    const texture = glyphs.get(text[i]!);
    if (texture && texture.height > height) height = texture.height;
  }
  return height;
}

/** The size of `text` laid out as a {@link SpriteText} with `options` would lay it out. */
export function spriteTextSize(
  options: SpriteTextOptions,
  text: string,
): { readonly width: number; readonly height: number } {
  const measured = new SpriteText(options);
  measured.setText(text);
  const size = { width: measured.width, height: measured.height };
  measured.container.destroy({ children: true });
  return size;
}

/**
 * A line of glyph sprites. The container's own position, scale and alpha are
 * free for the owner to use; glyphs are laid out around the origin in skin
 * pixels. Sprites are reused, and nothing happens when the text is unchanged.
 */
export class SpriteText {
  readonly container = new Container();
  /** Size of the current text in skin pixels. */
  width = 0;
  height = 0;

  private readonly glyphs: GlyphMap;
  private readonly overlap: number;
  private readonly originX: number;
  private readonly originY: number;
  private readonly fixedWidth: number;
  private readonly sprites: Sprite[] = [];
  private readonly widths: number[] = [];
  private readonly fixed: boolean[] = [];
  private readonly xs: number[] = [];
  private text = '';

  constructor(options: SpriteTextOptions) {
    this.glyphs = options.glyphs;
    this.overlap = options.overlap;
    this.originX = options.originX;
    this.originY = options.originY;
    let width = 0;
    if (options.fixedWidthDigits) {
      width = this.glyphs.get(FIXED_WIDTH_REFERENCE)?.width ?? 0;
      if (width === 0) {
        for (const [char, texture] of this.glyphs) {
          if (char >= '0' && char <= '9') width = Math.max(width, texture.width);
        }
      }
    }
    this.fixedWidth = width;
  }

  setText(text: string): void {
    if (text === this.text) return;
    this.text = text;

    const count = text.length;
    for (let i = 0; i < count; i++) {
      const char = text[i]!;
      this.widths[i] = this.glyphs.get(char)?.width ?? 0;
      this.fixed[i] = char >= '0' && char <= '9';
    }
    const height = textHeight(this.glyphs, text);
    const width = layoutGlyphs(
      this.widths,
      count,
      this.overlap,
      this.xs,
      this.fixedWidth,
      this.fixed,
    );
    this.width = width;
    this.height = height;

    while (this.sprites.length < count) {
      const sprite = new Sprite();
      this.sprites.push(sprite);
      this.container.addChild(sprite);
    }
    const left = -width * this.originX;
    const top = -height * this.originY;
    for (let i = 0; i < this.sprites.length; i++) {
      const sprite = this.sprites[i]!;
      const texture = i < count ? this.glyphs.get(text[i]!) : undefined;
      if (!texture) {
        sprite.visible = false;
        sprite.texture = Texture.EMPTY;
        continue;
      }
      sprite.visible = true;
      sprite.texture = texture;
      sprite.position.set(left + this.xs[i]!, top + (height - texture.height) * this.originY);
    }
  }
}
