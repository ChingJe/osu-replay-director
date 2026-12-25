/**
 * What the ruler and the marker lane show of the video's time: where the play's misses and
 * breaks fall in video time, where the video is black (no picture at all), where more than one
 * play is on screen at once.
 */

import { clipEnd, playOf } from '@ord/core/edit';
import type { EditTimeline, PlayfieldClip, PlayNumber } from '@ord/core/edit';

/** A stretch of video time. */
export interface Span {
  start: number;
  end: number;
}

/** The enabled playfield clips on enabled tracks that read `play`. */
export function enabledPlays(
  timeline: Readonly<EditTimeline>,
  play: PlayNumber | 'any',
): PlayfieldClip[] {
  return timeline.video.flatMap((track) =>
    track.disabled
      ? []
      : track.clips.filter(
          (clip): clip is PlayfieldClip =>
            clip.kind === 'playfield' &&
            !clip.disabled &&
            (play === 'any' || playOf(clip) === play),
        ),
  );
}

/** Video time of beatmap time `time` in every clip of `play` that shows it. */
export function videoTimesOf(
  timeline: Readonly<EditTimeline>,
  play: PlayNumber,
  time: number,
): number[] {
  const rate = timeline.clockRate;
  return enabledPlays(timeline, play)
    .filter((clip) => time >= clip.inPoint && time < clip.outPoint)
    .map((clip) => clip.start + (time - clip.inPoint) / rate);
}

/** The parts of the beatmap-time span (`from`, `to`) that fall in a clip of `play`, in video time. */
export function videoSpansOf(
  timeline: Readonly<EditTimeline>,
  play: PlayNumber,
  from: number,
  to: number,
): Span[] {
  const rate = timeline.clockRate;
  const spans: Span[] = [];
  for (const clip of enabledPlays(timeline, play)) {
    const a = Math.max(from, clip.inPoint);
    const b = Math.min(to, clip.outPoint);
    if (b <= a) continue;
    spans.push({
      start: clip.start + (a - clip.inPoint) / rate,
      end: clip.start + (b - clip.inPoint) / rate,
    });
  }
  return spans;
}

/** Merges spans that touch or overlap, sorted. */
function union(spans: readonly Span[]): Span[] {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  const merged: Span[] = [];
  for (const span of sorted) {
    const last = merged.at(-1);
    if (last !== undefined && span.start <= last.end + 1e-6)
      last.end = Math.max(last.end, span.end);
    else merged.push({ ...span });
  }
  return merged;
}

/**
 * Where nothing is drawn in `[0, end)`: no card, play or failure effect on a track that draws. A
 * background clip does not count: it may have no picture to draw.
 */
export function blackRegions(timeline: Readonly<EditTimeline>, end: number): Span[] {
  const covered = union(
    timeline.video.flatMap((track) =>
      track.disabled
        ? []
        : track.clips
            .filter(
              (clip) =>
                !clip.disabled &&
                clip.kind !== 'element' &&
                clip.kind !== 'background' &&
                clip.kind !== 'storyboard',
            )
            .map((clip) => ({ start: clip.start, end: clipEnd(clip, timeline.clockRate) })),
    ),
  );
  const black: Span[] = [];
  let at = 0;
  for (const span of covered) {
    if (span.start > at + 1e-6) black.push({ start: at, end: Math.min(span.start, end) });
    at = Math.max(at, span.end);
  }
  if (at < end - 1e-6) black.push({ start: at, end });
  return black.filter((span) => span.end > span.start + 1e-6);
}

/** Where two or more plays are on screen at once (they cost more to draw). */
export function multiPlayRegions(timeline: Readonly<EditTimeline>): Span[] {
  const edges: { at: number; delta: number }[] = [];
  for (const clip of enabledPlays(timeline, 'any')) {
    edges.push({ at: clip.start, delta: 1 }, { at: clipEnd(clip, timeline.clockRate), delta: -1 });
  }
  edges.sort((a, b) => a.at - b.at || a.delta - b.delta);
  const spans: Span[] = [];
  let count = 0;
  let from = 0;
  for (const edge of edges) {
    if (count >= 2 && edge.at > from) spans.push({ start: from, end: edge.at });
    count += edge.delta;
    from = edge.at;
  }
  return union(spans);
}
