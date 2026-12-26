/**
 * The health bar in the top left corner: the skin's `scorebar-bg`, its
 * `scorebar-colour` fill (cropped to the health) and the marker at the end of
 * the fill, or a built-in bar when the skin shows no health.
 *
 * The positions of the fill and the marker follow osu!lazer's
 * `LegacyHealthDisplay` (Copyright (c) ppy Pty Ltd, MIT Licence; see
 * THIRD_PARTY_NOTICES.md).
 */

import { Container, Sprite, Texture } from 'pixi.js';
import { clamp01 } from '../anim/easing.ts';
import { frameIndex } from '../animation.ts';
import type { SkinTextures } from '../skin-textures.ts';
import type { HudState } from '../types.ts';
import { skinFrameSize } from './element.ts';
import type { FrameLayout, HudElement, HudSkin, SkinBox } from './element.ts';
import type { Layout } from '../layout.ts';

/** Position of `scorebar-colour` relative to `scorebar-bg`: old layout, and new (with `scorebar-marker`). */
const FILL_OFFSET_OLD = { x: 3 * 1.6, y: 10 * 1.6 };
const FILL_OFFSET_NEW = { x: 7.5 * 1.6, y: 7.8 * 1.6 };
/** Health below which `scorebar-ki` becomes `scorebar-kidanger`, and then `scorebar-kidanger2`. */
const KI_DANGER_HEALTH = 0.5;
const KI_DANGER2_HEALTH = 0.25;

/** A skin fill no wider or no taller than this (skin pixels) is a blank placeholder. */
const BLANK_FILL_SIZE = 2;

/**
 * Whether the skin shows no health: it has no `scorebar-colour`, or that
 * image is a blank placeholder (skins hide the bar with a 1x1 image). The
 * built-in bar is drawn then. Decided on the first frame of the fill.
 */
function isBlankFill(frames: readonly Readonly<{ width: number; height: number }>[]): boolean {
  const first = frames[0];
  return !first || first.width <= BLANK_FILL_SIZE || first.height <= BLANK_FILL_SIZE;
}

/** Built-in health bar: position and size in skin pixels, and its colours. */
const BUILT_IN_BAR = { x: 10, y: 10, width: 300, height: 8, padding: 2 };
const BUILT_IN_BACKING_ALPHA = 0.55;
const BUILT_IN_COLOURS = { normal: 0xffffff, danger: 0xffc83c, danger2: 0xff4444 } as const;

/** Colour of the built-in bar: it changes below a half and below a quarter. */
function builtInBarColour(health: number): number {
  if (health < KI_DANGER2_HEALTH) return BUILT_IN_COLOURS.danger2;
  if (health < KI_DANGER_HEALTH) return BUILT_IN_COLOURS.danger;
  return BUILT_IN_COLOURS.normal;
}

/** Which of the three `scorebar-ki` images shows at a health of 0-1. */
function kiElementFor(health: number): 'scorebar-ki' | 'scorebar-kidanger' | 'scorebar-kidanger2' {
  if (health < KI_DANGER2_HEALTH) return 'scorebar-kidanger2';
  if (health < KI_DANGER_HEALTH) return 'scorebar-kidanger';
  return 'scorebar-ki';
}

export class HealthBar implements HudElement {
  /** The skin's background, fill and marker, or the built-in bar. */
  readonly display = new Container();
  private readonly fill: Sprite;
  /** Croppable copies of the `scorebar-colour` frames with their full widths. */
  private readonly fillFrames: Texture[] = [];
  /** Each frame's full width: of its pixels (`frame`), and drawn (`orig`, of a scaled-down one too). */
  private readonly fillWidths: { readonly frame: number; readonly orig: number }[] = [];
  private readonly fillFrameDuration: number;
  private readonly fillOffset: { readonly x: number; readonly y: number };
  /**
   * The marker at the end of the fill: `scorebar-marker` for the new layout,
   * otherwise `scorebar-ki` and its danger versions. Null when the skin has neither.
   */
  private readonly marker: Sprite | null;
  private readonly newStyle: boolean;
  private readonly textures: SkinTextures;
  /**
   * The built-in bar, used instead of the skin's fill and marker when the
   * skin shows no health ({@link isBlankFill}); null otherwise.
   */
  private readonly builtIn: { readonly backing: Sprite; readonly bar: Sprite } | null;
  private builtInWidth = BUILT_IN_BAR.width;
  private shown = -1;
  /** The background's size, skin pixels (0 x 0 without one). */
  private readonly background: { readonly width: number; readonly height: number };

  constructor({ textures }: HudSkin) {
    const root = this.display;
    const background = textures.image('scorebar-bg');
    this.background = { width: background?.width ?? 0, height: background?.height ?? 0 };
    root.addChild(new Sprite(background ?? Texture.EMPTY));

    for (const frame of textures.animation('scorebar-colour')) {
      this.fillFrames.push(
        new Texture({
          source: frame.source,
          frame: frame.frame.clone(),
          orig: frame.orig.clone(),
          dynamic: true,
        }),
      );
      this.fillWidths.push({ frame: frame.frame.width, orig: frame.orig.width });
    }
    this.fillFrameDuration = textures.frameDuration('scorebar-colour');
    this.fill = new Sprite(this.fillFrames[0] ?? Texture.EMPTY);
    this.textures = textures;
    const markerTexture = textures.image('scorebar-marker');
    this.newStyle = markerTexture !== null;
    const offset = this.newStyle ? FILL_OFFSET_NEW : FILL_OFFSET_OLD;
    this.fillOffset = offset;
    this.fill.position.set(offset.x, offset.y);
    root.addChild(this.fill);

    const builtIn = isBlankFill(
      this.fillFrames.map((frame, index) => ({
        width: this.fillWidths[index]!.orig,
        height: frame.height,
      })),
    );
    if (builtIn) {
      this.fill.visible = false;
      const backing = new Sprite(Texture.WHITE);
      backing.tint = 0x000000;
      backing.alpha = BUILT_IN_BACKING_ALPHA;
      const bar = new Sprite(Texture.WHITE);
      root.addChild(backing, bar);
      this.builtIn = { backing, bar };
    } else {
      this.builtIn = null;
    }

    const kiTexture = builtIn ? null : (markerTexture ?? textures.image('scorebar-ki'));
    if (kiTexture) {
      this.marker = new Sprite(kiTexture);
      this.marker.anchor.set(0.5);
      if (this.newStyle) this.marker.blendMode = 'add';
      root.addChild(this.marker);
    } else {
      this.marker = null;
    }
  }

  layout({ frame }: FrameLayout): void {
    this.display.scale.set(frame.skinScale);
    if (!this.builtIn) return;
    // Never more than a third of a narrow frame, so it stays clear of the score.
    const { x, y, height, padding } = BUILT_IN_BAR;
    this.builtInWidth = Math.min(BUILT_IN_BAR.width, skinFrameSize(frame).width / 3);
    this.builtIn.backing.position.set(x - padding, y - padding);
    this.builtIn.backing.width = this.builtInWidth + 2 * padding;
    this.builtIn.backing.height = height + 2 * padding;
    this.builtIn.bar.position.set(x, y);
    this.builtIn.bar.height = height;
    this.shown = -1;
  }

  /**
   * From the top left corner, which stays put: the background and the full fill, or the
   * built-in bar.
   */
  naturalBox(frame: Layout): SkinBox {
    let right = this.background.width;
    let bottom = this.background.height;
    if (this.builtIn) {
      const { x, y, height, padding } = BUILT_IN_BAR;
      const width = Math.min(BUILT_IN_BAR.width, skinFrameSize(frame).width / 3);
      right = Math.max(right, x + width + padding);
      bottom = Math.max(bottom, y + height + padding);
    } else {
      right = Math.max(right, this.fillOffset.x + (this.fillWidths[0]?.orig ?? 0));
      bottom = Math.max(bottom, this.fillOffset.y + (this.fillFrames[0]?.height ?? 0));
    }
    return { x: 0, y: 0, width: right, height: bottom, alignX: 0, alignY: 0 };
  }

  update(state: Readonly<HudState>, time: number): void {
    const health = clamp01(state.health);
    if (this.builtIn) {
      if (health === this.shown) return;
      this.shown = health;
      const bar = this.builtIn.bar;
      bar.visible = health > 0;
      bar.width = this.builtInWidth * health;
      bar.tint = builtInBarColour(health);
      return;
    }
    const count = this.fillFrames.length;
    const index =
      count === 0 ? 0 : frameIndex(Math.max(0, time), count, this.fillFrameDuration, true);
    this.updateMarker(
      health,
      this.fillWidths[index]?.orig ?? 0,
      this.fillFrames[index]?.height ?? 0,
    );
    if (count === 0) return;
    if (health !== this.shown) {
      this.shown = health;
      // Crop every frame so that switching frames needs no further work.
      for (let i = 0; i < count; i++) {
        const texture = this.fillFrames[i]!;
        const widths = this.fillWidths[i]!;
        texture.frame.width = widths.frame * health;
        texture.orig.width = widths.orig * health;
        texture.update();
      }
    }
    this.fill.visible = health > 0;
    this.fill.texture = this.fillFrames[index]!;
  }

  /**
   * The marker sits at the end of the fill: centred on its top edge in the old
   * layout, on its vertical centre in the new one (as in stable).
   */
  private updateMarker(health: number, fillWidth: number, fillHeight: number): void {
    const marker = this.marker;
    if (!marker) return;
    marker.position.set(
      this.fillOffset.x + fillWidth * health,
      this.fillOffset.y + (this.newStyle ? fillHeight / 2 : 0),
    );
    if (!this.newStyle) {
      // A missing danger image keeps the plain marker.
      marker.texture =
        this.textures.image(kiElementFor(health)) ??
        this.textures.image('scorebar-ki') ??
        Texture.EMPTY;
    }
  }

  setVisible(visible: boolean): void {
    this.display.visible = visible;
  }

  destroy(): void {
    this.display.destroy({ children: true });
    // The cropped copies share their sources with the skin textures: destroy the wrappers only.
    for (const texture of this.fillFrames) texture.destroy(false);
    this.fillFrames.length = 0;
  }
}
