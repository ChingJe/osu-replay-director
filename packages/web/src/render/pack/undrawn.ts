/**
 * The elements and cards a style could not draw in a frame: for each clip the earliest such moment
 * met, kept until what the frames are made of changes or the clip draws at that moment.
 */

import { FrameLimitError, formatClockTime } from '@ord/core';
import { clipName, styledClipsOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip, SceneClip } from '@ord/core/edit';
import { currentStyles } from './installed-packs.ts';

/** Why a pack was left out of a frame. */
export interface PackFailure {
  readonly styleId: string;
  /** Words that follow a colon and end a sentence. */
  readonly reason: string;
}

export interface Undrawn extends PackFailure {
  /** Video ms. */
  readonly atMs: number;
}

export type UndrawnClip = ElementClip | SceneClip;

export function packFailure(styleId: string, error: unknown): PackFailure {
  const reason =
    error instanceof FrameLimitError
      ? 'this style draws too much in one frame'
      : 'this style could not be drawn';
  return { styleId, reason };
}

export class UndrawnLog {
  private readonly found = new Map<string, Undrawn>();
  /** The records from before the last change, shown until a frame has been drawn since. */
  private readonly earlier = new Map<string, Undrawn>();
  private basis: object | null = null;
  private changes = 0;

  /** Another number after each change to what `of` answers. */
  get version(): number {
    return this.changes;
  }

  get empty(): boolean {
    return this.found.size === 0 && this.earlier.size === 0;
  }

  /** Says what the frames are made of from here on: another object forgets every record. */
  madeOf(basis: object): void {
    if (basis === this.basis) return;
    this.basis = basis;
    this.forget();
  }

  /** Forgets the records of `clipIds`, or every one. */
  forget(clipIds: Iterable<string> = [...this.found.keys()]): void {
    for (const id of clipIds) {
      const record = this.found.get(id);
      if (record !== undefined) this.earlier.set(id, record);
      this.found.delete(id);
    }
  }

  /**
   * A frame has been drawn: what was forgotten before it and not met again is gone, except of the
   * clips the frame could not judge.
   */
  settle(unjudged: ReadonlySet<string> = new Set()): void {
    for (const id of this.earlier.keys()) {
      if (unjudged.has(id)) continue;
      this.earlier.delete(id);
      this.changes++;
    }
  }

  note(clipId: string, atMs: number, failure: PackFailure): void {
    const known = this.found.get(clipId);
    if (known !== undefined && known.atMs <= atMs) return;
    this.found.set(clipId, { ...failure, atMs });
    this.earlier.delete(clipId);
    this.changes++;
  }

  drew(clipId: string, atMs: number): void {
    if (this.of({ id: clipId })?.atMs !== atMs) return;
    this.found.delete(clipId);
    this.earlier.delete(clipId);
    this.changes++;
  }

  of(clip: { readonly id: string }): Undrawn | undefined {
    return this.found.get(clip.id) ?? this.earlier.get(clip.id);
  }

  /** The clips of `timeline` with a record, the earliest moment first. */
  clipsIn(
    timeline: Readonly<Pick<EditTimeline, 'video'>>,
  ): { readonly clip: UndrawnClip; readonly found: Undrawn }[] {
    return styledClipsOf(timeline)
      .flatMap((clip) => {
        const found = this.of(clip);
        return found === undefined ? [] : [{ clip, found }];
      })
      .sort((a, b) => a.found.atMs - b.found.atMs);
  }
}

function timeOf({ atMs }: Undrawn): string {
  return formatClockTime(atMs / 1000, 'floor', true);
}

export function notDrawnAt(found: Undrawn): string {
  return `Not drawn at ${timeOf(found)}: ${found.reason}.`;
}

/** A warning names a clip in at most this many characters: a warning has a length limit. */
const NAME_CHARS = 100;

/** The warning of a video (`in some frames`) or of one picture of it (`in this frame`). */
export function leftOutLine(
  clip: Readonly<UndrawnClip>,
  found: Undrawn,
  of: 'video' | 'frame',
): string {
  const name = clipName(clip);
  const short = name.length > NAME_CHARS ? `${name.slice(0, NAME_CHARS - 1)}…` : name;
  const style = currentStyles().get(found.styleId)?.name ?? found.styleId;
  const where = of === 'video' ? `in some frames, first at ${timeOf(found)}` : 'in this frame';
  return `${short} (style ${style}) is not drawn ${where}: ${found.reason}.`;
}
