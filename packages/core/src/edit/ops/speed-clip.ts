/**
 * Setting the speed of file clips (the standard Speed/Duration of a video editor): a video
 * element's clip and a media sound clip play `inPoint + (t − start) × speed` of their file.
 *
 * A clip and the clips of its link that play a file take the same speed and one length (the
 * interface's Alt leaves the link out). Nothing is pushed: a clip stops where the next clip of its
 * track starts, and at the end of its file (unless it loops), so the length asked for may come out
 * shorter; the outcome says so.
 */

import { TIME_EPSILON, fitFades } from '../clips.ts';
import type { ElementClip, MediaAudioClip } from '../edit-timeline.ts';
import { CLIP_SPEED_LIMITS, MIN_CLIP_MS } from '../limits.ts';
import { endOf, partnersOf, placeOf, quoted, refuse, touch } from './draft.ts';
import type { AnyClip, Draft } from './draft.ts';
import { seconds } from './geometry.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

/** A clip that plays a file at a speed: a video element's clip or a media sound clip. */
type FileClip = ElementClip | MediaAudioClip;

/** The video element `clip` shows, or undefined when it is no clip of a video. */
function videoElement(draft: Draft, clip: Readonly<ElementClip>) {
  const element = draft.layout.elements.find((candidate) => candidate.id === clip.elementId);
  return element?.type === 'video' ? element : undefined;
}

/** Whether `clip` plays a file at a speed of its own (the others have none). */
function isFileClip(draft: Draft, clip: Readonly<AnyClip>): clip is FileClip {
  if (clip.kind === 'media') return true;
  return clip.kind === 'element' && videoElement(draft, clip) !== undefined;
}

function speedOf(clip: Readonly<FileClip>): number {
  return clip.kind === 'element' ? clip.media.speed : clip.speed;
}

function inPointOf(clip: Readonly<FileClip>): number {
  return clip.kind === 'element' ? clip.media.inPoint : clip.inPoint;
}

/** The video element behind a clip's file: the clip's own, or the one a media sound plays the sound of. */
function elementOf(draft: Draft, clip: Readonly<FileClip>) {
  const id =
    clip.kind === 'element'
      ? clip.elementId
      : clip.source.kind === 'element'
        ? clip.source.elementId
        : null;
  return draft.layout.elements.find((candidate) => candidate.id === id);
}

/** The file ms a clip's file has, or undefined when it is not known or the clip loops (no end to reach). */
function fileLimit(draft: Draft, clip: Readonly<FileClip>): number | undefined {
  const element = elementOf(draft, clip);
  const loops =
    clip.kind === 'media' ? clip.loop : element === undefined || element.options['loop'] !== false;
  if (loops) return undefined;
  let hash: unknown;
  if (clip.kind === 'media' && clip.source.kind === 'asset') hash = clip.source.asset.sha256;
  else hash = element?.options['file'];
  return typeof hash === 'string' ? draft.ctx.mediaLengths.get(hash) : undefined;
}

/** How long `clip` may be without passing the next clip of its track, video ms. */
function roomBefore(draft: Draft, clip: Readonly<FileClip>): number {
  const { track } = placeOf(draft, clip.id);
  let next = Number.POSITIVE_INFINITY;
  for (const other of track.clips) {
    if (other.id !== clip.id && other.start > clip.start + TIME_EPSILON) {
      next = Math.min(next, other.start);
    }
  }
  return next - clip.start;
}

/** The file clips of `ids` and of what they are linked to (not when `alone`), grouped by link. */
function unitsOf(draft: Draft, ids: readonly string[], alone: boolean): FileClip[][] {
  const seen = new Set<string>();
  const units: FileClip[][] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    const own = placeOf(draft, id).clip;
    if (!isFileClip(draft, own)) {
      refuse(`${quoted(draft, own)} has no speed: only a video and a sound file play at a speed`);
    }
    const unit: FileClip[] = [own];
    seen.add(id);
    if (!alone) {
      for (const partner of partnersOf(draft, id)) {
        const clip = placeOf(draft, partner).clip;
        if (seen.has(partner) || !isFileClip(draft, clip)) continue;
        seen.add(partner);
        unit.push(clip);
      }
    }
    units.push(unit);
  }
  return units;
}

/** `150 %` for a speed. */
function percent(speed: number): string {
  return `${+(speed * 100).toFixed(2)} %`;
}

/**
 * `setClipSpeed`: the clips take `speed`. `chained` keeps what the clip shows of its file, so its
 * length becomes that range divided by the new speed; `{ duration }` keeps the length asked for
 * and the clip shows more or less of the file. The sound of the clips changes its `keepPitch` too
 * when it is given.
 */
export function setClipSpeed(
  draft: Draft,
  edit: Extract<TimelineEdit, { op: 'setClipSpeed' }>,
): Outcome {
  const { speed, mode } = edit;
  if (!(speed >= CLIP_SPEED_LIMITS.min && speed <= CLIP_SPEED_LIMITS.max)) {
    refuse(
      `A speed is from ${percent(CLIP_SPEED_LIMITS.min)} to ${percent(CLIP_SPEED_LIMITS.max)}`,
    );
  }
  if (typeof mode === 'object' && !(mode.duration >= MIN_CLIP_MS)) {
    refuse(`A clip is at least ${seconds(MIN_CLIP_MS)} long`);
  }
  const frame = draft.ctx.frameMs;
  const own = [...new Set(edit.clips)];
  if (own.length === 0) refuse('Select a clip first');
  let cutShort = false;
  let changed = false;
  for (const unit of unitsOf(draft, own, edit.alone)) {
    const [first] = unit;
    const old = endOf(draft, first!) - first!.start;
    const wanted = typeof mode === 'object' ? mode.duration : (old * speedOf(first!)) / speed;
    let length = Math.round(wanted / frame) * frame;
    for (const clip of unit) {
      length = Math.min(length, roomBefore(draft, clip));
      const size = fileLimit(draft, clip);
      if (size !== undefined) {
        const left = Math.max(0, size - inPointOf(clip)) / speed;
        length = Math.min(length, Math.floor(left / frame + 1e-9) * frame);
      }
    }
    if (length < MIN_CLIP_MS - TIME_EPSILON) {
      refuse(
        `${quoted(draft, first!)} would be shorter than ${seconds(MIN_CLIP_MS)}: there is no room for it at that speed`,
      );
    }
    if (length < Math.round(wanted / frame) * frame - TIME_EPSILON) cutShort = true;
    for (const clip of unit) {
      const role = own.includes(clip.id) ? 'own' : 'partner';
      touch(draft, clip.id, role);
      if (speedOf(clip) !== speed || Math.abs(clip.duration - length) > TIME_EPSILON)
        changed = true;
      if (clip.kind === 'element') clip.media.speed = speed;
      else {
        clip.speed = speed;
        if (edit.keepPitch !== undefined) clip.keepPitch = edit.keepPitch;
      }
      clip.duration = length;
      fitFades(clip, length);
    }
  }
  if (!changed && edit.keepPitch === undefined) refuse('Nothing to change');
  const name = quoted(draft, placeOf(draft, own[0]!).clip);
  return {
    label: `Speed ${percent(speed)} ${name}`,
    select: own,
    ...(cutShort ? { cutShort: true as const } : {}),
  };
}
