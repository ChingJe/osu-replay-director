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

interface Shot {
  readonly cursor: Cursor;
  readonly shakes: ShakeTimes;
}

export class RendererShots {
  /** Holds the cursor of the shot drawn now; the renderer places it in its scene. */
  readonly layer = new Container({ label: 'cursor' });

  private readonly textures: SkinTextures;
  private readonly ini: SkinIni;
  private readonly objectCount: number;
  /** By shot; a renderer that draws some of an export's shots has gaps between them. */
  private readonly made = new Map<ShotIndex, Shot>();
  private current: Shot;

  constructor(textures: SkinTextures, ini: SkinIni, objectCount: number, cursorSize: number) {
    this.textures = textures;
    this.ini = ini;
    this.objectCount = objectCount;
    this.current = this.make(0, cursorSize);
    this.layer.addChild(this.current.cursor.container);
  }

  private make(shot: ShotIndex, cursorSize: number): Shot {
    const made = {
      cursor: new Cursor(this.textures, this.ini, cursorSize),
      shakes: new ShakeTimes(this.objectCount),
    };
    this.made.set(shot, made);
    return made;
  }

  /** Draws shot `shot` from now on: its cursor and its shakes, made on first use. */
  use(shot: ShotIndex): void {
    this.current = this.made.get(shot) ?? this.make(shot, this.current.cursor.size);
    const { container } = this.current.cursor;
    if (this.layer.children[0] !== container) {
      this.layer.removeChildren();
      this.layer.addChild(container);
    }
  }

  /** The cursor of the shot drawn now. */
  get cursor(): Cursor {
    return this.current.cursor;
  }

  /** The shakes of the shot drawn now. */
  get shakes(): ShakeTimes {
    return this.current.shakes;
  }

  /** Forgets the cursor trail and the shakes of `shot`, leaving the other shot's. */
  reset(shot: ShotIndex): void {
    this.made.get(shot)?.cursor.reset();
    this.made.get(shot)?.shakes.reset();
  }

  /** Forgets the cursor trails and the shakes of every shot. */
  resetAll(): void {
    for (const { cursor, shakes } of this.made.values()) {
      cursor.reset();
      shakes.reset();
    }
  }

  /** Changes the size every shot's cursor is drawn at. */
  setCursorSize(size: number): void {
    for (const { cursor } of this.made.values()) cursor.setSize(size);
  }

  /** Releases the cursors; the layer goes with the renderer's scene. */
  destroy(): void {
    for (const { cursor } of this.made.values()) cursor.destroy();
  }
}
