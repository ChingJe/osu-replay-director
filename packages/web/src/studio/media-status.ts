/**
 * What the timeline and the panels say of the file a clip plays: whether the library still has
 * it (a missing one is "Media offline"), and where in the clip the file has played out (the clip
 * goes on past its end, which shows as hatching). Pure: the library is asked through arguments.
 */

import { MEDIA_ELEMENT_TYPES, clipDuration } from '@ord/core/edit';
import type { AudioClip, EditTimeline, VideoClip } from '@ord/core/edit';
import type { ElementNames } from './timeline/labels.ts';

/** What the status needs of the library. */
export interface MediaSource {
  /** Whether the library has the file. */
  has(sha256: string): boolean;
  /** The name of the file (also one that is gone). */
  name(sha256: string): string;
  /** How long each file plays, ms, by hash (files that play for ever are not listed). */
  readonly lengths: ReadonlyMap<string, number>;
}

/** The file a clip plays and what became of it. */
export interface ClipMedia {
  readonly sha256: string;
  readonly name: string;
  /** The library does not have the file. */
  readonly offline: boolean;
  /**
   * Video ms from the clip's start at which the file has played out (the clip goes on past it
   * and the last frame stays, or there is silence); null when the clip does not outlast it, the
   * file loops or its length is not known.
   */
  readonly spentFrom: number | null;
}

/** The file of an element clip's element: its `file` option; null for an element without one. */
function elementFile(
  elements: ElementNames,
  elementId: string,
): { sha256: string; loop: boolean } | null {
  const element = elements.get(elementId);
  if (element === undefined || !MEDIA_ELEMENT_TYPES.includes(element.type)) return null;
  const file = element.options.file;
  if (typeof file !== 'string' || file === '') return null;
  return { sha256: file, loop: element.options.loop === true };
}

/** The status of the file `clip` plays; null for a clip that plays none. */
export function clipMedia(
  clip: Readonly<VideoClip | AudioClip>,
  elements: ElementNames,
  media: MediaSource,
  clockRate: number,
): ClipMedia | null {
  let file: { sha256: string; loop: boolean } | null = null;
  let inPoint = 0;
  if (clip.kind === 'element') {
    file = elementFile(elements, clip.elementId);
    inPoint = clip.media.inPoint;
  } else if (clip.kind === 'media') {
    inPoint = clip.inPoint;
    file =
      clip.source.kind === 'asset'
        ? { sha256: clip.source.asset.sha256, loop: clip.loop }
        : elementFile(elements, clip.source.elementId);
    if (clip.source.kind === 'element' && file !== null) file = { ...file, loop: clip.loop };
  }
  if (file === null) return null;
  const offline = !media.has(file.sha256);
  const length = media.lengths.get(file.sha256);
  let spentFrom: number | null = null;
  if (!offline && !file.loop && length !== undefined) {
    const left = Math.max(0, length - inPoint);
    if (left < clipDuration(clip, clockRate) - 1e-6) spentFrom = left;
  }
  return { sha256: file.sha256, name: media.name(file.sha256), offline, spentFrom };
}

/**
 * The elements whose picture or video is missing and shows at video time `time`: those with an
 * enabled clip on an enabled track there (a track hidden in the preview still counts: it draws).
 */
export function offlineAt(
  timeline: Readonly<EditTimeline>,
  elements: ElementNames,
  media: MediaSource,
  time: number,
): { elementId: string; name: string }[] {
  const groups = new Map(timeline.groups.map((group) => [group.id, group]));
  const found: { elementId: string; name: string }[] = [];
  for (const track of timeline.video) {
    const group = track.group === null ? undefined : groups.get(track.group);
    if (track.disabled || (group?.kind === 'video' && group.disabled)) continue;
    for (const clip of track.clips) {
      if (clip.kind !== 'element' || clip.disabled) continue;
      if (time < clip.start || time >= clip.start + clip.duration) continue;
      const file = clipMedia(clip, elements, media, timeline.clockRate);
      if (file?.offline === true) found.push({ elementId: clip.elementId, name: file.name });
    }
  }
  return found;
}
