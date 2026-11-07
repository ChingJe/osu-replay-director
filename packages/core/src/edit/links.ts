/**
 * Links between a video clip and an audio clip: where a clip's content starts (its origin), how
 * far a linked pair is out of sync, which pairs are natural, and which gameplay audio belongs to
 * which gameplay clip.
 */

import { clipEnd, clipPlaces, TIME_EPSILON } from './clips.ts';
import type { AudioClip, EditTimeline, Link, VideoClip } from './edit-timeline.ts';

/**
 * A clip's **origin**: the video time its source's time 0 falls on.
 * - gameplay clips and gameplay audio of the play: `start − inPoint / clockRate`;
 * - cards, media audio and element clips: `start − inPoint` (an element's `media.inPoint`, which
 *   moves with trims and splits even for elements that draw nothing from a file);
 * - songs: `start − inPoint` at their own speed, `start − inPoint / clockRate` at the play's;
 * - failure effects and their audio: `start`.
 * Trimming and splitting move `start` and `inPoint` together, so they never change an origin.
 */
export function clipOrigin(clip: Readonly<VideoClip | AudioClip>, clockRate: number): number {
  switch (clip.kind) {
    case 'gameplay':
      return clip.start - clip.inPoint / clockRate;
    case 'gameplayAudio':
      return clip.part === 'play' ? clip.start - clip.inPoint / clockRate : clip.start;
    case 'scene':
    case 'media':
      return clip.start - clip.inPoint;
    case 'element':
      return clip.start - clip.media.inPoint;
    case 'song':
      return clip.start - (clip.speed === 'play' ? clip.inPoint / clockRate : clip.inPoint);
    case 'fail':
      return clip.start;
  }
}

/**
 * Whether a video clip and an audio clip are a natural pair of one source, linked with `sync` 0:
 * a gameplay clip and gameplay audio of the play, a failure effect and the failure's audio, a
 * clip of a video element and the sound of that same element.
 */
export function isNaturalPair(video: Readonly<VideoClip>, audio: Readonly<AudioClip>): boolean {
  switch (video.kind) {
    case 'gameplay':
      return audio.kind === 'gameplayAudio' && audio.part === 'play';
    case 'fail':
      return audio.kind === 'gameplayAudio' && audio.part === 'fail';
    case 'element':
      return (
        audio.kind === 'media' &&
        audio.source.kind === 'element' &&
        audio.source.elementId === video.elementId
      );
    case 'scene':
      return false;
  }
}

/** The offset of two linked clips: `origin(video) − origin(audio) − sync`, ms. */
export function pairOffset(
  video: Readonly<VideoClip>,
  audio: Readonly<AudioClip>,
  sync: number,
  clockRate: number,
): number {
  return clipOrigin(video, clockRate) - clipOrigin(audio, clockRate) - sync;
}

/**
 * How far the link `linkId` is out of sync, ms (`origin(video) − origin(audio) − sync`): positive
 * when the video's content is late against the sound's. Less than half a frame either way is in
 * sync. Throws a `RangeError` when there is no such link or it names a missing clip.
 */
export function linkOffset(timeline: Readonly<EditTimeline>, linkId: string): number {
  const link = timeline.links.find((candidate) => candidate.id === linkId);
  if (link === undefined) throw new RangeError(`No link ${linkId}`);
  const { video, audio } = linkedClips(timeline, link);
  return pairOffset(video, audio, link.sync, timeline.clockRate);
}

/** The two clips of `link`; throws a `RangeError` when one is missing or of the wrong side. */
function linkedClips(
  timeline: Readonly<EditTimeline>,
  link: Readonly<Link>,
): { video: VideoClip; audio: AudioClip } {
  const places = clipPlaces(timeline);
  const video = places.get(link.video);
  const audio = places.get(link.audio);
  if (video?.kind !== 'video' || audio?.kind !== 'audio') {
    throw new RangeError(`Link ${link.id} does not join a video clip and an audio clip`);
  }
  return { video: video.clip, audio: audio.clip };
}

/**
 * The gameplay clip a gameplay audio clip of the play belongs to: the one it is linked to, when
 * they are in sync (offset under half a frame of `frameMs`) and have the same `start`, `inPoint`
 * and `outPoint` (within `TIME_EPSILON`). Such a pair is mixed across the gameplay clip's
 * transitions (crossfades, fast-forward silence…); audio without one plays as a clip of its own.
 * Null for any other audio clip, or one that does not belong. A caller that asks for many clips
 * passes the time line's `places` (`clipPlaces`) so that they are not built again for each.
 */
export function gameplayAudioPair(
  timeline: Readonly<EditTimeline>,
  audioClipId: string,
  frameMs: number,
  places: ReturnType<typeof clipPlaces> = clipPlaces(timeline),
): string | null {
  const link = timeline.links.find((candidate) => candidate.audio === audioClipId);
  if (link === undefined) return null;
  const audio = places.get(audioClipId);
  const video = places.get(link.video);
  if (audio?.kind !== 'audio' || video?.kind !== 'video') return null;
  const sound = audio.clip;
  const picture = video.clip;
  if (sound.kind !== 'gameplayAudio' || sound.part !== 'play' || picture.kind !== 'gameplay') {
    return null;
  }
  const same = (a: number, b: number): boolean => Math.abs(a - b) <= TIME_EPSILON;
  if (
    !same(sound.start, picture.start) ||
    !same(sound.inPoint, picture.inPoint) ||
    !same(sound.outPoint, picture.outPoint)
  ) {
    return null;
  }
  const offset = pairOffset(picture, sound, link.sync, timeline.clockRate);
  return Math.abs(offset) < frameMs / 2 ? picture.id : null;
}

/**
 * The clips linked to those of `ids` that `ids` does not list: what an edit that is not `alone`
 * takes along. The interface uses it to show what moves with a clip and to leave it out of the
 * snap targets.
 */
export function linkedPartners(
  timeline: Readonly<EditTimeline>,
  ids: Iterable<string>,
): Set<string> {
  const listed = new Set(ids);
  const partners = new Set<string>();
  for (const link of timeline.links) {
    if (listed.has(link.video) && !listed.has(link.audio)) partners.add(link.audio);
    if (listed.has(link.audio) && !listed.has(link.video)) partners.add(link.video);
  }
  return partners;
}

/**
 * Whose fades follow a clip's. `partner`: the clip is in a link whose fades are linked, the pair
 * is in sync (offset under half a frame) and both clips start and end together (within half a
 * frame): setting one clip's fade sets the other's. `apart`: the link's fades are linked but the
 * pair is out of sync or of another length, so the clips' fades are separate for now. Null: the
 * clip is in no link, or its link's fades are not linked.
 */
export type FadeLink = { kind: 'partner' | 'apart'; clip: string; link: string };

/** The `FadeLink` of clip `clipId`; `places` as for `gameplayAudioPair`. */
export function fadeLinkOf(
  timeline: Readonly<EditTimeline>,
  clipId: string,
  frameMs: number,
  places: ReturnType<typeof clipPlaces> = clipPlaces(timeline),
): FadeLink | null {
  const link = timeline.links.find(
    (candidate) => candidate.video === clipId || candidate.audio === clipId,
  );
  if (link === undefined || !link.fadesLinked) return null;
  const video = places.get(link.video);
  const audio = places.get(link.audio);
  if (video?.kind !== 'video' || audio?.kind !== 'audio') return null;
  const rate = timeline.clockRate;
  const half = frameMs / 2;
  const together =
    Math.abs(pairOffset(video.clip, audio.clip, link.sync, rate)) < half &&
    Math.abs(video.clip.start - audio.clip.start) < half &&
    Math.abs(clipEnd(video.clip, rate) - clipEnd(audio.clip, rate)) < half;
  return {
    kind: together ? 'partner' : 'apart',
    clip: link.video === clipId ? link.audio : link.video,
    link: link.id,
  };
}
