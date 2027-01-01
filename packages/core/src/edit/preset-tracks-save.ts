/**
 * Saving the tracks of a time line into a layout preset (`layoutPresetTracksOf`).
 *
 * What is saved: every element clip and the user's sound clips of every track a layout preset
 * can carry (see `replaceableTrack`), as they are (a track whose eye is off is saved off), their
 * groups, and the links between two saved clips. The structure tracks (see `structure-tracks.ts`)
 * are saved as places only. The result is the data of `LayoutPresetTracks`: clip times as anchors.
 *
 * This is in `edit/` and not in `layout-presets/` because the time line's own code uses it and
 * `layout-presets/` builds on `edit/`, never the other way round.
 */

import { copyData } from '../field-checks.ts';
import { withoutKept } from '../styles/kept-options.ts';
import { SEEN_AT_TIMES } from './appearance.ts';
import { elementCategory } from './element-look.ts';
import { restingTransform } from './element-tracks.ts';
import type {
  AudioTrack,
  ClipTransform,
  EditTimeline,
  ElementClip,
  Group,
  MediaAudioClip,
  VideoClip,
  VideoTrack,
} from './edit-timeline.ts';
import { playSideSlots } from './play-side.ts';
import { anchorsOf, timelineStructure } from './preset-tracks.ts';
import { playfieldClipsOf } from './playfield-look.ts';
import { extentOfAll, playField, playOf, playsOf } from './plays.ts';
import type { PlayNumber } from './plays.ts';
import { sharedTimeAt } from './replay.ts';
import type {
  LayoutPresetAudioTrack,
  LayoutPresetElementClip,
  LayoutPresetMediaClip,
  LayoutPresetTrackPlace,
  LayoutPresetTracks,
  LayoutPresetVideoTrack,
} from './preset-tracks.ts';
import { clipsOf, slotsOf } from './settle-transitions.ts';
import {
  idOfPlay,
  replaceableTrack,
  STRUCTURE_IDS,
  structureTracks,
  structureTrackOf,
} from './structure-tracks.ts';
import { arrangementOf, isOfOnePlay } from './two-plays-sides.ts';
import type { StructureTracks } from './structure-tracks.ts';

interface Place {
  readonly role: LayoutPresetTrackPlace['role'];
  readonly play: PlayNumber;
}

const placesOf = (roles: readonly Place['role'][], plays: readonly PlayNumber[]): Place[] =>
  roles.flatMap((role) =>
    (role === 'playfield' || role === 'gameplayAudio' ? plays : ([1] as const)).map((play) => ({
      role,
      play,
    })),
  );

/** The video tracks that are places in a layout preset, bottom to top of a new time line. */
const VIDEO_ROLES = ['background', 'playfield', 'cards'] as const;
const AUDIO_ROLES = ['gameplayAudio', 'cardMusic'] as const;

/**
 * Puts the places of the structure's video tracks that `video` lacks (`structure` says which)
 * where a new time line has them, bottom to top: the background first, the playfield over it, the
 * cards over the playfield and the elements of the skin, the game and the application, under the
 * user's own (text, pictures, videos).
 */
function placeMissingRoles(
  video: LayoutPresetTracks['video'],
  structure: Readonly<StructureTracks>,
  places: readonly Place[],
  placeOf: (place: Place) => LayoutPresetTrackPlace,
): void {
  const indexOfRole = (role: string): number =>
    video.findLastIndex((entry) => 'role' in entry && entry.role === role);
  /** Whether the entry is a saved track of the user's own elements. */
  const isOverlay = (entry: LayoutPresetTracks['video'][number]): boolean =>
    !('role' in entry) && entry.clips.some((clip) => elementCategory(clip) === 'overlays');
  for (const { role, play } of places) {
    if (structureTrackOf(structure, role, play) !== null) continue;
    let at = 0;
    if (role !== 'background') {
      const below = indexOfRole(role === 'cards' || play === 2 ? 'playfield' : 'background');
      const fallback = indexOfRole('background');
      at = (below >= 0 ? below : fallback) + 1;
      if (role === 'cards') {
        while (at < video.length && !('role' in video[at]!) && !isOverlay(video[at]!)) at++;
      }
    }
    video.splice(at, 0, placeOf({ role, play }));
  }
}

/**
 * The transform the playfield's place carries: that of its first clip on the track `id`. A playfield
 * of two that has none there is where another track has it, else where a new video of two has it.
 */
function playfieldPlace(
  timeline: Readonly<EditTimeline>,
  play: PlayNumber,
  id: string | null,
): ClipTransform | undefined {
  const ofPlay = (clip: Readonly<VideoClip>) => clip.kind === 'playfield' && playOf(clip) === play;
  const own = timeline.video.find((track) => track.id === id)?.clips.find(ofPlay);
  if (own !== undefined) return own.transform as ClipTransform;
  if (timeline.others === undefined) return id === null ? restingTransform() : undefined;
  const elsewhere = playfieldClipsOf(timeline).find(ofPlay);
  if (elsewhere !== undefined) return elsewhere.transform;
  const place = arrangementOf(timeline)('').playfields.find((one) => one.play === play)!;
  const transform = restingTransform(place.rect);
  transform.crop.value = [...place.crop];
  return transform;
}

/**
 * The tracks part of a layout preset from `timeline`: see the module's notes. `frameMs` is the
 * project's frame length, the one anchors are rounded to. `skinNameOf` gives the name of the skin
 * a clip's mod icons are of (by the library id); a clip whose skin it knows no name of is saved
 * with text badges.
 */
export function layoutPresetTracksOf(
  timeline: Readonly<EditTimeline>,
  frameMs: number,
  skinNameOf: (skinId: string) => string | null = () => null,
): LayoutPresetTracks {
  const structure = structureTracks(timeline);
  const saved = new Set<string>();
  for (const track of [...timeline.video, ...timeline.audio]) {
    if (replaceableTrack(track, structure)) saved.add(track.id);
  }

  const where = timelineStructure(timeline);
  const timingOf = (clip: Readonly<ElementClip | MediaAudioClip>) =>
    anchorsOf(
      where,
      clip,
      frameMs,
      clip.kind === 'element' && isOfOnePlay(clip) ? playOf(clip) : null,
    );
  const plays = playsOf(timeline);
  const videoPlaces = placesOf(VIDEO_ROLES, plays);
  const savedIds = new Set<string>();
  const followers = playSideSlots(timeline);

  const trackOf = <T extends VideoTrack | AudioTrack>(track: T) => ({
    id: track.id,
    name: track.name,
    group: track.group,
    locked: track.locked,
  });

  const placeOf = ({ role, play }: Place): LayoutPresetTrackPlace => {
    const id = structureTrackOf(structure, role, play);
    const place: LayoutPresetTrackPlace = {
      role,
      id: id ?? idOfPlay(STRUCTURE_IDS[role], play),
      ...playField(play),
    };
    if (role !== 'playfield') return place;
    const transform = playfieldPlace(timeline, play, id);
    return transform === undefined ? place : { ...place, transform };
  };
  const video: LayoutPresetTracks['video'] = [];
  for (const track of timeline.video) {
    const place = videoPlaces.find(
      ({ role, play }) => structureTrackOf(structure, role, play) === track.id,
    );
    if (place !== undefined) {
      video.push(placeOf(place));
      continue;
    }
    if (!saved.has(track.id)) continue;
    // What is seen only at times (the skip button, the countdown) is saved as the fact that the
    // track has it: one clip over the whole play, cut to the times of the play it is laid on.
    const wholePlay = new Set<string>();
    const clips = track.clips.flatMap((clip): LayoutPresetElementClip[] => {
      if (clip.kind !== 'element') return [];
      const seenAtTimes = SEEN_AT_TIMES.includes(clip.type) && clip.replay !== null;
      if (seenAtTimes && where.gameplay !== null) {
        const known = `${clip.type}:${playOf(clip)}`;
        if (wholePlay.has(known)) return [];
        wholePlay.add(known);
      }
      savedIds.add(clip.id);
      // The player and beatmap values and the rows are the clip's own: a layout preset does not
      // keep them.
      const {
        start: _start,
        duration: _duration,
        player: _player,
        beatmap: _beatmap,
        rows: _rows,
        skinId,
        ...rest
      } = clip as ElementClip;
      // The skin of the mod icons is saved by its name; a skin the library has no name for is not saved.
      const skinName = skinId === undefined ? null : skinNameOf(skinId);
      return [
        {
          ...rest,
          // What the clip keeps for other versions of its style stays with the clip.
          options: withoutKept(rest.options),
          ...(skinName === null ? {} : { skinName }),
          replay:
            clip.replay === null
              ? null
              : {
                  offset:
                    clip.replay.inPoint -
                    (sharedTimeAt(timeline, clip.start, playOf(clip)) ??
                      extentOfAll(timeline).start),
                },
          timing:
            seenAtTimes && where.gameplay !== null
              ? {
                  start: { to: 'gameplayStart', offset: 0 },
                  end: { to: 'playEnd', offset: 0 },
                }
              : timingOf(clip),
        },
      ];
    });
    // The transitions between saved clips only, and not the play's fades: the rules write those.
    const keptIds = new Set(clips.map((clip) => clip.id));
    const out: LayoutPresetVideoTrack = {
      ...trackOf(track),
      kind: 'video',
      disabled: track.disabled,
      clips,
      transitions: track.transitions.filter(
        (transition) =>
          clipsOf(transition.at).every((id) => keptIds.has(id)) &&
          !slotsOf(transition.at).every((slot) => followers.has(slot)),
      ),
    };
    video.push(out);
  }
  // A structure track the time line lacks goes where a new time line has it, never at the bottom
  // (cards under the background would be hidden by it).
  placeMissingRoles(video, structure, videoPlaces, placeOf);

  const audio: LayoutPresetTracks['audio'] = [];
  const audioPlaces = placesOf(AUDIO_ROLES, plays);
  for (const track of timeline.audio) {
    const place = audioPlaces.find(
      ({ role, play }) => structureTrackOf(structure, role, play) === track.id,
    );
    if (place !== undefined) {
      audio.push(placeOf(place));
      continue;
    }
    if (!saved.has(track.id)) continue;
    const clips = track.clips.flatMap((clip): LayoutPresetMediaClip[] => {
      if (clip.kind !== 'media') return [];
      savedIds.add(clip.id);
      const { start: _start, duration: _duration, ...rest } = clip as MediaAudioClip;
      return [{ ...rest, timing: timingOf(clip) }];
    });
    const out: LayoutPresetAudioTrack = {
      ...trackOf(track),
      kind: 'audio',
      muted: track.muted,
      volumeDb: track.volumeDb,
      clips,
    };
    audio.push(out);
  }
  for (const place of audioPlaces.toReversed()) {
    if (structureTrackOf(structure, place.role, place.play) === null) audio.unshift(placeOf(place));
  }

  const kept = new Set([...video, ...audio].flatMap((entry) => ('group' in entry ? [entry] : [])));
  const groups: Group[] = [];
  for (const group of timeline.groups) {
    if ([...kept].some((track) => track.group === group.id)) groups.push(copyData(group));
  }

  // A link is saved with the clips of it that are saved, when that is two or more (a link to a
  // clip of the structure, the play's sound say, is not).
  const links = timeline.links.flatMap((link) => {
    const savedClips = link.clips.filter((id) => savedIds.has(id));
    return savedClips.length >= 2 ? [{ ...link, clips: savedClips }] : [];
  });

  return copyData({ video, audio, groups, links });
}
