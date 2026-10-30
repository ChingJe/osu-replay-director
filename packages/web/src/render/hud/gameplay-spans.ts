/**
 * When the elements of the layout show, by the time line's element spans: in the gameplay
 * (`gameplaySpans`) and in the other scenes (`sceneSpans`). A gameplay clip's
 * span is in beatmap time, the clock the HUD is drawn by. An element without spans shows
 * throughout; one with spans shows in a frame of a gameplay clip when a span of that clip covers
 * the frame's time, and never in a clip it has no span on (one with spans only on other clips,
 * an intro card's, never shows in the gameplay).
 *
 * Every span is cut to its clip. Where it reaches an edge of its clip it stays open past it:
 * the frames of a transition show the play a little before or after the clip they belong to
 * (a fade's first half runs on past the outgoing clip's end, a crossfade's incoming side starts
 * before its clip), and an element spanned to a whole clip shows in all of them, as one without
 * spans does.
 */

import type { ElementSpan, SceneKind, TimelineClip } from '@ord/core';

/** Stretches of beatmap time, `[start, end)` pairs. */
export type ShowWindows = readonly (readonly [number, number])[];

/** When an element with spans shows (see the module's notes). */
export interface SpanShowing {
  /** By gameplay clip id: its windows in that clip, open past the clip's edges they reach. */
  readonly byClip: ReadonlyMap<string, ShowWindows>;
  /**
   * Every window cut to its clip: for frames that do not say which clip they belong to (the
   * player, which plays the whole play).
   */
  readonly anyClip: ShowWindows;
}

/** The parts of a time line the spans are read from. */
export interface SpanSource {
  readonly clips: readonly TimelineClip[];
  readonly spans: readonly ElementSpan[];
}

/** When each element with spans shows, by element id; elements without spans are not listed. */
export function gameplaySpans(source: SpanSource): Map<string, SpanShowing> {
  const gameplay = new Map<string, { start: number; end: number }>();
  for (const clip of source.clips) {
    if (clip.kind !== 'gameplay') continue;
    gameplay.set(clip.id, {
      start: clip.start ?? Number.NEGATIVE_INFINITY,
      end: clip.end ?? Number.POSITIVE_INFINITY,
    });
  }
  const showing = new Map<
    string,
    { byClip: Map<string, [number, number][]>; anyClip: [number, number][] }
  >();
  for (const span of source.spans) {
    let entry = showing.get(span.elementId);
    if (entry === undefined) {
      entry = { byClip: new Map(), anyClip: [] };
      showing.set(span.elementId, entry);
    }
    const clip = gameplay.get(span.clipId);
    if (clip === undefined) continue;
    // Within its clip, whatever the span says (`checkTimeline` rejects spans past their clip).
    const start = Math.max(span.start ?? clip.start, clip.start);
    const end = Math.min(span.end ?? clip.end, clip.end);
    if (!(start < end)) continue;
    entry.anyClip.push([start, end]);
    const windows = entry.byClip.get(span.clipId) ?? [];
    entry.byClip.set(span.clipId, windows);
    windows.push([
      start <= clip.start ? Number.NEGATIVE_INFINITY : start,
      end >= clip.end ? Number.POSITIVE_INFINITY : end,
    ]);
  }
  return showing;
}

/** Whether beatmap time `time` is in one of `windows`. */
export function inWindows(windows: ShowWindows, time: number): boolean {
  return windows.some(([start, end]) => time >= start && time < end);
}

/**
 * Whether an element with spans `showing` shows at beatmap time `time` of a frame of the
 * gameplay clip `clipId` (null: a frame that does not say, see `SpanShowing.anyClip`).
 */
export function spanShows(showing: SpanShowing, time: number, clipId: string | null): boolean {
  if (clipId === null) return inWindows(showing.anyClip, time);
  const windows = showing.byClip.get(clipId);
  return windows !== undefined && inWindows(windows, time);
}

/**
 * The id of the clip of `clips` that shows scene `scene`: its scene clip, or for the failure card
 * the failure clip (the card follows the failure effect in it); null when there is none.
 */
export function sceneClipId(clips: readonly TimelineClip[], scene: SceneKind): string | null {
  const clip = clips.find((entry) =>
    scene === 'failCard' ? entry.kind === 'fail' : entry.kind === 'scene' && entry.scene === scene,
  );
  return clip?.id ?? null;
}

/**
 * When the elements of scene `scene` show by their spans, by element id (those without spans are
 * not listed), in the clip's own time (ms from its start): an element with spans shows where one
 * on the scene's clip covers the time, and never when it has none there. Every window is in
 * `anyClip` (and under the clip's id): a scene has one clip.
 */
export function sceneSpans(source: SpanSource, scene: SceneKind): Map<string, SpanShowing> {
  const clipId = sceneClipId(source.clips, scene);
  const windows = new Map<string, [number, number][]>();
  for (const span of source.spans) {
    const own = windows.get(span.elementId) ?? [];
    windows.set(span.elementId, own);
    if (span.clipId !== clipId) continue;
    const start = span.start ?? Number.NEGATIVE_INFINITY;
    const end = span.end ?? Number.POSITIVE_INFINITY;
    if (start < end) own.push([start, end]);
  }
  const showing = new Map<string, SpanShowing>();
  for (const [id, own] of windows) {
    showing.set(id, {
      anyClip: own,
      byClip: clipId === null ? new Map() : new Map([[clipId, own]]),
    });
  }
  return showing;
}
