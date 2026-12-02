/**
 * Walking what a stored project or layout preset keeps of the looks of its clips, cards and
 * thumbnail, for the steps that upgrade them (`upgrade.ts`). The data is read from outside, so
 * nothing is assumed: whatever does not have the shape of a look is passed over as it is, and a
 * part that no step changes is the very same object afterwards.
 */

import { isPlainObject } from '../field-checks.ts';

/** What a step may change of one look. */
export interface StoredLook {
  /** The element type, the kind of card or `thumbnail`. */
  readonly type: string;
  readonly styleId: string;
  readonly options: Readonly<Record<string, unknown>>;
}

/** Gives the options a look is to have; the same object when it changes nothing. */
export type LookStep = (look: StoredLook) => Readonly<Record<string, unknown>>;

/** `look` (a stored object with a style and options) with `step` applied; the same object when nothing changes. */
function stepped(
  holder: Record<string, unknown>,
  type: string,
  step: LookStep,
): Record<string, unknown> {
  const { styleId, options } = holder;
  if (typeof styleId !== 'string' || !isPlainObject(options)) return holder;
  const next = step({ type, styleId, options });
  return next === options ? holder : { ...holder, options: next };
}

/** `clips` (a track's clips) with `step` applied to the elements and cards. */
export function stepClips(clips: unknown, step: LookStep): unknown {
  if (!Array.isArray(clips)) return clips;
  let changed = false;
  const next = clips.map((clip: unknown) => {
    if (!isPlainObject(clip)) return clip;
    const type = clip.kind === 'element' ? clip.type : clip.kind === 'scene' ? clip.scene : null;
    if (typeof type !== 'string') return clip;
    const result = stepped(clip, type, step);
    if (result !== clip) changed = true;
    return result;
  });
  return changed ? next : clips;
}

/** `tracks` (video tracks: a project's or a layout preset's) with `step` applied to their clips. */
export function stepTracks(tracks: unknown, step: LookStep): unknown {
  if (!Array.isArray(tracks)) return tracks;
  let changed = false;
  const next = tracks.map((track: unknown) => {
    if (!isPlainObject(track)) return track;
    const clips = stepClips(track.clips, step);
    if (clips === track.clips) return track;
    changed = true;
    return { ...track, clips };
  });
  return changed ? next : tracks;
}

/** `scenes` (the looks of new cards, by kind of card) with `step` applied. */
export function stepScenes(scenes: unknown, step: LookStep): unknown {
  if (!isPlainObject(scenes)) return scenes;
  let changed = false;
  const next: Record<string, unknown> = {};
  for (const [kind, choices] of Object.entries(scenes)) {
    if (!Array.isArray(choices)) {
      next[kind] = choices;
      continue;
    }
    const list = choices.map((choice: unknown) => {
      if (!isPlainObject(choice)) return choice;
      const result = stepped(choice, kind, step);
      if (result !== choice) changed = true;
      return result;
    });
    next[kind] = list;
  }
  return changed ? next : scenes;
}

/** The thumbnail design `thumbnail` with `step` applied to its style's options. */
export function stepThumbnail(thumbnail: unknown, step: LookStep): unknown {
  return isPlainObject(thumbnail) ? stepped(thumbnail, 'thumbnail', step) : thumbnail;
}
