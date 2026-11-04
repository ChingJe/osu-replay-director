/**
 * Cursor and cursor trail (skin.ini `CursorCentre`, `CursorExpand`,
 * `CursorRotate`, `CursorTrailRotate`).
 *
 * Unlike everything else the renderer draws, the cursor is animated on the
 * wall clock rather than beatmap time: it keeps moving while the map is
 * paused, and its trail is a record of real pointer motion.
 *
 * Two trail styles exist in stable, chosen by the skin:
 * - without `cursormiddle`: a new trail sprite 60 times a second (also while
 *   the cursor rests, so the trail image stays under it), fading in 150 ms;
 * - with `cursormiddle`: a dense additive trail with a sprite every
 *   `width / 2.5` pixels of movement, fading in 500 ms.
 */

import { Container, Sprite, Texture } from 'pixi.js';
import { automaticCursorScale } from '@ord/core';
import type { SkinIni } from '@ord/core';
import type { Layout } from './layout.ts';
import { SKIN_TO_VIRTUAL, osuToScreenX, osuToScreenY } from './layout.ts';
import type { SkinTextures } from './skin-textures.ts';
import type { CursorState } from './types.ts';

const DISJOINT_INTERVAL = 1000 / 60;
const DISJOINT_FADE = 150;
const SMOOTH_FADE = 500;
const SMOOTH_SPACING_DIVISOR = 2.5;
/** Upper bound of live trail sprites; older parts are recycled first. */
const MAX_PARTS_DISJOINT = 16;
const MAX_PARTS_SMOOTH = 512;
const EXPAND_SCALE = 1.3;
/** How long (ms) the cursor takes to grow when a key is pressed and to shrink back. */
const EXPAND_TIME = 100;
/** One full turn of a rotating cursor, in ms. */
const ROTATION_PERIOD = 10000;

/**
 * The scale the cursor, its middle and its trail are drawn at: the skin's
 * scale for the playfield (which a layout may make larger or smaller than the
 * frame's) times the cursor size option. The spacing of the
 * dense trail grows with it, as it is measured in trail images. A size that
 * is not a positive number counts as 1.
 */
function cursorDrawScale(skinScale: number, size: number): number {
  return skinScale * (Number.isFinite(size) && size > 0 ? size : 1);
}

/**
 * The cursor size option with osu!'s automatic cursor size applied when it is on: the option
 * times `automaticCursorScale` of the circle size the mods (and any difficulty overrides) leave.
 */
export function cursorSizeFor(size: number, automatic: boolean, circleSize: number): number {
  return automatic ? size * automaticCursorScale(circleSize) : size;
}

export class Cursor {
  readonly container = new Container();
  private readonly trailLayer = new Container();
  private readonly cursor: Sprite;
  private readonly middle: Sprite | null;
  private readonly trailTexture: Texture | null;
  private readonly smooth: boolean;
  private readonly fade: number;
  private readonly rotate: boolean;
  private readonly rotateTrail: boolean;
  private readonly expand: boolean;
  /** The cursor size option: cursor, middle and trail alike. */
  private cursorSize: number;

  /** Ring buffer of trail parts in screen pixels with their wall-clock birth times. */
  private readonly parts: Sprite[] = [];
  private readonly partX: Float32Array;
  private readonly partY: Float32Array;
  private readonly partTime: Float64Array;
  private nextPart = 0;

  private lastX = Number.NaN;
  private lastY = Number.NaN;
  private lastPartTime = Number.NEGATIVE_INFINITY;
  private lastUpdate = Number.NaN;
  private expandScale = 1;

  /** @param size Size relative to the skin's, see {@link cursorDrawScale}. */
  constructor(textures: SkinTextures, ini: SkinIni, size = 1) {
    const general = ini.general;
    this.cursorSize = size;
    this.rotate = general.cursorRotate;
    this.rotateTrail = general.cursorRotate && general.cursorTrailRotate;
    this.expand = general.cursorExpand;

    const middleTexture = textures.image('cursormiddle');
    this.trailTexture = textures.image('cursortrail');
    this.smooth = middleTexture !== null;
    this.fade = this.smooth ? SMOOTH_FADE : DISJOINT_FADE;
    const capacity = this.smooth ? MAX_PARTS_SMOOTH : MAX_PARTS_DISJOINT;
    this.partX = new Float32Array(capacity);
    this.partY = new Float32Array(capacity);
    this.partTime = new Float64Array(capacity).fill(Number.NEGATIVE_INFINITY);
    if (this.trailTexture) {
      for (let i = 0; i < capacity; i++) {
        const part = new Sprite(this.trailTexture);
        // Like the cursor itself: top left when the skin does not centre it.
        part.anchor.set(general.cursorCentre ? 0.5 : 0);
        part.visible = false;
        if (this.smooth) part.blendMode = 'add';
        this.parts.push(part);
        this.trailLayer.addChild(part);
      }
    }

    const anchor = general.cursorCentre ? 0.5 : 0;
    this.cursor = new Sprite(textures.image('cursor') ?? Texture.EMPTY);
    this.cursor.anchor.set(anchor);
    this.middle = middleTexture ? new Sprite(middleTexture) : null;
    this.middle?.anchor.set(anchor);

    this.container.addChild(this.trailLayer, this.cursor);
    if (this.middle) this.container.addChild(this.middle);
    this.container.visible = false;
  }

  private addPart(x: number, y: number, now: number): void {
    if (this.parts.length === 0) return;
    const index = this.nextPart;
    this.partX[index] = x;
    this.partY[index] = y;
    this.partTime[index] = now;
    this.nextPart = (index + 1) % this.parts.length;
  }

  /** Forgets the trail, e.g. when the cursor reappears somewhere else. */
  private clearTrail(): void {
    this.partTime.fill(Number.NEGATIVE_INFINITY);
    this.lastPartTime = Number.NEGATIVE_INFINITY;
  }

  /** Changes the cursor size option (see {@link cursorDrawScale}); the next frame uses it. */
  setSize(size: number): void {
    this.cursorSize = size;
  }

  /** The cursor size option. */
  get size(): number {
    return this.cursorSize;
  }

  /**
   * Forgets the trail and the motion so far: the play starts over elsewhere, and the trail must
   * not streak across from where it was.
   */
  reset(): void {
    this.clearTrail();
    // The ring starts at its first part again, so the trail's sprites overlap in the same order
    // (and blend to the same pixels) whatever was drawn before the start.
    this.nextPart = 0;
    this.lastX = Number.NaN;
    this.lastY = Number.NaN;
    this.lastUpdate = Number.NaN;
    this.expandScale = 1;
  }

  /**
   * @param now Wall-clock time in ms (`performance.now()`, or the export's video time).
   */
  update(cursor: CursorState | null, layout: Layout, now: number): void {
    if (cursor === null) {
      this.container.visible = false;
      this.lastX = Number.NaN;
      this.clearTrail();
      return;
    }
    this.container.visible = true;
    const x = osuToScreenX(layout, cursor.x);
    const y = osuToScreenY(layout, cursor.y);
    const scale = cursorDrawScale(layout.scale * SKIN_TO_VIRTUAL, this.cursorSize);
    const dt = Number.isNaN(this.lastUpdate) ? 0 : Math.max(0, now - this.lastUpdate);
    this.lastUpdate = now;

    // Trail parts.
    if (Number.isNaN(this.lastX)) {
      this.lastX = x;
      this.lastY = y;
    }
    if (this.smooth) {
      const spacing = Math.max(
        1,
        ((this.trailTexture?.width ?? 1) * scale) / SMOOTH_SPACING_DIVISOR,
      );
      const dx = x - this.lastX;
      const dy = y - this.lastY;
      const distance = Math.hypot(dx, dy);
      if (distance >= spacing) {
        const steps = Math.min(this.parts.length, Math.floor(distance / spacing));
        for (let step = 1; step <= steps; step++) {
          const f = (step * spacing) / distance;
          this.addPart(this.lastX + dx * f, this.lastY + dy * f, now);
        }
        const used = (steps * spacing) / distance;
        this.lastX += dx * used;
        this.lastY += dy * used;
      }
    } else {
      if (now - this.lastPartTime >= DISJOINT_INTERVAL) {
        this.addPart(x, y, now);
        this.lastPartTime = now;
      }
      this.lastX = x;
      this.lastY = y;
    }

    const rotation = this.rotate ? ((now % ROTATION_PERIOD) / ROTATION_PERIOD) * 2 * Math.PI : 0;
    for (let i = 0; i < this.parts.length; i++) {
      const part = this.parts[i]!;
      const age = now - this.partTime[i]!;
      part.visible = age < this.fade;
      if (!part.visible) continue;
      part.alpha = 1 - age / this.fade;
      part.position.set(this.partX[i]!, this.partY[i]!);
      part.scale.set(scale);
      if (this.rotateTrail) part.rotation = rotation;
    }

    // Cursor.
    const target = this.expand && cursor.pressed ? EXPAND_SCALE : 1;
    const step = ((EXPAND_SCALE - 1) * dt) / EXPAND_TIME;
    this.expandScale =
      target > this.expandScale
        ? Math.min(target, this.expandScale + step)
        : Math.max(target, this.expandScale - step);
    this.cursor.position.set(x, y);
    this.cursor.scale.set(scale * this.expandScale);
    this.cursor.rotation = rotation;
    if (this.middle) {
      this.middle.position.set(x, y);
      // `cursormiddle` neither rotates nor expands.
      this.middle.scale.set(scale);
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
