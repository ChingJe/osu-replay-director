/**
 * The edits of whole clips: move (and nudge), enable and disable, delete, and add. Each takes
 * its partners along (the clips linked to a listed one) unless `alone`, and keeps every refusal
 * that names the clip in the way.
 */

import { TIME_EPSILON } from '../clips.ts';
import { checkAudioClip, checkVideoClip } from '../check-clips.ts';
import type { AudioClip, AudioTrack, Link, VideoClip, VideoTrack } from '../edit-timeline.ts';
import { firstProblem, copyData } from '../../field-checks.ts';
import { EDIT_LIMITS } from '../limits.ts';
import {
  allIds,
  clipName,
  endOf,
  findTrack,
  moved,
  newId,
  placeOf,
  quoted,
  refuse,
  removeClips,
  snap,
  sortLinks,
  touch,
  touchTrack,
  trackLabel,
  withPartners,
} from './draft.ts';
import type { AnyClip, Draft } from './draft.ts';
import { isWholeLink } from '../links.ts';
import { refuseClip } from './geometry.ts';
import type { Outcome } from './outcome.ts';
import type { NewClip, TimelineEdit } from './timeline-edit.ts';

/** `‘A’`, or `3 clips` for a label. */
function describe(draft: Draft, ids: readonly string[]): string {
  return ids.length === 1 ? quoted(draft, placeOf(draft, ids[0]!).clip) : `${ids.length} clips`;
}

/** Moves the clips by `delta` ms, and the one clip of a single-clip move to `toTrack`. */
export function moveClips(
  draft: Draft,
  edit: Extract<TimelineEdit, { op: 'move' | 'nudge' }>,
): Outcome {
  const frame = draft.ctx.frameMs;
  const delta = edit.op === 'move' ? snap(draft, edit.delta) : edit.frames * frame;
  const toTrack = edit.op === 'move' ? edit.toTrack : undefined;
  const { own, partners } = withPartners(draft, edit.clips, edit.alone);
  if (toTrack !== undefined && own.length !== 1) {
    refuse('Only one clip at a time can move to another track');
  }
  const sameTrack = toTrack === undefined || placeOf(draft, own[0]!).track.id === toTrack;
  if (delta === 0 && sameTrack) refuse('Nothing to move');
  const moving = new Set([...own, ...partners]);
  // A whole link is named by one clip, not counted.
  const label = isWholeLink(draft.tl, own)
    ? quoted(draft, placeOf(draft, own[own.length - 1]!).clip)
    : describe(draft, own);
  let destination: VideoTrack | AudioTrack | null = null;
  for (const id of moving) {
    const role = partners.includes(id) ? 'partner' : 'own';
    const { clip, track } = touch(draft, id, role);
    const target = id === own[0] && toTrack !== undefined ? findTrack(draft, toTrack) : track;
    if (target.kind !== track.kind) refuse('A clip can only move to a track of its own kind');
    const start = clip.start + delta;
    if (start < -TIME_EPSILON) {
      refuseClip(draft, clip, role, 'would start before the beginning of the video');
    }
    if (target !== track) {
      touchTrack(draft, target);
      destination = target;
      continue;
    }
    const from = Math.min(clip.start, start);
    const to = Math.max(endOf(draft, clip), start + endOf(draft, clip) - clip.start);
    const blocker = track.clips.find(
      (other) =>
        !moving.has(other.id) &&
        other.start < to - TIME_EPSILON &&
        endOf(draft, other) > from + TIME_EPSILON,
    );
    if (blocker !== undefined) {
      const onTrack = trackLabel(draft.tl, track);
      refuseClip(
        draft,
        clip,
        role,
        `would run into ${quoted(draft, blocker)}${role === 'own' ? ` (on ${onTrack})` : ''}`,
      );
    }
  }
  for (const id of moving) placeOf(draft, id).clip.start += delta;
  if (destination !== null) {
    const { clip, track } = placeOf(draft, own[0]!);
    const list: AnyClip[] = track.clips;
    list.splice(list.indexOf(clip), 1);
    (destination.clips as AnyClip[]).push(clip);
    draft.tracks.add(destination.id);
    moved(draft);
  }
  const verb = edit.op === 'nudge' ? 'Nudge' : 'Move';
  const where = destination === null ? '' : ` to ${trackLabel(draft.tl, destination)}`;
  // The link of a clip dragged by itself stays selected, the clip dragged last.
  return { label: `${verb} ${label}${where}`, select: edit.alone ? own : [...partners, ...own] };
}

/** Enables or disables the clips (and their partners). */
export function setEnabled(
  draft: Draft,
  ids: readonly string[],
  enabled: boolean,
  alone: boolean,
): Outcome {
  const { own, partners } = withPartners(draft, ids, alone);
  for (const id of [...own, ...partners]) {
    touch(draft, id, partners.includes(id) ? 'partner' : 'own').clip.disabled = !enabled;
  }
  return { label: `${enabled ? 'Enable' : 'Disable'} ${describe(draft, own)}`, select: own };
}

/** Deletes the clips (and their partners); `alone` leaves the partners, unlinked. */
export function deleteClips(draft: Draft, ids: readonly string[], alone: boolean): Outcome {
  const { own, partners } = withPartners(draft, ids, alone);
  const label = describe(draft, own);
  for (const id of [...own, ...partners])
    touch(draft, id, partners.includes(id) ? 'partner' : 'own');
  removeClips(draft, new Set([...own, ...partners]));
  return { label: `Delete ${label}`, select: [] };
}

const VIDEO_KINDS = ['background', 'playfield', 'scene', 'fail', 'element'];
const AUDIO_KINDS = ['gameplayAudio', 'song', 'media'];

/**
 * Puts `input` on the track `trackId` as a new clip: refuses a locked track, a clip of a kind the
 * track does not take, the clip limit and an invalid clip. Nothing else is added with it.
 */
export function pushClip(draft: Draft, trackId: string, input: NewClip): AnyClip {
  const track = findTrack(draft, trackId);
  if (track.locked) refuse(`${trackLabel(draft.tl, track)} is locked`);
  const kinds = track.kind === 'video' ? VIDEO_KINDS : AUDIO_KINDS;
  if (!kinds.includes(input.kind))
    refuse(`A ${input.kind} clip does not go on ${trackLabel(draft.tl, track)}`);
  const total = [...draft.tl.video, ...draft.tl.audio].reduce((sum, t) => sum + t.clips.length, 0);
  if (total >= EDIT_LIMITS.clips) refuse(`A time line holds at most ${EDIT_LIMITS.clips} clips`);
  const taken = allIds(draft);
  const id = newId(draft, input.kind, taken);
  const clip = { ...copyData(input), id } as AnyClip;
  const problem = firstProblem(() => {
    if (track.kind === 'video') checkVideoClip(clip, 'clip', { keys: 0 }, draft.tl.clockRate);
    else checkAudioClip(clip, 'clip', draft.tl.clockRate);
  });
  if (problem !== null) refuse(`That clip is not valid: ${problem}`);
  touchTrack(draft, track);
  (track.clips as AnyClip[]).push(clip);
  draft.touched.add(id);
  moved(draft);
  return clip;
}

/** Adds a clip to a track; a video element with sound also gets its sound, on a new audio track, linked. */
export function addClip(draft: Draft, trackId: string, input: NewClip): Outcome {
  const clip = pushClip(draft, trackId, input);
  if (clip.kind === 'element') addElementSound(draft, clip, allIds(draft));
  return { label: `Add ${clipName(draft, clip)}`, select: [clip.id] };
}

/** The sound of a video element's clip: a media sound clip of the element on a new audio track, linked (sync 0). */
function addElementSound(
  draft: Draft,
  clip: VideoClip & { kind: 'element' },
  taken: Set<string>,
): void {
  const element = draft.layout.elements.find((e) => e.id === clip.elementId);
  if (element?.type !== 'video' || element.options.audio !== 'mix') return;
  if (draft.tl.audio.length >= EDIT_LIMITS.audioTracks) {
    refuse(
      `A time line holds at most ${EDIT_LIMITS.audioTracks} audio tracks, and this video's sound needs one; delete an audio track first`,
    );
  }
  const sound: AudioClip = {
    id: newId(draft, `${clip.id}-sound`, taken),
    kind: 'media',
    start: clip.start,
    disabled: clip.disabled,
    name: null,
    gainDb: 0,
    fadeInMs: 0,
    fadeOutMs: 0,
    volume: [],
    source: { kind: 'element', elementId: clip.elementId },
    inPoint: clip.media.inPoint,
    duration: clip.duration,
    stream: 0,
    loop: false,
    speed: clip.media.speed,
    keepPitch: true,
  };
  const audio: AudioTrack = {
    id: newId(draft, 'audio', taken),
    kind: 'audio',
    name: '',
    group: null,
    locked: false,
    muted: false,
    volumeDb: 0,
    stems: { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 },
    clips: [sound],
  };
  draft.tl.audio.push(audio);
  const link: Link = {
    id: newId(draft, `link-${clip.id}`, taken),
    clips: [clip.id, sound.id].sort(),
    fadesLinked: true,
  };
  draft.tl.links.push(link);
  sortLinks(draft);
  draft.touched.add(sound.id);
  moved(draft);
}
