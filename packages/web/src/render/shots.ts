/**
 * What the renderer keeps per shot: the cursor with its trail, and when each object was last
 * told to shake. The player draws one shot. An export draws several at once (a dissolve's two
 * sides, a picture in picture), and each keeps its own trail and shakes so that none disturbs
 * another; the others' are made on first use.
 */

import { Container } from 'pixi.js';
import type { SkinIni } from '@ord/core';
import { Cursor } from './cursor.ts';
import { ShakeTimes } from './shakes.ts';
import type { SkinTextures } from './skin-textures.ts';

/** A shot: 0 for the player's; an export has one for each play it draws at once. */
export type ShotIndex = number;

export class RendererShots {
  /** Holds the cursor of the shot drawn now; the renderer places it in its scene. */
  readonly layer = new Container({ label: 'cursor' });

  private readonly textures: SkinTextures;
  private readonly ini: SkinIni;
  private readonly objectCount: number;
  private readonly cursors: Cursor[];
  private readonly shakeTimes: ShakeTimes[];
  private current: ShotIndex = 0;

  constructor(textures: SkinTextures, ini: SkinIni, objectCount: number, cursorSize: number) {
    this.textures = textures;
    this.ini = ini;
    this.objectCount = objectCount;
    this.cursors = [new Cursor(textures, ini, cursorSize)];
    this.shakeTimes = [new ShakeTimes(objectCount)];
    this.layer.addChild(this.cursors[0]!.container);
  }

  /** Draws shot `shot` from now on: its cursor and its shakes, made on first use. */
  use(shot: ShotIndex): void {
    if (!this.cursors[shot]) {
      this.cursors[shot] = new Cursor(this.textures, this.ini, this.cursors[0]!.size);
      this.shakeTimes[shot] = new ShakeTimes(this.objectCount);
    }
    this.current = shot;
    const container = this.cursors[shot]!.container;
    if (this.layer.children[0] !== container) {
      this.layer.removeChildren();
      this.layer.addChild(container);
    }
  }

  /** The cursor of the shot drawn now. */
  get cursor(): Cursor {
    return this.cursors[this.current]!;
  }

  /** The shakes of the shot drawn now. */
  get shakes(): ShakeTimes {
    return this.shakeTimes[this.current]!;
  }

  /** Forgets the cursor trail and the shakes of `shot`, leaving the other shot's. */
  reset(shot: ShotIndex): void {
    this.cursors[shot]?.reset();
    this.shakeTimes[shot]?.reset();
  }

  /** Forgets the cursor trails and the shakes of every shot. */
  resetAll(): void {
    for (const shakes of this.shakeTimes) shakes.reset();
    for (const cursor of this.cursors) cursor.reset();
  }

  /** Changes the size every shot's cursor is drawn at. */
  setCursorSize(size: number): void {
    for (const cursor of this.cursors) cursor.setSize(size);
  }

  /** Releases the cursors; the layer goes with the renderer's scene. */
  destroy(): void {
    for (const cursor of this.cursors) cursor.destroy();
  }
}
