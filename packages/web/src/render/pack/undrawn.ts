/**
 * The elements and cards a style could not draw in a frame: for each clip the earliest such moment
 * met, kept while the clip keeps its look and its place on the time line.
 */

import { FrameLimitError, formatClockTime } from '@ord/core';
import { cardLookKey, clipName, lookKey } from '@ord/core/edit';
import type { EditTimeline, ElementClip, SceneClip } from '@ord/core/edit';
import { currentStyles, packSourceOf } from './installed-packs.ts';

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

/** What a record of `clip` holds for: another look, pack file or place is another record. */
function stampOf(clip: Readonly<UndrawnClip>, styleId: string): string {
  const look = clip.kind === 'element' ? lookKey(clip) : cardLookKey(clip);
  return JSON.stringify([look, packSourceOf(styleId)?.sha256 ?? null, clip.start, clip.duration]);
}

export class UndrawnLog {
  private readonly found = new Map<string, Undrawn & { readonly stamp: string }>();
  private changes = 0;

  /** Another number after each record that is new or earlier than it was. */
  get version(): number {
    return this.changes;
  }

  note(clip: Readonly<UndrawnClip>, atMs: number, failure: PackFailure): void {
    const stamp = stampOf(clip, failure.styleId);
    const known = this.found.get(clip.id);
    if (known?.stamp === stamp && known.atMs <= atMs) return;
    this.found.set(clip.id, { ...failure, atMs, stamp });
    this.changes++;
  }

  /** The record of `clip` as it is now; undefined when the style drew it wherever it was met. */
  of(clip: Readonly<UndrawnClip>): Undrawn | undefined {
    const known = this.found.get(clip.id);
    if (known === undefined || known.stamp !== stampOf(clip, known.styleId)) return undefined;
    return known;
  }

  /** The clips of `timeline` with a record, the earliest moment first. */
  clipsIn(
    timeline: Readonly<Pick<EditTimeline, 'video'>>,
  ): { readonly clip: UndrawnClip; readonly found: Undrawn }[] {
    return timeline.video
      .flatMap((track) => track.clips)
      .flatMap((clip) => {
        if (clip.kind !== 'element' && clip.kind !== 'scene') return [];
        const found = this.of(clip);
        return found === undefined ? [] : [{ clip, found }];
      })
      .sort((a, b) => a.found.atMs - b.found.atMs);
  }
}

function timeOf({ atMs }: Undrawn): string {
  return formatClockTime(atMs / 1000, 'floor', true);
}

/** The line of the Inspector's Style section. */
export function notDrawnAt(found: Undrawn): string {
  return `Not drawn at ${timeOf(found)}: ${found.reason}.`;
}

/** The warning of a video (`in some frames`) or of one picture of it (`in this frame`). */
export function leftOutLine(
  clip: Readonly<UndrawnClip>,
  found: Undrawn,
  of: 'video' | 'frame',
): string {
  const style = currentStyles().get(found.styleId)?.name ?? found.styleId;
  const where = of === 'video' ? `in some frames, first at ${timeOf(found)}` : 'in this frame';
  return `${clipName(clip)} (style ${style}) is not drawn ${where}: ${found.reason}.`;
}
