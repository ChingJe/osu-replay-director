/**
 * The playbacks an export draws from, by the plan's session key. Each session is its own
 * playback of the play on a manual clock, so every picture in a frame (a dissolve's two sides,
 * a picture in picture) goes forward on its own; a session brought back in time starts over
 * (`prepare`). Whether one carries on is decided by the plan alone: a session that was in the
 * previous frame goes on, any other starts fresh at its first picture, so the same frames come out
 * whether the export started at the first frame or later (see `FrameRenderer.render`).
 */

import type { PlayNumber } from '@ord/core/edit';
import type { PlaybackSession } from '../../playback/session.ts';
import type { ManualMusic } from '../manual-music.ts';
import type { CapturedFrame } from '../shot-capture.ts';

/** One playback of the play, on its own manual clock. */
export interface Shot {
  readonly session: PlaybackSession;
  readonly music: ManualMusic;
  /** What the session drew last. */
  readonly captured: CapturedFrame;
  /** The renderer's shot (cursor trail and shakes) this playback draws with. */
  readonly index: number;
  /** The beatmap time it was last brought to; NaN before its first. */
  time: number;
}

/** What `ShotPool.use` says of the shot it gives. */
export interface UsedShot {
  readonly shot: Shot;
  /** The shot starts over at this picture: it was not in the previous frame. */
  readonly fresh: boolean;
}

export class ShotPool {
  private readonly make: (index: number, play: PlayNumber) => Shot;
  private readonly all: Shot[] = [];
  /** The shots no session has now, by the play they are playbacks of. */
  private readonly free = new Map<PlayNumber, Shot[]>();
  private readonly playOfShot = new Map<Shot, PlayNumber>();
  /** The shots in the frame being drawn, and in the one before, by key. */
  private current = new Map<string, Shot>();
  private previous = new Map<string, Shot>();

  /**
   * `make` makes a playback of `play` for the renderers' shot `index`, which no other shot has,
   * whatever its play (the pool asks for them in order).
   */
  constructor(make: (index: number, play: PlayNumber) => Shot) {
    this.make = make;
  }

  /** Starts a frame. */
  beginFrame(): void {
    this.current = new Map();
  }

  /** Ends the frame: the shots it did not use are free for the next sessions. */
  endFrame(): void {
    for (const [key, shot] of this.previous) {
      if (!this.current.has(key)) this.release(shot);
    }
    this.previous = this.current;
  }

  /** Forgets every session: the next frame's all start fresh. */
  restart(): void {
    for (const shot of this.previous.values()) this.release(shot);
    this.previous = new Map();
    this.current = new Map();
  }

  private release(shot: Shot): void {
    const play = this.playOfShot.get(shot)!;
    const free = this.free.get(play);
    if (free === undefined) this.free.set(play, [shot]);
    else free.push(shot);
  }

  /** The shot of session `key`, of `play`, in this frame; `fresh` when it was not in the previous one. */
  use(key: string, play: PlayNumber): UsedShot {
    const known = this.current.get(key);
    if (known !== undefined) return { shot: known, fresh: false };
    const carried = this.previous.get(key);
    if (carried !== undefined) {
      this.current.set(key, carried);
      return { shot: carried, fresh: false };
    }
    const shot = this.free.get(play)?.pop() ?? this.create(play);
    shot.time = Number.NaN;
    this.current.set(key, shot);
    return { shot, fresh: true };
  }

  private create(play: PlayNumber): Shot {
    const shot = this.make(this.all.length, play);
    this.all.push(shot);
    this.playOfShot.set(shot, play);
    return shot;
  }

  /** How many playbacks were made so far. */
  get size(): number {
    return this.all.length;
  }

  /** The sessions to stop when the export ends. */
  shots(): readonly Shot[] {
    return this.all;
  }
}
