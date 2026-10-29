/**
 * The studio's edits of a video's time line (core's `Timeline`), as pure functions: splitting a
 * gameplay clip at a time, trimming its edges, deleting it, choosing the transition between two
 * clips, an intro or outro clip's length and whether it plays, the HUD across cuts, and when an
 * element shows within a clip (its spans). Each returns a new time line, or null when the edit
 * does nothing, so that the studio keeps every step for undo.
 *
 * Gameplay clips are what the player once called segments: parts of the play (beatmap time), in
 * order, not overlapping, each at least `MIN_SEGMENT_MS` long. A time line with one clip without
 * bounds plays the whole play; splitting it gives clips with bounds, and deleting the last of
 * those gives the whole play back.
 */

import { DEFAULT_TRANSITION, MAX_SEGMENTS, MIN_SEGMENT_MS, SCENE_DURATION_LIMITS } from '@ord/core';
import type {
  ElementSpan,
  HudContinuity,
  PlacedElement,
  Segment,
  Timeline,
  TimelineClip,
  Transition,
} from '@ord/core';

/** The part of the play the time line can keep, beatmap ms. */
export interface PlaySpan {
  readonly start: number;
  readonly end: number;
}

export type GameplayClip = Extract<TimelineClip, { kind: 'gameplay' }>;

/** The gameplay clips of `timeline`, in order. */
export function gameplayClips(timeline: Readonly<Timeline>): GameplayClip[] {
  return timeline.clips.filter((clip): clip is GameplayClip => clip.kind === 'gameplay');
}

/** Where a gameplay clip starts and ends: its bounds, or the play's for the whole play. */
export function clipBounds(clip: Readonly<GameplayClip>, play: PlaySpan): PlaySpan {
  return { start: clip.start ?? play.start, end: clip.end ?? play.end };
}

/** An id of the form `<prefix>-<n>` that no clip of `clips` has. */
function freshId(clips: readonly TimelineClip[], prefix: string): string {
  const ids = new Set(clips.map((clip) => clip.id));
  let n = 1;
  while (ids.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

/** `spans` with those of clip `clipId` cut to `[start, end]`; spans left empty are dropped. */
function clampSpans(
  spans: readonly ElementSpan[],
  clipId: string,
  bounds: PlaySpan,
): ElementSpan[] {
  const result: ElementSpan[] = [];
  for (const span of spans) {
    if (span.clipId !== clipId) {
      result.push(span);
      continue;
    }
    const start = span.start === null ? null : Math.max(bounds.start, span.start);
    const end = span.end === null ? null : Math.min(bounds.end, span.end);
    if ((start ?? bounds.start) >= (end ?? bounds.end)) continue;
    result.push({ ...span, start, end });
  }
  return result;
}

/**
 * `timeline` with the gameplay clip that contains `time` split there in two, a cut between them;
 * null when no clip contains it, a part would be shorter than `MIN_SEGMENT_MS`, or the time line
 * would hold more clips than an export takes. The first part keeps the clip's id; spans move to
 * the part they are in (one across the split is split too).
 */
export function splitAt(
  timeline: Readonly<Timeline>,
  time: number,
  play: PlaySpan,
): Timeline | null {
  const index = timeline.clips.findIndex((clip) => {
    if (clip.kind !== 'gameplay') return false;
    const bounds = clipBounds(clip, play);
    return bounds.start < time && time < bounds.end;
  });
  const clip = timeline.clips[index] as GameplayClip | undefined;
  if (clip === undefined) return null;
  const { start, end } = clipBounds(clip, play);
  if (time - start < MIN_SEGMENT_MS || end - time < MIN_SEGMENT_MS) return null;
  if (gameplayClips(timeline).length >= MAX_SEGMENTS) return null;
  const secondId = freshId(timeline.clips, 'gameplay');
  const cut: TimelineClip = {
    kind: 'transition',
    id: freshId(timeline.clips, 'transition'),
    transition: { ...DEFAULT_TRANSITION },
  };
  const clips = [...timeline.clips];
  clips.splice(index, 1, { kind: 'gameplay', id: clip.id, start, end: time }, cut, {
    kind: 'gameplay',
    id: secondId,
    start: time,
    end,
  });
  const spans: ElementSpan[] = [];
  for (const span of timeline.spans) {
    if (span.clipId !== clip.id) {
      spans.push(span);
      continue;
    }
    const from = span.start ?? start;
    const to = span.end ?? end;
    if (from < time) spans.push({ ...span, start: from, end: Math.min(to, time) });
    if (to > time) spans.push({ ...span, clipId: secondId, start: Math.max(from, time), end: to });
  }
  return { ...timeline, clips, spans };
}

/**
 * `timeline` with edge `edge` of the gameplay clip `clipId` moved to `time`: no further than the
 * clips beside it (or the play's ends) and never shorter than `MIN_SEGMENT_MS`; its spans are
 * cut to its new bounds. Null when nothing changes.
 */
export function trimClip(
  timeline: Readonly<Timeline>,
  clipId: string,
  edge: 'start' | 'end',
  time: number,
  play: PlaySpan,
): Timeline | null {
  if (!Number.isFinite(time)) return null;
  const clips = gameplayClips(timeline);
  const index = clips.findIndex((clip) => clip.id === clipId);
  const clip = clips[index];
  if (clip === undefined) return null;
  const bounds = clipBounds(clip, play);
  const next = { ...bounds };
  if (edge === 'start') {
    const low = clips[index - 1] ? clipBounds(clips[index - 1]!, play).end : play.start;
    next.start = Math.min(bounds.end - MIN_SEGMENT_MS, Math.max(low, time));
  } else {
    const high = clips[index + 1] ? clipBounds(clips[index + 1]!, play).start : play.end;
    next.end = Math.max(bounds.start + MIN_SEGMENT_MS, Math.min(high, time));
  }
  if (next.start === bounds.start && next.end === bounds.end) return null;
  // The whole play, trimmed, becomes a clip with bounds; one trimmed back to the whole play
  // keeps them (the video is the same).
  const trimmed: GameplayClip = { kind: 'gameplay', id: clip.id, start: next.start, end: next.end };
  return {
    ...timeline,
    clips: timeline.clips.map((entry) => (entry.id === clipId ? trimmed : entry)),
    spans: clampSpans(timeline.spans, clipId, next),
  };
}

/**
 * `timeline` without the gameplay clip `clipId` and the transition that went with it (the one
 * after it, or before it for the last clip), and without its spans. Deleting the only clip with
 * bounds gives the whole play back; null for the whole play itself, which cannot be deleted.
 */
export function deleteClip(timeline: Readonly<Timeline>, clipId: string): Timeline | null {
  const index = timeline.clips.findIndex((clip) => clip.id === clipId);
  const clip = timeline.clips[index];
  if (clip?.kind !== 'gameplay') return null;
  const spans = timeline.spans.filter((span) => span.clipId !== clipId);
  if (gameplayClips(timeline).length === 1) {
    if (clip.start === null && clip.end === null) return null;
    return {
      ...timeline,
      clips: timeline.clips.map((entry) =>
        entry.id === clipId ? { kind: 'gameplay', id: clipId, start: null, end: null } : entry,
      ),
      spans,
    };
  }
  const after = timeline.clips[index + 1];
  const drop = new Set([
    clipId,
    after?.kind === 'transition' ? after.id : timeline.clips[index - 1]!.id,
  ]);
  return { ...timeline, clips: timeline.clips.filter((entry) => !drop.has(entry.id)), spans };
}

/** `timeline` with the transition clip `clipId` set to `transition`. */
export function setTransition(
  timeline: Readonly<Timeline>,
  clipId: string,
  transition: Readonly<Transition>,
): Timeline {
  return {
    ...timeline,
    clips: timeline.clips.map((clip) =>
      clip.id === clipId && clip.kind === 'transition'
        ? { ...clip, transition: { ...transition } }
        : clip,
    ),
  };
}

/** `timeline` with every transition clip set to `transition`. */
export function setAllTransitions(
  timeline: Readonly<Timeline>,
  transition: Readonly<Transition>,
): Timeline {
  return {
    ...timeline,
    clips: timeline.clips.map((clip) =>
      clip.kind === 'transition' ? { ...clip, transition: { ...transition } } : clip,
    ),
  };
}

/**
 * The gameplay clips before and after the transition clip `clipId` as segments (the transition
 * the first's), for working out what the transition plays; null when it joins none.
 */
export function transitionSegments(
  timeline: Readonly<Timeline>,
  clipId: string,
  play: PlaySpan,
): { before: Segment; after: Segment } | null {
  const index = timeline.clips.findIndex((clip) => clip.id === clipId);
  const clip = timeline.clips[index];
  const before = timeline.clips[index - 1];
  const after = timeline.clips[index + 1];
  if (clip?.kind !== 'transition' || before?.kind !== 'gameplay' || after?.kind !== 'gameplay') {
    return null;
  }
  return {
    before: { ...clipBounds(before, play), transition: clip.transition },
    after: { ...clipBounds(after, play), transition: { ...DEFAULT_TRANSITION } },
  };
}

/** A scene clip's length clamped to what a scene may last, whole ms. */
export function sceneDuration(ms: number): number {
  return Math.round(Math.min(SCENE_DURATION_LIMITS.max, Math.max(SCENE_DURATION_LIMITS.min, ms)));
}

/**
 * `timeline` with the scene clip `clipId` changed: whether it plays, and its length (clamped to
 * what a scene may last); its spans are cut to its new length. Null when nothing changes.
 */
export function setSceneClip(
  timeline: Readonly<Timeline>,
  clipId: string,
  change: { readonly enabled?: boolean; readonly durationMs?: number },
): Timeline | null {
  const clip = timeline.clips.find((entry) => entry.id === clipId);
  if (clip?.kind !== 'scene') return null;
  const durationMs =
    change.durationMs === undefined ? clip.durationMs : sceneDuration(change.durationMs);
  const enabled = change.enabled ?? clip.enabled;
  if (durationMs === clip.durationMs && enabled === clip.enabled) return null;
  return {
    ...timeline,
    clips: timeline.clips.map((entry) =>
      entry.id === clipId ? { ...clip, enabled, durationMs } : entry,
    ),
    spans: clampSpans(timeline.spans, clipId, { start: 0, end: durationMs }),
  };
}

/** `timeline` with the HUD across cuts set. */
export function setHudContinuity(
  timeline: Readonly<Timeline>,
  hudContinuity: HudContinuity,
): Timeline {
  return { ...timeline, hudContinuity };
}

/** The clips an element shows in by its scenes (gameplay clips, scene clips, the fail clip). */
export function clipsOfElement(
  timeline: Readonly<Timeline>,
  element: Pick<PlacedElement, 'scenes'>,
): TimelineClip[] {
  return timeline.clips.filter((clip) => {
    if (clip.kind === 'gameplay') return element.scenes.includes('gameplay');
    if (clip.kind === 'scene') return element.scenes.includes(clip.scene);
    if (clip.kind === 'fail') return element.scenes.includes('failCard');
    return false;
  });
}

/**
 * The windows of the gameplay clip `clipId` in which the element `elementId` shows, in beatmap
 * ms: its spans there, or the whole clip when the element has no spans at all; empty when it has
 * spans elsewhere only.
 */
export function elementWindows(
  timeline: Readonly<Timeline>,
  elementId: string,
  clip: Readonly<GameplayClip>,
  play: PlaySpan,
): PlaySpan[] {
  const bounds = clipBounds(clip, play);
  const own = timeline.spans.filter((span) => span.elementId === elementId);
  if (own.length === 0) return [bounds];
  return own
    .filter((span) => span.clipId === clip.id)
    .map((span) => ({
      start: Math.max(bounds.start, span.start ?? bounds.start),
      end: Math.min(bounds.end, span.end ?? bounds.end),
    }))
    .filter((window) => window.start < window.end)
    .sort((a, b) => a.start - b.start);
}

/**
 * `timeline` with the element `element` shown in the gameplay clip `clipId` only from `start` to
 * `end` (beatmap ms, clamped to the clip; at least `MIN_SEGMENT_MS`). An element without spans
 * gets one for each other clip it shows in, whole, so that it still shows there; when every span
 * of an element is whole again, its spans are dropped (it shows throughout, as before).
 */
export function setElementSpan(
  timeline: Readonly<Timeline>,
  element: Pick<PlacedElement, 'id' | 'scenes'>,
  clipId: string,
  start: number,
  end: number,
  play: PlaySpan,
): Timeline | null {
  const clip = gameplayClips(timeline).find((entry) => entry.id === clipId);
  if (clip === undefined || !element.scenes.includes('gameplay')) return null;
  const bounds = clipBounds(clip, play);
  const from = Math.max(bounds.start, Math.min(start, end));
  const to = Math.min(bounds.end, Math.max(start, end));
  if (to - from < MIN_SEGMENT_MS) return null;
  const others = timeline.spans.filter((span) => span.elementId !== element.id);
  let own = timeline.spans.filter((span) => span.elementId === element.id);
  if (own.length === 0) {
    own = clipsOfElement(timeline, element).map((entry) => ({
      elementId: element.id,
      clipId: entry.id,
      start: null,
      end: null,
    }));
  }
  const whole = from <= bounds.start && to >= bounds.end;
  own = [
    ...own.filter((span) => span.clipId !== clipId),
    {
      elementId: element.id,
      clipId,
      start: whole ? null : from,
      end: whole ? null : to,
    },
  ];
  // Spans in time line order, so that saved time lines read the same each time.
  const order = new Map(timeline.clips.map((entry, index) => [entry.id, index]));
  own.sort((a, b) => (order.get(a.clipId) ?? 0) - (order.get(b.clipId) ?? 0));
  const shown = new Set(clipsOfElement(timeline, element).map((entry) => entry.id));
  const allWhole =
    own.every((span) => span.start === null && span.end === null) &&
    [...shown].every((id) => own.some((span) => span.clipId === id));
  return { ...timeline, spans: allWhole ? others : [...others, ...own] };
}

/** `timeline` without any span of the element `elementId` (it shows throughout again). */
export function clearElementSpans(timeline: Readonly<Timeline>, elementId: string): Timeline {
  return { ...timeline, spans: timeline.spans.filter((span) => span.elementId !== elementId) };
}

/**
 * `timeline` with the spans of elements no longer in the layout (or of scenes they left) taken
 * out, so that it stays valid with the layout it goes with.
 */
export function pruneSpans(
  timeline: Readonly<Timeline>,
  elements: readonly Pick<PlacedElement, 'id' | 'scenes'>[],
): Timeline {
  const byId = new Map(elements.map((element) => [element.id, element]));
  const spans = timeline.spans.filter((span) => {
    const element = byId.get(span.elementId);
    if (element === undefined) return false;
    return clipsOfElement(timeline, element).some((clip) => clip.id === span.clipId);
  });
  return spans.length === timeline.spans.length ? { ...timeline } : { ...timeline, spans };
}

/**
 * `time` moved to the nearest snap target within `toleranceMs` (the play's markers, breaks,
 * clips' edges, the playhead), or unchanged.
 */
export function snapTime(time: number, targets: readonly number[], toleranceMs: number): number {
  let best = time;
  let bestDistance = Number.POSITIVE_INFINITY;
  // The nearest; of two as near, the first listed.
  for (const target of targets) {
    const distance = Math.abs(target - time);
    if (distance <= toleranceMs && distance < bestDistance) {
      best = target;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * `timeline` fitted to `play` (a project kept from a play that has since become shorter, or
 * starts later since the intro is skipped): its gameplay clips cut to the play, those left
 * shorter than `MIN_SEGMENT_MS` dropped with the transition after them (before them for the
 * last), the whole play when none is left; spans cut to their clips. `changed` says whether
 * anything was, so that the user can be told. Without it, the video's program cannot be made.
 */
export function fitToPlay(
  timeline: Readonly<Timeline>,
  play: PlaySpan,
): { timeline: Timeline; changed: boolean } {
  const gameplay = gameplayClips(timeline);
  const kept: { clip: GameplayClip; after: TimelineClip | null }[] = [];
  let changed = false;
  for (const clip of gameplay) {
    const index = timeline.clips.indexOf(clip);
    const next = timeline.clips[index + 1];
    const after = next?.kind === 'transition' ? next : null;
    if (clip.start === null || clip.end === null) {
      kept.push({ clip, after });
      continue;
    }
    const start = Math.max(play.start, clip.start);
    const end = Math.min(play.end, clip.end);
    if (end - start < MIN_SEGMENT_MS) {
      changed = true;
      continue;
    }
    if (start !== clip.start || end !== clip.end) changed = true;
    kept.push({ clip: { ...clip, start, end }, after });
  }
  if (!changed) return { timeline: { ...timeline }, changed: false };
  const middle: TimelineClip[] = [];
  if (kept.length === 0) {
    middle.push({ kind: 'gameplay', id: gameplay[0]?.id ?? 'gameplay-1', start: null, end: null });
  }
  kept.forEach(({ clip }, index) => {
    if (index > 0) {
      const before = kept[index - 1]!.after;
      middle.push(
        before ?? {
          kind: 'transition',
          id: freshId([...timeline.clips, ...middle], 'transition'),
          transition: { ...DEFAULT_TRANSITION },
        },
      );
    }
    middle.push(clip);
  });
  const first = timeline.clips.findIndex(
    (clip) => clip.kind === 'gameplay' || clip.kind === 'transition',
  );
  const fail = timeline.clips.findIndex((clip) => clip.kind === 'fail');
  const clips = [...timeline.clips.slice(0, first), ...middle, ...timeline.clips.slice(fail)];
  // Spans of clips that are gone go with them; the others are cut to their clip.
  let spans = timeline.spans.filter((span) => clips.some((clip) => clip.id === span.clipId));
  for (const clip of middle) {
    if (clip.kind === 'gameplay') spans = clampSpans(spans, clip.id, clipBounds(clip, play));
  }
  return { timeline: { ...timeline, clips, spans }, changed: true };
}
