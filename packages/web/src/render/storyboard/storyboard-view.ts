/**
 * Draws a part of a storyboard: the sprites and animations of the layers behind the objects
 * (Background, Pass, Foreground and the numbered ones) or of the one in front of them (Overlay) at
 * a time, as osu!lazer shows them (MIT license; see THIRD_PARTY_NOTICES.md). Everything that shows is
 * found from the time alone (`createSampler` of core), so a frame jumped to is the frame played
 * to. The storyboard lives in a plane 640 x 480 units high, put in the frame by its height; a
 * widescreen storyboard shows the 854 x 480 around it, the others are cut to 640 x 480.
 */

import { Container, Graphics, Sprite } from 'pixi.js';
import type { Texture } from 'pixi.js';
import {
  LivingIndex,
  animationFramePath,
  clampUnit,
  createSpriteState,
  drawnPartOf,
  layerShown,
  spriteStateAt,
} from '@ord/core';
import type { Storyboard, StoryboardObject, StoryboardPart, TriggerSchedule } from '@ord/core';

/** Where the pictures come from: null for one that is missing or not loaded yet. */
export interface StoryboardPictures {
  texture(path: string): Texture | null;
}

/** What a frame shows of the plane: the wide frame, or the 4:3 part of it. */
export type StoryboardFrame = 'wide' | 'narrow';

/** The plane's units across: the narrow frame, and the part of the wide frame left and right of it. */
const PLANE_WIDTH = 640;
const PLANE_HEIGHT = 480;
const WIDE_MARGIN = (PLANE_HEIGHT * (16 / 9) - PLANE_WIDTH) / 2;

interface DrawnLayer {
  /** The storyboard layer's name. */
  readonly name: string;
  readonly container: Container;
  readonly index: LivingIndex;
  readonly alive: StoryboardObject[];
}

// osu!lazer does not limit the colours of a storyboard (`LegacyStoryboardDecoder`): what it draws
// stops at black and white. A tint cannot go past white, so it stops here.
const tintByte = (value: number): number => Math.round(clampUnit(value) * 255);

export class StoryboardView {
  /** The storyboard in the frame's pixels, from the frame's top left; the caller puts it on its stage. */
  readonly display = new Container();
  private readonly plane = new Container();
  private readonly cut = new Graphics();
  private readonly layers: DrawnLayer[];
  private readonly sprites = new Map<number, Sprite>();
  private readonly pictures: StoryboardPictures;
  private readonly state = createSpriteState();
  private readonly found: StoryboardObject[] = [];
  /** How many sprites the last frame drew, for the measurements. */
  drawn = 0;

  /** The view of the layers of `part`, drawn from the back one. */
  constructor(storyboard: Storyboard, pictures: StoryboardPictures, part: StoryboardPart) {
    this.pictures = pictures;
    this.display.addChild(this.plane, this.cut);
    this.layers = storyboard.drawOrder
      .filter((layer) => drawnPartOf(layer.name) === part)
      .map((layer) => {
        const objects = layer.elements.filter(
          (element): element is StoryboardObject => element.kind !== 'sample' && element.drawable,
        );
        const container = new Container();
        this.plane.addChild(container);
        return { name: layer.name, container, index: new LivingIndex(objects), alive: [] };
      });
  }

  /**
   * Adds to `into` the pictures of what is drawn at `time` in the play's state `passing` (before
   * the picture's size says whether it is in view), with the commands of the trigger groups that
   * `triggers` says fired.
   */
  picturesAt(time: number, into: Set<string>, passing = true, triggers?: TriggerSchedule): void {
    for (const layer of this.layers) {
      if (!layerShown(layer.name, passing)) continue;
      layer.index.at(time, this.found);
      for (const object of this.found) {
        const state = spriteStateAt(object, time, this.state, triggers);
        if (!state.present) continue;
        into.add(
          object.kind === 'animation' ? animationFramePath(object.path, state.frame) : object.path,
        );
      }
    }
  }

  /**
   * Draws the storyboard at `time` (ms of the beatmap) in a frame of `width` x `height` pixels.
   * `dim` (0 to 1) multiplies the colours down to black. `passing`: the play's state, which
   * decides whether the Pass or the Fail layer is shown. `triggers`: when the trigger groups of
   * the objects fire in the play.
   */
  update(
    time: number,
    frame: { readonly width: number; readonly height: number },
    shown: StoryboardFrame,
    dim: number,
    passing = true,
    triggers?: TriggerSchedule,
  ): void {
    const scale = frame.height / PLANE_HEIGHT;
    this.plane.scale.set(scale);
    this.plane.position.set((frame.width - PLANE_WIDTH * scale) / 2, 0);
    // What lies outside the frame's part of the plane cannot be seen, whatever the mask does.
    const left = shown === 'wide' ? -WIDE_MARGIN : 0;
    const right = shown === 'wide' ? PLANE_WIDTH + WIDE_MARGIN : PLANE_WIDTH;
    this.cutTo(frame, shown, scale);
    const brightness = Math.max(0, 1 - dim);
    this.drawn = 0;
    for (const layer of this.layers) {
      // A layer not shown in the play's state (Pass while failing, Fail while passing) draws nothing.
      if (!layerShown(layer.name, passing)) {
        layer.container.removeChildren();
        continue;
      }
      layer.index.at(time, layer.alive);
      const sprites: Sprite[] = [];
      for (const object of layer.alive) {
        const sprite = this.draw(object, time, brightness, left, right, triggers);
        if (sprite !== null) sprites.push(sprite);
      }
      layer.container.removeChildren();
      if (sprites.length > 0) layer.container.addChild(...sprites);
      this.drawn += sprites.length;
    }
  }

  private cutTo(frame: { width: number; height: number }, shown: StoryboardFrame, scale: number) {
    this.cut.clear();
    if (shown === 'wide') {
      this.plane.mask = null;
      return;
    }
    const width = PLANE_WIDTH * scale;
    this.cut.rect((frame.width - width) / 2, 0, width, frame.height).fill(0xffffff);
    this.plane.mask = this.cut;
  }

  /** The sprite of `object` laid out for `time`, or null when nothing of it can be seen. */
  private draw(
    object: StoryboardObject,
    time: number,
    brightness: number,
    left: number,
    right: number,
    triggers: TriggerSchedule | undefined,
  ): Sprite | null {
    const state = spriteStateAt(object, time, this.state, triggers);
    if (!state.present) return null;
    const path =
      object.kind === 'animation' ? animationFramePath(object.path, state.frame) : object.path;
    const texture = this.pictures.texture(path);
    if (texture === null) return null;
    // The farthest the picture reaches from its position, to leave out what lies outside.
    const reachX =
      Math.max(state.originX, 1 - state.originX) * texture.width * Math.abs(state.scaleX);
    const reachY =
      Math.max(state.originY, 1 - state.originY) * texture.height * Math.abs(state.scaleY);
    const reach = Math.hypot(reachX, reachY);
    if (
      state.x + reach < left ||
      state.x - reach > right ||
      state.y + reach < 0 ||
      state.y - reach > PLANE_HEIGHT
    ) {
      return null;
    }
    let sprite = this.sprites.get(object.order);
    if (sprite === undefined) {
      sprite = new Sprite(texture);
      this.sprites.set(object.order, sprite);
    }
    sprite.texture = texture;
    sprite.anchor.set(state.originX, state.originY);
    sprite.position.set(state.x, state.y);
    sprite.scale.set(state.scaleX, state.scaleY);
    sprite.rotation = (state.rotation * Math.PI) / 180;
    sprite.alpha = state.alpha;
    sprite.tint =
      (tintByte(state.red * brightness) << 16) |
      (tintByte(state.green * brightness) << 8) |
      tintByte(state.blue * brightness);
    sprite.blendMode = state.additive ? 'add' : 'normal';
    return sprite;
  }

  destroy(): void {
    this.display.destroy({ children: true });
    // Sprites the last frame did not draw are not children any more.
    for (const sprite of this.sprites.values()) if (!sprite.destroyed) sprite.destroy();
    this.sprites.clear();
  }
}
