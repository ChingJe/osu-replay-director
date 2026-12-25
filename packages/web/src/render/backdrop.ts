import { Container, Graphics, Matrix } from 'pixi.js';
import type { Texture } from 'pixi.js';
import { referenceFrameOf, referenceScale } from '@ord/core';
import type { PictureShift, Placement } from '@ord/core/edit';
import { croppedBox, placementMap } from '../geometry/affine.ts';
import { centreOf } from '../geometry/layer-place.ts';
import { BackgroundView } from './background-view.ts';
import type { BackgroundFrame } from './background-view.ts';
import type { DissolveSide, TrackStack } from './track-stack.ts';

export interface BackgroundShown {
  readonly track: number;
  readonly placement: Readonly<Placement>;
  readonly opacity: number;
  readonly side?: DissolveSide;
  readonly dim: number;
  /** Pixels of the reference frame. */
  readonly blur: number;
  readonly follow?: PictureShift | undefined;
  /** What is drawn when the beatmap has no picture; null: nothing. */
  readonly colour: string | null;
}

/** A dip to black: over what is on its track and below. */
export interface CoverShown {
  readonly track: number;
  readonly black: number;
}

/** Between the tracks: a dip lies over its own track and under the next. */
const OVER_TRACK = 0.5;

type PixelBox = NonNullable<ReturnType<typeof croppedBox>>;

const sameBox = (a: PixelBox | null, b: PixelBox | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height);

class BackgroundSlot {
  track: number | null = null;
  readonly display: Container;
  private readonly view: BackgroundView | null;
  private readonly solid = new Graphics();
  private readonly mask = new Graphics();
  private readonly map = new Matrix();
  private colour: string | null = null;
  private box: PixelBox | null = null;

  constructor(texture: Texture | null) {
    this.view = texture === null ? null : new BackgroundView(texture);
    this.display = this.view?.display ?? new Container({ label: 'background' });
    if (this.view === null) this.display.addChild(this.solid);
  }

  show(shown: BackgroundShown, frame: BackgroundFrame, canvasScale: number): void {
    const reference = referenceFrameOf(frame);
    const perReference = referenceScale(frame);
    const { placement, dim, blur, follow, colour } = shown;
    this.view?.update(frame, { dim, blur: blur * perReference, follow }, canvasScale);
    if (this.view === null && colour !== this.colour) {
      this.colour = colour;
      this.solid.clear();
      if (colour !== null) this.solid.rect(0, 0, frame.width, frame.height).fill(colour);
    }
    const { a, b, c, d, tx, ty } = placementMap(placement, centreOf(reference), perReference);
    this.display.setFromMatrix(this.map.set(a, b, c, d, tx, ty));
    this.display.alpha = shown.opacity;
    this.crop(croppedBox(reference, placement.crop, perReference));
  }

  private crop(box: PixelBox | null): void {
    if (sameBox(box, this.box)) return;
    this.box = box;
    if (box === null) {
      if (this.mask.parent !== null) {
        this.display.mask = null;
        this.display.removeChild(this.mask);
      }
      return;
    }
    const { x, y, width, height } = box;
    this.mask.clear().rect(x, y, Math.max(0, width), Math.max(0, height)).fill(0xffffff);
    if (this.mask.parent !== null) return;
    this.display.addChild(this.mask);
    this.display.mask = this.mask;
  }

  destroy(): void {
    this.crop(null);
    this.mask.destroy();
    if (this.view === null) this.display.destroy({ children: true });
    else this.view.destroy();
  }
}

export class Backdrop {
  private readonly stack: TrackStack;
  private readonly texture: Texture | null;
  private readonly backgrounds: BackgroundSlot[] = [];
  private readonly covers: { readonly display: Graphics; track: number | null }[] = [];

  /** `texture` is the beatmap's picture, borrowed: whoever loaded it destroys it. */
  constructor(stack: TrackStack, texture: Texture | null) {
    this.stack = stack;
    this.texture = texture;
  }

  /** `backgrounds` back to front; `canvasScale`: pixels of the canvas in one of `frame`. */
  show(
    backgrounds: readonly BackgroundShown[],
    covers: readonly CoverShown[],
    frame: BackgroundFrame,
    canvasScale: number,
  ): void {
    while (this.backgrounds.length < backgrounds.length) {
      this.backgrounds.push(new BackgroundSlot(this.texture));
    }
    while (this.covers.length < covers.length) {
      const display = new Graphics({ label: 'cover' });
      display.rect(0, 0, frame.width, frame.height).fill(0x000000);
      this.covers.push({ display, track: null });
    }
    this.place(this.backgrounds, backgrounds);
    this.place(this.covers, covers, OVER_TRACK);
    this.backgrounds.forEach((slot, i) => {
      const shown = backgrounds[i];
      this.stack.dissolve(slot.display, shown?.side ?? null);
      if (shown !== undefined) slot.show(shown, frame, canvasScale);
    });
    covers.forEach(({ black }, i) => {
      this.covers[i]!.display.alpha = Math.min(1, black);
    });
  }

  /** Puts all of `slots` in again when one moved, so that those of one track keep their order. */
  private place(
    slots: readonly { readonly display: Container; track: number | null }[],
    shown: readonly { readonly track: number }[],
    over = 0,
  ): void {
    const moved = shown.some(({ track }, i) => slots[i]!.track !== track);
    slots.forEach((slot, i) => {
      const next = shown[i];
      slot.display.visible = next !== undefined;
      slot.track = next?.track ?? null;
      if (next !== undefined && moved) this.stack.add(slot.display, next.track + over);
    });
  }

  destroy(): void {
    for (const slot of this.backgrounds) slot.destroy();
    for (const { display } of this.covers) display.destroy();
  }
}
