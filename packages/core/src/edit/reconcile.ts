/**
 * A layout change carried into the time line (`reconcileElementClips`): the clips of an element
 * follow what the layout says of it. Its default place, turn and opacity go into the clips that
 * have no keyframes on them; an element hidden by the layout has its clips (and its sound)
 * disabled, and shown again, enabled; one shown that has no clip gets a track with clips by the
 * rules of a new time line; one removed loses its clips and sounds.
 */

import { copyData } from '../field-checks.ts';
import type { PlacedElement, VideoLayout } from '../layout/layout.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import { clipPlaces } from './clips.ts';
import type { Appearances } from './play-facts.ts';
import type {
  AudioClip,
  EditTimeline,
  ElementClip,
  PlayfieldClip,
  Link,
  MediaAudioClip,
  VideoClip,
  VideoTrack,
} from './edit-timeline.ts';
import {
  AUDIO_DEFAULTS,
  CATEGORY_GROUPS,
  audioTrack,
  elementCategory,
  elementClips,
  hasSound,
  videoTrack,
} from './element-tracks.ts';
import { takenIds, uniqueId } from './ids.ts';
import { EDIT_LIMITS } from './limits.ts';
import { linkOf, withoutClips } from './links.ts';
import { structureTracks } from './structure-tracks.ts';

/**
 * The clips an element's own clips are laid over (`elementClips`): the playfield track's and the
 * cards track's, in time order, leaving out disabled ones (a card that is off: its time is empty).
 * Empty without those tracks.
 */
function structureClips(timeline: Readonly<EditTimeline>): VideoClip[] {
  const { playfield, cards } = structureTracks(timeline);
  return timeline.video
    .filter((track) => track.id === playfield || track.id === cards)
    .flatMap((track) => track.clips)
    .filter((clip) => !clip.disabled)
    .sort((a, b) => a.start - b.start);
}

/** A transform's place, turn and opacity from the layout where nothing is keyed on them. */
function followLayout(
  transform: VideoClip['transform'],
  element: Pick<PlacedElement, 'rect' | 'rotation' | 'opacity'>,
): void {
  transform.rect = element.rect === null ? null : { ...element.rect };
  if (transform.rotation.keys.length === 0) transform.rotation.value = element.rotation;
  if (transform.opacity.keys.length === 0) transform.opacity.value = element.opacity;
}

/** The elements some clip of `timeline` shows or plays (pictures and media sounds). */
function elementsInUse(timeline: Readonly<EditTimeline>): Set<string> {
  const used = new Set<string>();
  for (const track of timeline.video) {
    for (const clip of track.clips) if (clip.kind === 'element') used.add(clip.elementId);
  }
  for (const track of timeline.audio) {
    for (const clip of track.clips) {
      if (clip.kind === 'media' && clip.source.kind === 'element') used.add(clip.source.elementId);
    }
  }
  return used;
}

/**
 * `layout` after an edit took the last clip of some element off the time line (`before` to
 * `after`): the layout then says what the time line shows, so that an element the video does not
 * show is not "in the video" anywhere else (the library, a saved layout preset). One of the user's own
 * (text, a picture, a video, a logo) is deleted, as the monitor's Delete does; a built-in one is
 * hidden, so that the library offers it again. `layout` itself when no element lost its last
 * clip.
 */
export function layoutAfterClipsLeft(
  layout: Readonly<VideoLayout>,
  before: Readonly<EditTimeline>,
  after: Readonly<EditTimeline>,
): VideoLayout {
  const was = elementsInUse(before);
  const now = elementsInUse(after);
  const left = (element: Readonly<PlacedElement>): boolean =>
    element.type !== 'playfield' && was.has(element.id) && !now.has(element.id);
  if (!layout.elements.some(left)) return layout as VideoLayout;
  return {
    elements: layout.elements.flatMap((element) => {
      if (!left(element)) return [element];
      if (ELEMENT_TYPE_INFO[element.type].userAdded) return [];
      return [element.visible ? { ...element, visible: false } : element];
    }),
  };
}

/** The sound clips of an element (media sounds that take their file from it). */
function soundsOf(timeline: Readonly<EditTimeline>, elementId: string): MediaAudioClip[] {
  return timeline.audio.flatMap((track) =>
    track.clips.filter(
      (clip): clip is MediaAudioClip =>
        clip.kind === 'media' &&
        clip.source.kind === 'element' &&
        clip.source.elementId === elementId,
    ),
  );
}

/**
 * Removes the clips `gone` (and the links that name them) from `timeline`, in place; the tracks
 * they leave empty go too, and so do the groups left without tracks.
 */
export function removeClipsAndEmptyTracks(timeline: EditTimeline, gone: ReadonlySet<string>): void {
  if (gone.size === 0) return;
  timeline.links = withoutClips(timeline.links, gone);
  const emptied = new Set<string>();
  for (const track of [...timeline.video, ...timeline.audio]) {
    const kept = (track.clips as (VideoClip | AudioClip)[]).filter((clip) => !gone.has(clip.id));
    if (kept.length === track.clips.length) continue;
    (track as { clips: (VideoClip | AudioClip)[] }).clips = kept;
    if (kept.length === 0) emptied.add(track.id);
  }
  timeline.video = timeline.video.filter((track) => !emptied.has(track.id));
  timeline.audio = timeline.audio.filter((track) => !emptied.has(track.id));
  const used = new Set(
    [...timeline.video, ...timeline.audio].flatMap((track) =>
      track.group === null ? [] : [track.group],
    ),
  );
  timeline.groups = timeline.groups.filter((group) => used.has(group.id));
}

/** The sound track of a video element's `clips`: a media clip per picture, each linked to it. */
function addSound(
  timeline: EditTimeline,
  element: Readonly<PlacedElement>,
  key: string,
  clips: readonly ElementClip[],
  taken: Set<string>,
): void {
  if (clips.length === 0 || timeline.audio.length >= EDIT_LIMITS.audioTracks) return;
  const name = element.name ?? ELEMENT_TYPE_INFO[element.type].name;
  const sounds = clips.map((clip, n): MediaAudioClip => {
    const sound: MediaAudioClip = {
      id: uniqueId(taken, `${key}-audio-${n + 1}`),
      kind: 'media',
      start: clip.start,
      ...AUDIO_DEFAULTS,
      disabled: clip.disabled,
      volume: [],
      source: { kind: 'element', elementId: element.id },
      inPoint: clip.media.inPoint,
      duration: clip.duration,
      stream: 0,
      loop: element.options.loop !== false,
    };
    const link: Link = {
      id: uniqueId(taken, `link-${clip.id}`),
      clips: [clip.id, sound.id].sort(),
      fadesLinked: true,
    };
    timeline.links.push(link);
    return sound;
  });
  timeline.audio.push(audioTrack(uniqueId(taken, `${key}-audio`), name, sounds));
  timeline.links.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Where a new element track goes in the video list: under the playfield track when the layout
 * draws the element before the playfield; else in the folder of its category when the time line
 * has it (as its last member); else, for what the user adds, on top, and for the HUD and the
 * widgets just under the cards track (on top without one).
 */
function placeTrack(
  timeline: EditTimeline,
  track: VideoTrack,
  element: Readonly<PlacedElement>,
  below: boolean,
): void {
  const { playfield, cards } = structureTracks(timeline);
  if (below) {
    const at = timeline.video.findIndex((entry) => entry.id === playfield);
    timeline.video.splice(at < 0 ? 0 : at, 0, track);
    return;
  }
  const category = elementCategory(element);
  const folder = CATEGORY_GROUPS[category];
  const group = timeline.groups.find((entry) => entry.id === folder.id && entry.kind === 'video');
  if (group !== undefined) {
    let last = -1;
    timeline.video.forEach((entry, index) => {
      if (entry.group === group.id) last = index;
    });
    track.group = group.id;
    timeline.video.splice(last + 1, 0, track);
    return;
  }
  const under = timeline.video.findIndex((entry) => entry.id === cards);
  if (category !== 'overlays' && under >= 0) timeline.video.splice(under, 0, track);
  else timeline.video.push(track);
}

/**
 * `timeline` after the layout changed from `previous` to `layout` (see the module's notes). The
 * input is not changed. Elements in `layout` that `previous` does not have count as new. A new
 * element seen only at times (`appears`, the play facts') gets clips only over those times.
 */
export function reconcileElementClips(
  timeline: Readonly<EditTimeline>,
  layout: Readonly<VideoLayout>,
  previous: Readonly<VideoLayout> | null,
  appears: Appearances,
): EditTimeline {
  const result = copyData(timeline) as EditTimeline;
  const rate = result.clockRate;
  const present = new Map(layout.elements.map((element) => [element.id, element]));
  const before = new Map((previous?.elements ?? []).map((element) => [element.id, element]));

  // Elements the layout no longer has lose their clips and sounds.
  const gone = new Set<string>();
  for (const [id, place] of clipPlaces(result)) {
    if (
      place.kind === 'video' &&
      place.clip.kind === 'element' &&
      !present.has(place.clip.elementId)
    )
      gone.add(id);
    if (
      place.kind === 'audio' &&
      place.clip.kind === 'media' &&
      place.clip.source.kind === 'element' &&
      !present.has(place.clip.source.elementId)
    )
      gone.add(id);
  }
  removeClipsAndEmptyTracks(result, gone);

  /** Whether the layout's place, turn or opacity of `element` differ from what `previous` had. */
  const placeChanged = (element: Readonly<PlacedElement>): boolean => {
    const was = before.get(element.id);
    return (
      was === undefined ||
      JSON.stringify([was.rect, was.rotation, was.opacity]) !==
        JSON.stringify([element.rect, element.rotation, element.opacity])
    );
  };

  const playfield = layout.elements.find((element) => element.type === 'playfield');
  if (playfield !== undefined && placeChanged(playfield)) {
    for (const track of result.video) {
      for (const clip of track.clips) {
        if (clip.kind === 'playfield') followLayout((clip as PlayfieldClip).transform, playfield);
      }
    }
  }

  const taken = takenIds(result);
  const playfieldAt = layout.elements.findIndex((element) => element.type === 'playfield');
  layout.elements.forEach((element, index) => {
    if (element.type === 'playfield') return;
    const clips = result.video.flatMap((track) =>
      track.clips.filter(
        (clip): clip is ElementClip => clip.kind === 'element' && clip.elementId === element.id,
      ),
    );
    const sounds = soundsOf(result, element.id);
    const was = before.get(element.id);
    // An element is new to the time line when the layout did not have it, or had it hidden.
    const isNew = previous === null || was === undefined || !was.visible;
    if (clips.length > 0) {
      let disabled: boolean | null = null;
      if (was?.visible === true && !element.visible) disabled = true;
      else if (isNew && element.visible && clips.every((clip) => clip.disabled)) disabled = false;
      if (disabled !== null) {
        for (const clip of [...clips, ...sounds]) clip.disabled = disabled;
      }
      if (placeChanged(element)) for (const clip of clips) followLayout(clip.transform, element);
      // A sound is added or taken out only when the element is new or its audio option changed
      // (a sound the user deleted does not come back with an unrelated change).
      const audioChanged = was === undefined || was.options.audio !== element.options.audio;
      if (element.type === 'video' && audioChanged) {
        if (hasSound(element) && sounds.length === 0) {
          addSound(result, element, `element-${index + 1}`, clips, taken);
        } else if (!hasSound(element) && sounds.length > 0) {
          removeClipsAndEmptyTracks(result, new Set(sounds.map((sound) => sound.id)));
        }
      }
      return;
    }
    // An element the user took every clip of stays without them.
    if (!element.visible || !isNew) return;
    const key = uniqueId(taken, `element-${index + 1}`);
    // Not over a card that is off: its time is empty.
    const made = elementClips(element, key, structureClips(result), rate, appears[element.type]);
    if (made.length === 0 || result.video.length >= EDIT_LIMITS.videoTracks) return;
    for (const clip of made) {
      clip.id = uniqueId(taken, clip.id);
      followLayout(clip.transform, element);
    }
    const track = videoTrack(
      key,
      element.name ?? ELEMENT_TYPE_INFO[element.type].name,
      made,
    ) as VideoTrack;
    placeTrack(result, track, element, playfieldAt >= 0 && index < playfieldAt);
    if (hasSound(element)) addSound(result, element, key, made, taken);
  });
  return result;
}

/**
 * `timeline` with the clips of the video element `elementId` made one clip of `duration` ms
 * from `start`, free of the playfield (a video put on the time line plays once from its start
 * instead of covering the play). The sound that came with the clip, linked to it, gets the same
 * start and length, so that the two stay together. The other clips of the element and their
 * sounds are taken out. The input is not changed; a time line without clips of the element is
 * returned as a copy.
 */
export function placeElementClip(
  timeline: Readonly<EditTimeline>,
  elementId: string,
  start: number,
  duration: number,
): EditTimeline {
  const result = copyData(timeline) as EditTimeline;
  const clips = result.video.flatMap((track) =>
    track.clips.filter(
      (clip): clip is ElementClip => clip.kind === 'element' && clip.elementId === elementId,
    ),
  );
  const [kept, ...others] = clips.sort((a, b) => a.start - b.start);
  if (kept === undefined) return result;
  const otherIds = new Set(others.map((clip) => clip.id));
  const gone = new Set(otherIds);
  // The sounds linked to a clip: the audio clips of its link.
  const sounds = new Set(result.audio.flatMap((track) => track.clips.map((clip) => clip.id)));
  const soundsOf = (clip: string): string[] =>
    (linkOf(result, clip)?.clips ?? []).filter((id) => sounds.has(id));
  for (const id of otherIds) for (const sound of soundsOf(id)) gone.add(sound);
  removeClipsAndEmptyTracks(result, gone);
  kept.start = start;
  kept.duration = duration;
  kept.media = { ...kept.media, inPoint: 0 };
  const partners = new Set(soundsOf(kept.id));
  for (const track of result.audio) {
    for (const clip of track.clips) {
      if (!partners.has(clip.id) || clip.kind !== 'media') continue;
      clip.start = start;
      clip.duration = duration;
      clip.inPoint = 0;
    }
  }
  return result;
}
