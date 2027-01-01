/**
 * Laying a layout preset's saved tracks on a time line (`layLayoutPresetTracks`), for a new project
 * (`buildEditTimeline`) and, with `LayOptions`, for the tracks a layout preset adds to a project and
 * the order it gives the ones both have (`applyLayoutPresetTracks`).
 * The element clips carry their own look, so laying them needs nothing but the play's facts: when
 * the elements that are seen only at times can be seen.
 *
 * Each saved clip's anchors become the times of this play. A clip whose structure the time line
 * lacks (a card that is off) cannot be placed: it is made disabled, next to where the structure
 * would have been; so is one that comes out shorter than the shortest clip (given that length).
 * A clip that runs into another on its track moves on to the first gap after it, within the
 * video; with none, it goes to a new track beside the first (same name, group and settings).
 * Nothing is thrown away because it did not fit.
 *
 * This is in `edit/` and not in `layout-presets/` because the time line's own code uses it and
 * `layout-presets/` builds on `edit/`, never the other way round.
 */

import { copyData } from '../field-checks.ts';
import { editTimelineProblem } from './check-edit-timeline.ts';
import type {
  AudioTrack,
  EditTimeline,
  Group,
  VideoTrack,
  VideoTransition,
} from './edit-timeline.ts';
import { SEEN_AT_TIMES } from './appearance.ts';
import { settleTimelineRounding } from './settle-rounding.ts';
import { atItsEnd } from './at-its-end.ts';
import { clipsOf, settleTimelineTransitions } from './settle-transitions.ts';
import { takenIds, uniqueId } from './ids.ts';
import { fillTracks } from './preset-tracks-fill.ts';
import type { SavedClip } from './preset-tracks-fill.ts';
import { timelineAssets } from './media-assets.ts';
import { timelineStructure } from './preset-tracks.ts';
import type {
  LayoutPresetElementClip,
  LayoutPresetTracks,
  TimelineStructure,
} from './preset-tracks.ts';
import type { Appearances } from './play-facts.ts';
import { structureTracks, structureTrackOf } from './structure-tracks.ts';

/** What laying tracks gave. */
export interface LaidTracks {
  timeline: EditTimeline;
  /** Clips made disabled for want of a place or length (see the module's notes). */
  unplaced: number;
  /** Clips left out for want of room (the limits of tracks and clips). */
  dropped: number;
}

/** How laying tracks goes on a time line that already holds some of them (see `applyLayoutPresetTracks`). */
export interface LayOptions {
  /**
   * Ids of saved tracks the base already has: they are not made again but put in the saved
   * order (a video track takes the saved name, eye and group). The caller has dealt with their
   * clips.
   */
  reuse?: ReadonlySet<string>;
  /**
   * A saved group the base has (same id and kind) is the base's own, keeping its folded state; the
   * base's groups stay, unless laying left them with no track. They are listed before the saved ones.
   */
  keepProjectGroups?: boolean;
  /** The caller gives the playfield's clips their saved look; laying does not. */
  playfieldByCaller?: boolean;
  /** `appears` of the second of two plays. */
  secondAppears?: Appearances | undefined;
}

/** The tracks made new for a layout preset, with the saved clips to place on them. */
type ToFill = { track: VideoTrack | AudioTrack; clips: SavedClip[] };

/** What laying tracks works on, step by step. */
interface Laying {
  readonly tracks: Readonly<LayoutPresetTracks>;
  readonly reuse: ReadonlySet<string> | undefined;
  readonly keepGroups: boolean;
  readonly playfieldByCaller: boolean;
  /** Groups of the base that had a member track before laying. */
  readonly hadMembers: ReadonlySet<string>;
  /** The copy of the base the tracks are laid on. */
  readonly result: EditTimeline;
  /** The ids of the places of the structure tracks in `result`. */
  readonly structure: ReturnType<typeof structureTracks>;
  readonly where: TimelineStructure;
  readonly taken: Set<string>;
  /** Ids in the layout preset → ids in the time line (new ones where the layout preset's were taken). */
  readonly rename: Map<string, string>;
  fresh(id: string): string;
  /** The saved groups the time line does not have yet. */
  groups: Group[];
  videoOut: VideoTrack[];
  audioOut: AudioTrack[];
  toFill: ToFill[];
  /** The transitions the saved tracks have, by saved clip ids; put on the tracks the clips land on. */
  savedTransitions: VideoTransition[];
}

/** A copy of `base` to lay on, and the names the saved structure tracks take from the base. */
function startLaying(
  base: Readonly<EditTimeline>,
  tracks: Readonly<LayoutPresetTracks>,
  options: LayOptions | undefined,
): Laying {
  const result = copyData(base) as EditTimeline;
  const structure = structureTracks(result);
  const taken = takenIds(result);
  const rename = new Map<string, string>();
  for (const entry of [...tracks.video, ...tracks.audio]) {
    if (!('role' in entry)) continue;
    const id = structureTrackOf(structure, entry.role, entry.play ?? 1);
    if (id !== null) rename.set(entry.id, id);
  }
  return {
    tracks,
    reuse: options?.reuse,
    keepGroups: options?.keepProjectGroups === true,
    playfieldByCaller: options?.playfieldByCaller === true,
    hadMembers: new Set(
      [...base.video, ...base.audio].flatMap((track) =>
        track.group === null ? [] : [track.group],
      ),
    ),
    result,
    structure,
    where: timelineStructure(result),
    taken,
    rename,
    fresh: (id) => {
      const made = uniqueId(taken, id);
      rename.set(id, made);
      return made;
    },
    groups: [],
    videoOut: [],
    audioOut: [],
    toFill: [],
    savedTransitions: [],
  };
}

/** The saved groups: the project's own group of the same id and kind is kept, the others are made. */
function layGroups(laying: Laying): void {
  const { tracks, result, rename, keepGroups } = laying;
  for (const saved of tracks.groups) {
    const have = keepGroups ? result.groups.find((g) => g.id === saved.id) : undefined;
    if (have !== undefined && have.kind === saved.kind) {
      // The project's own group of that id (its folded state is the user's): it takes the saved name.
      rename.set(saved.id, saved.id);
      have.name = saved.name;
      continue;
    }
    const group = copyData(saved);
    group.id = laying.fresh(saved.id);
    laying.groups.push(group);
  }
}

/** The video tracks in the saved order: the places, the tracks kept from the base, and new ones. */
function layVideoTracks(laying: Laying): void {
  const { tracks, result, structure, rename, reuse, videoOut } = laying;
  for (const entry of tracks.video) {
    if ('role' in entry) {
      const id = structureTrackOf(structure, entry.role, entry.play ?? 1);
      const found = result.video.find((track) => track.id === id);
      if (found === undefined) continue;
      videoOut.push(found);
      // The playfield's clips take the saved look of the playfield.
      if (!laying.playfieldByCaller && entry.transform !== undefined) {
        for (const clip of found.clips) {
          if (clip.kind === 'playfield') clip.transform = copyData(entry.transform);
          else if (clip.kind === 'fail' && result.others !== undefined) {
            clip.transform = atItsEnd(entry.transform);
          }
        }
      }
      continue;
    }
    const kept =
      reuse?.has(entry.id) === true ? result.video.find((t) => t.id === entry.id) : undefined;
    if (kept !== undefined) {
      rename.set(entry.id, entry.id);
      kept.name = entry.name;
      kept.disabled = entry.disabled;
      kept.group = entry.group === null ? null : (rename.get(entry.group) ?? null);
      videoOut.push(kept);
      continue;
    }
    const { clips, transitions, ...rest } = copyData(entry);
    const track: VideoTrack = {
      ...rest,
      id: laying.fresh(entry.id),
      group: rest.group === null ? null : (rename.get(rest.group) ?? null),
      clips: [],
      transitions: [],
    };
    laying.savedTransitions.push(...transitions);
    videoOut.push(track);
    laying.toFill.push({ track, clips });
  }
}

/** The audio tracks in the saved order: the places, the tracks kept from the base, and new ones. */
function layAudioTracks(laying: Laying): void {
  const { tracks, result, structure, rename, reuse, audioOut } = laying;
  for (const entry of tracks.audio) {
    if ('role' in entry) {
      const id = structureTrackOf(structure, entry.role, entry.play ?? 1);
      const found = result.audio.find((track) => track.id === id);
      if (found !== undefined) audioOut.push(found);
      continue;
    }
    const kept =
      reuse?.has(entry.id) === true ? result.audio.find((t) => t.id === entry.id) : undefined;
    if (kept !== undefined) {
      rename.set(entry.id, entry.id);
      audioOut.push(kept);
      continue;
    }
    const { clips, ...rest } = copyData(entry);
    const track: AudioTrack = {
      ...rest,
      id: laying.fresh(entry.id),
      group: rest.group === null ? null : (rename.get(rest.group) ?? null),
      clips: [],
    };
    audioOut.push(track);
    laying.toFill.push({ track, clips });
  }
}

/**
 * The base's tracks that are not places stay beside the track before them (after the folder of
 * it, when the track is not in that folder: the tracks of a folder are next to each other).
 */
function keepOtherTracks<T extends VideoTrack | AudioTrack>(
  existing: readonly T[],
  out: T[],
): void {
  let before: T | null = null;
  for (const track of existing) {
    if (!out.includes(track)) {
      let at = before === null ? 0 : out.indexOf(before) + 1;
      while (
        before?.group != null &&
        track.group !== before.group &&
        out[at]?.group === before.group
      ) {
        at++;
      }
      out.splice(at, 0, track);
    }
    before = track;
  }
}

/**
 * Puts the tracks of a folder next to each other where the lowest of `placed` in it is: a saved
 * track may have come between a place and a track of the base in the place's folder.
 */
function gatherFolders<T extends VideoTrack | AudioTrack>(out: T[], placed: ReadonlySet<T>): void {
  for (const group of new Set(out.map((track) => track.group))) {
    if (group === null) continue;
    const members = out.filter((track) => track.group === group);
    const others = out.filter((track) => track.group !== group);
    const anchor = members.find((track) => placed.has(track)) ?? members[0]!;
    const under = out.slice(0, out.indexOf(anchor)).filter((track) => track.group !== group);
    others.splice(under.length, 0, ...members);
    out.splice(0, out.length, ...others);
  }
}

/** A track of what is seen only at times that the play never shows has no clips: it is not made. */
function dropEmptyAppearanceTracks(laying: Laying): void {
  for (const { track, clips } of laying.toFill) {
    if (track.kind !== 'video' || track.clips.length > 0 || clips.length === 0) continue;
    if (!(clips as LayoutPresetElementClip[]).every((clip) => SEEN_AT_TIMES.includes(clip.type))) {
      continue;
    }
    laying.videoOut.splice(laying.videoOut.indexOf(track), 1);
  }
}

/**
 * Transitions go on the track their clips were placed on; one whose clips were left out, or
 * are no longer where it needs them, is dropped (`settleTimelineTransitions`).
 */
function layTransitions(laying: Laying, placedClips: ReadonlySet<string>): void {
  const { rename, videoOut } = laying;
  for (const saved of laying.savedTransitions) {
    const ids = clipsOf(saved.at).map((id) => rename.get(id));
    if (ids.some((id) => id === undefined || !placedClips.has(id))) continue;
    const owner = videoOut.find((track) => track.clips.some((clip) => clip.id === ids[0]));
    if (owner === undefined) continue;
    const at = copyData(saved.at) as VideoTransition['at'];
    if (at.edge === 'join') {
      at.left = ids[0]!;
      at.right = ids[1]!;
    } else at.clip = ids[0]!;
    owner.transitions.push({ ...saved, id: laying.fresh(saved.id), at });
  }
}

/** The groups of the result: those that still hold a track, and the saved ones in the saved order. */
function settleGroups(laying: Laying): void {
  const { result, groups, videoOut, audioOut, keepGroups, hadMembers, rename } = laying;
  const usedGroups = new Set(
    [...videoOut, ...audioOut].flatMap((track) => (track.group === null ? [] : [track.group])),
  );
  result.groups = [...result.groups, ...groups].filter(
    (group) =>
      usedGroups.has(group.id) ||
      (!groups.includes(group) && !(keepGroups && hadMembers.has(group.id))),
  );
  if (!keepGroups) return;
  // The project's own groups first, then the saved ones in the saved order, as a new time line has them.
  const saved = laying.tracks.groups.map((group) => rename.get(group.id));
  const rank = (id: string): number => {
    const at = saved.indexOf(id);
    return at < 0 ? -1 : at;
  };
  result.groups.sort((a, b) => rank(a.id) - rank(b.id));
}

/**
 * A link joins the clips of it that were placed (the clips are placed by their own anchors, and
 * one may be unplaced); fewer than two of them and it is not made.
 */
function layLinks(laying: Laying, placedClips: ReadonlySet<string>): void {
  const { result, rename } = laying;
  for (const link of laying.tracks.links) {
    const placed = link.clips
      .map((id) => rename.get(id))
      .filter((id): id is string => id !== undefined && placedClips.has(id));
    if (placed.length < 2) continue;
    result.links.push({
      id: laying.fresh(link.id),
      clips: placed.sort(),
      fadesLinked: link.fadesLinked,
    });
  }
  result.links.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * `base` with the saved `tracks` laid on it: the places of the structure tracks are the base's
 * own (`structureTracks`); tracks of the base that are not places (a cut of the play on a track
 * of its own) stay beside the track before them. Without `options`, `base` holds none of the tracks
 * a layout preset replaces. Throws a `RangeError` when the result is not a valid time line (a limit
 * of tracks or clips, say).
 */
export function layLayoutPresetTracks(
  base: Readonly<EditTimeline>,
  tracks: Readonly<LayoutPresetTracks>,
  appears: Appearances,
  options?: LayOptions,
): LaidTracks {
  const laying = startLaying(base, tracks, options);
  layGroups(laying);
  layVideoTracks(laying);
  layAudioTracks(laying);
  const { result, videoOut, audioOut } = laying;
  const placedVideo = new Set(videoOut);
  const placedAudio = new Set(audioOut);
  keepOtherTracks(result.video, videoOut);
  keepOtherTracks(result.audio, audioOut);
  gatherFolders(videoOut, placedVideo);
  gatherFolders(audioOut, placedAudio);

  const { unplaced, dropped, placedClips } = fillTracks(
    {
      result,
      where: laying.where,
      taken: laying.taken,
      fresh: laying.fresh,
      appears,
      secondAppears: options?.secondAppears,
      videoOut,
      audioOut,
    },
    laying.toFill,
  );
  dropEmptyAppearanceTracks(laying);
  result.video = videoOut;
  result.audio = audioOut;
  layTransitions(laying, placedClips);
  settleTimelineRounding(result);
  settleTimelineTransitions(result);
  settleGroups(laying);
  layLinks(laying, placedClips);
  const problem = editTimelineProblem(result, {
    looks: 'stored',
    assets: timelineAssets(result),
    ...(result.others === undefined ? {} : { severalPlays: true }),
  });
  if (problem !== null) throw new RangeError(`The layout preset's tracks do not fit: ${problem}`);
  return { timeline: result, unplaced, dropped };
}
