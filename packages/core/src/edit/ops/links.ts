/**
 * The edits of links and of a join's transition: link two clips, unlink, move linked clips into
 * sync, and set a transition.
 */

import { checkJoinTransition } from '../check-clips.ts';
import type { AudioClip, Transition, VideoClip } from '../edit-timeline.ts';
import { firstProblem, copyData } from '../../field-checks.ts';
import { joinKind } from '../join-kind.ts';
import { clipOrigin, isNaturalPair, pairOffset } from '../links.ts';
import { EDIT_LIMITS } from '../limits.ts';
import { listed, newId, partnerOf, placeOf, quoted, refuse, sortLinks, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';

/** `+0.35 s` / `-0.35 s`. */
function signed(ms: number): string {
  return `${ms < 0 ? '-' : '+'}${(Math.abs(ms) / 1000).toFixed(2)} s`;
}

/** Links a video clip and an audio clip, neither linked yet. */
export function linkClips(draft: Draft, videoId: string, audioId: string): Outcome {
  const video = placeOf(draft, videoId);
  const audio = placeOf(draft, audioId);
  if (video.kind !== 'video' || audio.kind !== 'audio') {
    refuse('Select exactly one video clip and one audio clip to link them.');
  }
  for (const place of [video, audio]) {
    if (partnerOf(draft, place.clip.id) !== null) {
      refuse(`${quoted(draft, place.clip)} is already linked; unlink it first.`);
    }
  }
  if (draft.tl.links.length >= EDIT_LIMITS.links)
    refuse(`A time line holds at most ${EDIT_LIMITS.links} links`);
  const rate = draft.tl.clockRate;
  const v = video.clip as VideoClip;
  const a = audio.clip as AudioClip;
  // A natural pair is in sync when its files line up; any other pair is in sync as it is now.
  const sync = isNaturalPair(v, a) ? 0 : clipOrigin(v, rate) - clipOrigin(a, rate);
  const id = newId(draft, `link-${v.id}`);
  draft.tl.links.push({ id, video: v.id, audio: a.id, sync, fadesLinked: true });
  sortLinks(draft);
  const offset = pairOffset(v, a, sync, rate);
  const note =
    Math.abs(offset) >= draft.ctx.frameMs / 2 ? ` (out of sync by ${signed(offset)})` : '';
  return { label: `Link ${quoted(draft, v)} and ${quoted(draft, a)}${note}`, select: [v.id, a.id] };
}

/** Removes the link of a clip. */
export function unlinkClip(draft: Draft, clipId: string): Outcome {
  const { clip } = placeOf(draft, clipId);
  const partner = partnerOf(draft, clipId);
  if (partner === null) refuse(`${quoted(draft, clip)} is not linked`);
  const other = placeOf(draft, partner.clip).clip;
  draft.tl.links = draft.tl.links.filter((link) => link.id !== partner.link);
  return { label: `Unlink ${quoted(draft, clip)} from ${quoted(draft, other)}`, select: [clipId] };
}

/** Moves the sound of each out-of-sync link of the listed clips so that the pair is in sync. */
export function moveIntoSync(draft: Draft, ids: readonly string[]): Outcome {
  const own = listed(draft, ids);
  const links = new Set<string>();
  for (const id of own) {
    const partner = partnerOf(draft, id);
    if (partner !== null) links.add(partner.link);
  }
  if (links.size === 0) refuse('None of the selected clips is linked');
  const moved: string[] = [];
  const rate = draft.tl.clockRate;
  let name = '';
  for (const link of draft.tl.links) {
    if (!links.has(link.id)) continue;
    const video = placeOf(draft, link.video).clip as VideoClip;
    const audio = placeOf(draft, link.audio).clip as AudioClip;
    const offset = pairOffset(video, audio, link.sync, rate);
    if (Math.abs(offset) < draft.ctx.frameMs / 2) continue;
    // The sound's content origin follows its start one for one.
    touch(draft, audio.id, 'own').clip.start += offset;
    moved.push(audio.id);
    name = `${quoted(draft, audio)} into sync with ${quoted(draft, video)}`;
  }
  if (moved.length === 0) refuse('The linked clips are already in sync');
  return {
    label: moved.length === 1 ? `Move ${name}` : `Move ${moved.length} clips into sync`,
    select: moved,
  };
}

/**
 * Sets the transition into a gameplay clip or a card that makes a join with the clip on its left
 * (`joinKind`); it must be one that join can hold.
 */
export function setTransition(draft: Draft, clipId: string, transition: Transition): Outcome {
  const place = placeOf(draft, clipId);
  const { clip } = place;
  if (place.kind !== 'video' || (clip.kind !== 'gameplay' && clip.kind !== 'scene')) {
    refuse(`${quoted(draft, clip)} has no cut on its left to put a transition on`);
  }
  const before = place.track.clips[place.track.clips.indexOf(clip) - 1];
  const join = clip.transitionIn === null || before === undefined ? null : joinKind(before, clip);
  if (join === null) {
    refuse(`${quoted(draft, clip)} has no cut on its left to put a transition on`);
  }
  const problem = firstProblem(() => checkJoinTransition(transition, 'transition', join));
  if (problem !== null) refuse(`That transition is not valid: ${problem}`);
  touch(draft, clipId, 'own');
  clip.transitionIn = copyData(transition) as Transition;
  const kind = transition.kind === 'fastForward' ? 'fast-forward' : transition.kind;
  return { label: `Set ${kind} transition on ${quoted(draft, clip)}`, select: [clipId] };
}
