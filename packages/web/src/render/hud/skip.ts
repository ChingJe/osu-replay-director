/** The skip button in the bottom right corner, shown while the intro can be skipped. */

import { Container, Sprite, Texture } from 'pixi.js';
import { frameDuration, frameIndex } from '../animation.ts';
import type { HudState } from '../types.ts';
import { skinFrameSize } from './element.ts';
import type { FrameLayout, HudElement, HudSkin, SkinBox } from './element.ts';
import type { Layout } from '../layout.ts';

export class SkipButton implements HudElement {
  readonly display = new Container();
  private readonly sprite: Sprite;
  private readonly frames: readonly Texture[];
  private readonly frameDuration: number;

  constructor({ textures, ini }: HudSkin) {
    this.frames = textures.animation('play-skip');
    this.frameDuration = frameDuration(this.frames.length, ini.general.animationFramerate);
    this.sprite = new Sprite(this.frames[0] ?? Texture.EMPTY);
    this.sprite.anchor.set(1, 1);
    this.sprite.visible = false;
    this.display.addChild(this.sprite);
  }

  layout({ frame }: FrameLayout): void {
    this.display.scale.set(frame.skinScale);
    const size = skinFrameSize(frame);
    this.sprite.position.set(size.width, size.height);
  }

  /** The button in the bottom right corner, which stays put. */
  naturalBox(frame: Layout): SkinBox {
    const size = skinFrameSize(frame);
    const width = this.frames[0]?.width ?? 0;
    const height = this.frames[0]?.height ?? 0;
    return { x: size.width - width, y: size.height - height, width, height, alignX: 1, alignY: 1 };
  }

  update(state: Readonly<HudState>, time: number): void {
    const sprite = this.sprite;
    sprite.visible = state.showSkip && this.frames.length > 0;
    if (sprite.visible && this.frames.length > 1) {
      sprite.texture = this.frames[frameIndex(time, this.frames.length, this.frameDuration, true)]!;
    }
  }

  setVisible(visible: boolean): void {
    this.display.visible = visible;
  }

  destroy(): void {
    this.display.destroy({ children: true });
  }
}
