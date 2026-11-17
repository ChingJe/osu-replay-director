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
import { hasSpeed, noSpeedReason, speedOf } from '../clip-speed.ts';
import type { SpeedClip } from '../clip-speed.ts';
import { CLIP_SPEED_LIMITS, MIN_CLIP_MS } from '../limits.ts';
import { endOf, partnersOf, placeOf, quoted, refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import { seconds } from './geometry.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

function inPointOf(clip: Readonly<SpeedClip>): number {
  return clip.kind === 'element' ? clip.media.inPoint : clip.inPoint;
}

/** The video element behind a clip's file: the clip's own, or the one a media sound plays the sound of. */
function elementOf(draft: Draft, clip: Readonly<SpeedClip>) {
  const id =
    clip.kind === 'element'
      ? clip.elementId
      : clip.source.kind === 'element'
        ? clip.source.elementId
        : null;
  return draft.layout.elements.find((candidate) => candidate.id === id);
}

/** The file ms a clip's file has, or undefined when it is not known or the clip loops (no end to reach). */
function fileLimit(draft: Draft, clip: Readonly<SpeedClip>): number | undefined {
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
function roomBefore(draft: Draft, clip: Readonly<SpeedClip>): number {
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
function unitsOf(draft: Draft, ids: readonly string[], alone: boolean): SpeedClip[][] {
  const seen = new Set<string>();
  const units: SpeedClip[][] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    const own = placeOf(draft, id).clip;
    if (!hasSpeed(draft.layout, own)) {
      refuse(`${quoted(draft, own)} has no speed: ${noSpeedReason(draft.layout, own)}`);
    }
    const unit: SpeedClip[] = [own];
    seen.add(id);
    if (!alone) {
      for (const partner of partnersOf(draft, id)) {
        const clip = placeOf(draft, partner).clip;
        if (seen.has(partner) || !hasSpeed(draft.layout, clip)) continue;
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
  /** Sets the pitch of a sound clip when asked; true when that changed it. */
  const setPitch = (clip: SpeedClip): boolean => {
    if (
      clip.kind !== 'media' ||
      edit.keepPitch === undefined ||
      clip.keepPitch === edit.keepPitch
    ) {
      return false;
    }
    clip.keepPitch = edit.keepPitch;
    return true;
  };
  for (const unit of unitsOf(draft, own, edit.alone)) {
    const [first] = unit;
    // The same speed asked chained changes no length: the geometry stays as it is (a clip held
    // past the end of its file, a length off the frame grid), and only the pitch may change.
    if (mode === 'chained' && unit.every((clip) => speedOf(clip) === speed)) {
      for (const clip of unit) {
        touch(draft, clip.id, own.includes(clip.id) ? 'own' : 'partner');
        if (setPitch(clip)) changed = true;
      }
      continue;
    }
    const old = endOf(draft, first!) - first!.start;
    const wanted = typeof mode === 'object' ? mode.duration : (old * speedOf(first!)) / speed;
    const asked = Math.round(wanted / frame) * frame;
    let length = asked;
    for (const clip of unit) {
      // What is in the way only stops a clip from growing: one already past it is not cut back.
      let cap = roomBefore(draft, clip);
      const size = fileLimit(draft, clip);
      if (size !== undefined) {
        const left = Math.max(0, size - inPointOf(clip)) / speed;
        cap = Math.min(cap, Math.floor(left / frame + 1e-9) * frame);
      }
      length = Math.min(length, Math.max(cap, clip.duration));
    }
    if (length < MIN_CLIP_MS - TIME_EPSILON) {
      refuse(
        `${quoted(draft, first!)} would be shorter than ${seconds(MIN_CLIP_MS)} at that speed`,
      );
    }
    if (length < asked - TIME_EPSILON) cutShort = true;
    for (const clip of unit) {
      touch(draft, clip.id, own.includes(clip.id) ? 'own' : 'partner');
      if (speedOf(clip) !== speed || Math.abs(clip.duration - length) > TIME_EPSILON) {
        changed = true;
      }
      if (clip.kind === 'element') clip.media.speed = speed;
      else clip.speed = speed;
      setPitch(clip);
      clip.duration = length;
      fitFades(clip, length);
    }
  }
  if (!changed) refuse('Nothing to change');
  const name = quoted(draft, placeOf(draft, own[0]!).clip);
  return {
    label: `Speed ${percent(speed)} ${name}`,
    select: own,
    ...(cutShort ? { cutShort: true as const } : {}),
  };
}
