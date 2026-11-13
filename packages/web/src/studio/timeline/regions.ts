/**
 * What the ruler and the marker lane show of the video's time: where the play's misses and
 * breaks fall in video time, where the video is black (no picture at all), where more than one
 * play is on screen at once, and the groups' adjustment states.
 */

import { clipEnd } from '@ord/core/edit';
import type { EditTimeline, Group, PlayfieldClip } from '@ord/core/edit';

/** A stretch of video time. */
export interface Span {
  start: number;
  end: number;
}

/** The enabled playfield clips on enabled tracks (and groups). */
export function enabledPlays(timeline: Readonly<EditTimeline>): PlayfieldClip[] {
  const off = new Set(
    timeline.groups.filter((g) => g.kind === 'video' && g.disabled).map((g) => g.id),
  );
  return timeline.video.flatMap((track) =>
    track.disabled || (track.group !== null && off.has(track.group))
      ? []
      : track.clips.filter(
          (clip): clip is PlayfieldClip => clip.kind === 'playfield' && !clip.disabled,
        ),
  );
}

/** Video time of beatmap time `time` in every play clip that shows it. */
export function videoTimesOf(timeline: Readonly<EditTimeline>, time: number): number[] {
  const rate = timeline.clockRate;
  return enabledPlays(timeline)
    .filter((clip) => time >= clip.inPoint && time < clip.outPoint)
    .map((clip) => clip.start + (time - clip.inPoint) / rate);
}

/** The parts of the beatmap-time span (`from`, `to`) that fall in a play clip, in video time. */
export function videoSpansOf(timeline: Readonly<EditTimeline>, from: number, to: number): Span[] {
  const rate = timeline.clockRate;
  const spans: Span[] = [];
  for (const clip of enabledPlays(timeline)) {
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
  const off = new Set(
    timeline.groups.filter((g) => g.kind === 'video' && g.disabled).map((g) => g.id),
  );
  const covered = union(
    timeline.video.flatMap((track) =>
      track.disabled || (track.group !== null && off.has(track.group))
        ? []
        : track.clips
            .filter(
              (clip) => !clip.disabled && clip.kind !== 'element' && clip.kind !== 'background',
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
  for (const clip of enabledPlays(timeline)) {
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

/** Whether a group's adjustment differs from the defaults (it then shows the ADJ badge). */
export function adjustIsSet(group: Readonly<Group>): boolean {
  const animated = (a: { keys: readonly unknown[] }): boolean => a.keys.length > 0;
  if (group.kind === 'audio') {
    const v = group.adjust.volumeDb;
    return animated(v) || v.value !== 0;
  }
  const a = group.adjust;
  return (
    a.pivot !== null ||
    animated(a.opacity) ||
    animated(a.position) ||
    animated(a.scale) ||
    animated(a.rotation) ||
    a.opacity.value !== 1 ||
    a.position.value[0] !== 0 ||
    a.position.value[1] !== 0 ||
    a.scale.value !== 1 ||
    a.rotation.value !== 0
  );
}

/** A short description of what a group's adjustment sets, for its badge's tip. */
export function adjustSummary(group: Readonly<Group>): string {
  const parts: string[] = [];
  const note = (
    name: string,
    a: { keys: readonly unknown[]; value: unknown },
    plain: unknown,
  ): void => {
    if (a.keys.length > 0) parts.push(`${name} animated`);
    else if (JSON.stringify(a.value) !== JSON.stringify(plain)) parts.push(name);
  };
  if (group.kind === 'audio') note('volume', group.adjust.volumeDb, 0);
  else {
    note('opacity', group.adjust.opacity, 1);
    note('position', group.adjust.position, [0, 0]);
    note('scale', group.adjust.scale, 1);
    note('rotation', group.adjust.rotation, 0);
    if (group.adjust.pivot !== null) parts.push('fixed pivot');
  }
  return `Group adjustments are set (${parts.join(', ')}); they apply on top of every member. Select the group row to see them.`;
}
