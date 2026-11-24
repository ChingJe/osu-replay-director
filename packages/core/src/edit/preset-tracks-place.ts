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
 * This is in `edit/` and not in `layout-preset/` because the time line's own code uses it and
 * `layout-preset/` builds on `edit/`, never the other way round.
 */

import { copyData } from '../field-checks.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { editTimelineProblem } from './check-edit-timeline.ts';
import type {
  AudioTrack,
  EditTimeline,
  ElementClip,
  Group,
  MediaAudioClip,
  VideoTrack,
  VideoTransition,
} from './edit-timeline.ts';
import { replayVideoSpans, SEEN_AT_TIMES } from './appearance.ts';
import { fitFades } from './clips.ts';
import { clipsOf, settleTimelineTransitions } from './settle-transitions.ts';
import { takenIds, uniqueId } from './ids.ts';
import { EDIT_LIMITS, MIN_CLIP_MS } from './limits.ts';
import { timelineAssets } from './media-assets.ts';
import { resolveAnchors, timelineStructure } from './preset-tracks.ts';
import { playfieldTimeAt } from './replay.ts';
import type {
  ClipAnchor,
  LayoutPresetElementClip,
  LayoutPresetMediaClip,
  LayoutPresetTracks,
  TimelineStructure,
} from './preset-tracks.ts';
import type { Appearances } from './play-facts.ts';
import { structureTracks } from './structure-tracks.ts';

/** How long a clip is whose end cannot be found (its structure is missing), ms. */
const UNPLACED_MS = 2000;

/** The structures of a play in time order, for finding where a missing one would be. */
const STRUCTURE_ORDER: readonly (SceneKind | 'gameplay')[] = [
  'playerCard',
  'beatmapCard',
  'gameplay',
  'results',
];

/**
 * Where an anchor to a structure the time line lacks would be: the end of the last structure that
 * comes before it in a video (the start when none), plus its offset.
 */
function nearTime(where: Readonly<TimelineStructure>, anchor: Readonly<ClipAnchor>): number {
  const kind = anchor.to === 'sceneStart' || anchor.to === 'sceneEnd' ? anchor.scene : 'gameplay';
  const rank = STRUCTURE_ORDER.indexOf(kind);
  let before = 0;
  STRUCTURE_ORDER.forEach((entry, index) => {
    const span = entry === 'gameplay' ? where.gameplay : where.scenes[entry as SceneKind];
    if (index < rank && span != null) before = Math.max(before, span.end);
  });
  return before + (anchor.to === 'videoStart' || anchor.to === 'videoEnd' ? 0 : anchor.offset);
}

/** A saved clip's place on this time line: start, length, and whether it could not be placed. */
export function spanOf(
  where: Readonly<TimelineStructure>,
  timing: LayoutPresetElementClip['timing'],
): { start: number; length: number; placed: boolean } {
  const whole = resolveAnchors(where, timing);
  if (whole !== null) {
    // Before the video's start, or too short to be a clip: kept at the start, as short as allowed.
    const start = Math.max(0, whole.start);
    const length = whole.end - start;
    return { start, length: Math.max(MIN_CLIP_MS, length), placed: length >= MIN_CLIP_MS };
  }
  const start = Math.max(
    0,
    resolveAnchors(where, { start: timing.start, end: { duration: 0 } })?.start ??
      nearTime(where, timing.start),
  );
  const length = 'duration' in timing.end ? timing.end.duration : UNPLACED_MS;
  return { start, length: Math.max(MIN_CLIP_MS, length), placed: false };
}

type SavedClip = LayoutPresetElementClip | LayoutPresetMediaClip;

/** A clip being placed on a track: where the layout preset's timing puts it on this time line. */
interface Item {
  saved: SavedClip;
  start: number;
  length: number;
  /** False when the clip could not be placed (it is made disabled). */
  placed: boolean;
}

const EPSILON = 1e-6;

/**
 * Splits `items` into those that fit on one track without overlapping (first-fit in start
 * order: a clip that runs into another moves on after it) and the rest, which would end after
 * `limit` (or after where they were meant to end, when that is later).
 */
function arrange(items: readonly Item[], limit: number): { fits: Item[]; rest: Item[] } {
  const fits: Item[] = [];
  const rest: Item[] = [];
  const sorted = [...items].sort(
    (a, b) => a.start - b.start || (a.saved.id < b.saved.id ? -1 : a.saved.id > b.saved.id ? 1 : 0),
  );
  for (const item of sorted) {
    let start = item.start;
    for (const other of fits) {
      if (other.start + other.length <= start + EPSILON) continue;
      if (other.start >= start + item.length - EPSILON) break;
      start = other.start + other.length;
    }
    if (start + item.length > Math.max(limit, item.start + item.length) + EPSILON) {
      rest.push(item);
      continue;
    }
    fits.push({ ...item, start });
    fits.sort((a, b) => a.start - b.start);
  }
  return { fits, rest };
}

/**
 * What a laid element clip reads of the replay, and how long it can read it: from where the
 * playfield is at its start plus the saved offset (from the replay's start when no playfield is
 * there), kept inside the replay. A clip that would run past the replay's end ends there (a HUD
 * over a failed replay ends at the fail, not with the failure effect); one with no room left to
 * read shows the result.
 */
function replayOf(
  timeline: Readonly<EditTimeline>,
  start: number,
  length: number,
  saved: Readonly<{ offset: number }>,
): { replay: { inPoint: number } | null; length: number } {
  const extent = timeline.playExtent;
  const rate = timeline.clockRate;
  const wanted = (playfieldTimeAt(timeline, start) ?? extent.start) + saved.offset;
  const inPoint = Math.max(extent.start, Math.min(wanted, extent.end));
  const room = (extent.end - inPoint) / rate;
  if (room < MIN_CLIP_MS) return { replay: null, length };
  return { replay: { inPoint }, length: Math.min(length, room) };
}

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
  reuse: ReadonlySet<string>;
  /**
   * A saved group the base has (same id and kind) is the base's own, keeping its folded state; the
   * base's groups stay, unless laying left them with no track. They are listed before the saved ones.
   */
  keepProjectGroups: boolean;
  /** The caller gives the playfield's clips their saved look; laying does not. */
  playfieldByCaller: boolean;
}

/** What placing clips on tracks needs from `layLayoutPresetTracks`. */
interface FillContext {
  result: EditTimeline;
  where: TimelineStructure;
  taken: Set<string>;
  fresh: (id: string) => string;
  appears: Appearances;
  videoOut: VideoTrack[];
  audioOut: AudioTrack[];
}

/**
 * Places the saved clips on the tracks just made (`toFill`), each by its anchors: a clip that runs
 * into another moves on, one that cannot fit goes to a new track beside its own. Returns how many
 * clips are unplaced or dropped and the ids of those placed.
 */
function fillTracks(
  { result, where, taken, fresh, appears, videoOut, audioOut }: FillContext,
  toFill: readonly { track: VideoTrack | AudioTrack; clips: SavedClip[] }[],
): { unplaced: number; dropped: number; placedClips: Set<string> } {
  let unplaced = 0;
  let dropped = 0;
  const placedClips = new Set<string>();
  for (const { track, clips } of toFill) {
    const items: Item[] = [];
    for (const saved of clips) items.push({ saved, ...spanOf(where, saved.timing) });
    const list: (VideoTrack | AudioTrack)[] = track.kind === 'video' ? videoOut : audioOut;
    const room = track.kind === 'video' ? EDIT_LIMITS.videoTracks : EDIT_LIMITS.audioTracks;
    let current = track;
    let rest = items;
    for (;;) {
      const { fits, rest: left } = arrange(rest, where.videoEnd);
      for (const item of fits) {
        const id = fresh(item.saved.id);
        placedClips.add(id);
        if (!item.placed) unplaced++;
        const disabled = item.saved.disabled || !item.placed;
        // A shorter place holds shorter fades.
        const fades = { fadeInMs: item.saved.fadeInMs, fadeOutMs: item.saved.fadeOutMs };
        fitFades(fades, item.length);
        if (item.saved.kind === 'element') {
          const { timing: _timing, replay: savedReplay, ...saved } = item.saved;
          const read =
            savedReplay === null
              ? { replay: null, length: item.length }
              : replayOf(result, item.start, item.length, savedReplay);
          // A shorter place holds shorter fades.
          fitFades(fades, read.length);
          const times = appears[saved.type];
          if (times !== undefined && read.replay !== null) {
            // Seen only at times: a clip over each of the stretches of the play that show it.
            const rate = result.clockRate;
            const spans = replayVideoSpans(
              item.start,
              read.replay.inPoint,
              read.replay.inPoint + read.length * rate,
              rate,
              times,
            ).filter((span) => span.end - span.start >= MIN_CLIP_MS);
            spans.forEach((span, n) => {
              const spanId = n === 0 ? id : uniqueId(taken, `${id}-${n + 1}`);
              placedClips.add(spanId);
              const spanFades = { ...fades };
              fitFades(spanFades, span.end - span.start);
              (current.clips as ElementClip[]).push({
                ...copyData(saved),
                id: spanId,
                start: span.start,
                disabled,
                duration: span.end - span.start,
                ...spanFades,
                replay: { inPoint: read.replay!.inPoint + (span.start - item.start) * rate },
              });
            });
            if (spans.length === 0) placedClips.delete(id);
            continue;
          }
          (current.clips as ElementClip[]).push({
            ...saved,
            id,
            start: item.start,
            disabled,
            duration: read.length,
            ...fades,
            replay: read.replay,
          });
        } else {
          const { timing: _timing, ...saved } = item.saved;
          (current.clips as MediaAudioClip[]).push({
            ...saved,
            id,
            start: item.start,
            disabled,
            duration: item.length,
            ...fades,
          });
        }
      }
      if (left.length === 0) break;
      if (list.length >= room) {
        dropped += left.length;
        break;
      }
      // Beside the track it overflowed: same name, group and settings.
      const { clips: _clips, ...settings } = copyData(current);
      const extra = { ...settings, id: uniqueId(taken, `${track.id}-2`), clips: [] } as
        VideoTrack | AudioTrack;
      list.splice(list.indexOf(current) + 1, 0, extra);
      current = extra;
      rest = left;
    }
  }
  return { unplaced, dropped, placedClips };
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
  const reuse = options?.reuse;
  const keepGroups = options?.keepProjectGroups === true;
  const hadMembers = new Set(
    [...base.video, ...base.audio].flatMap((track) => (track.group === null ? [] : [track.group])),
  );
  const result = copyData(base) as EditTimeline;
  const structure = structureTracks(result);
  const where = timelineStructure(result);
  const taken = takenIds(result);
  /** Ids in the layout preset → ids in the time line (new ones where the layout preset's were taken). */
  const rename = new Map<string, string>();
  const fresh = (id: string): string => {
    const made = uniqueId(taken, id);
    rename.set(id, made);
    return made;
  };
  for (const entry of [...tracks.video, ...tracks.audio]) {
    const id = 'role' in entry ? structure[entry.role] : null;
    if ('role' in entry && id !== null) rename.set(entry.id, id);
  }

  const groups: Group[] = [];
  for (const saved of tracks.groups) {
    const have = keepGroups ? result.groups.find((g) => g.id === saved.id) : undefined;
    if (have !== undefined && have.kind === saved.kind) {
      // The project's own group of that id (its folded state is the user's): it takes the saved name.
      rename.set(saved.id, saved.id);
      have.name = saved.name;
      continue;
    }
    const group = copyData(saved);
    group.id = fresh(saved.id);
    groups.push(group);
  }

  const videoOut: VideoTrack[] = [];
  const audioOut: AudioTrack[] = [];
  const toFill: { track: VideoTrack | AudioTrack; clips: SavedClip[] }[] = [];
  /** The transitions the saved tracks have, by saved clip ids; put on the tracks the clips land on. */
  const savedTransitions: VideoTransition[] = [];
  for (const entry of tracks.video) {
    if ('role' in entry) {
      const found = result.video.find((track) => track.id === structure[entry.role]);
      if (found === undefined) continue;
      videoOut.push(found);
      // The playfield's clips take the saved look of the playfield.
      if (options?.playfieldByCaller !== true && entry.transform !== undefined) {
        for (const clip of found.clips) {
          if (clip.kind === 'playfield') clip.transform = copyData(entry.transform);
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
      id: fresh(entry.id),
      group: rest.group === null ? null : (rename.get(rest.group) ?? null),
      clips: [],
      transitions: [],
    };
    savedTransitions.push(...transitions);
    videoOut.push(track);
    toFill.push({ track, clips });
  }
  for (const entry of tracks.audio) {
    if ('role' in entry) {
      const found = result.audio.find((track) => track.id === structure[entry.role]);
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
      id: fresh(entry.id),
      group: rest.group === null ? null : (rename.get(rest.group) ?? null),
      clips: [],
    };
    audioOut.push(track);
    toFill.push({ track, clips });
  }

  // The base's tracks that are not places stay beside the track before them (after the folder of
  // it, when the track is not in that folder: the tracks of a folder are next to each other).
  const stay = <T extends VideoTrack | AudioTrack>(existing: readonly T[], out: T[]): void => {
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
  };
  stay(result.video, videoOut);
  stay(result.audio, audioOut);

  const filled = fillTracks({ result, where, taken, fresh, appears, videoOut, audioOut }, toFill);
  const { unplaced, dropped, placedClips } = filled;

  // A track of what is seen only at times that the play never shows has no clips: it is not made.
  for (const { track, clips } of toFill) {
    if (track.kind !== 'video' || track.clips.length > 0 || clips.length === 0) continue;
    if (!(clips as LayoutPresetElementClip[]).every((clip) => SEEN_AT_TIMES.includes(clip.type))) {
      continue;
    }
    videoOut.splice(videoOut.indexOf(track), 1);
  }
  result.video = videoOut;
  result.audio = audioOut;
  // Transitions go on the track their clips were placed on; one whose clips were left out, or
  // are no longer where it needs them, is dropped (`settleTimelineTransitions`).
  for (const saved of savedTransitions) {
    const ids = clipsOf(saved.at).map((id) => rename.get(id));
    if (ids.some((id) => id === undefined || !placedClips.has(id))) continue;
    const owner = videoOut.find((track) => track.clips.some((clip) => clip.id === ids[0]));
    if (owner === undefined) continue;
    const at = copyData(saved.at) as VideoTransition['at'];
    if (at.edge === 'join') {
      at.left = ids[0]!;
      at.right = ids[1]!;
    } else at.clip = ids[0]!;
    owner.transitions.push({ ...saved, id: fresh(saved.id), at });
  }
  settleTimelineTransitions(result);
  const usedGroups = new Set(
    [...videoOut, ...audioOut].flatMap((track) => (track.group === null ? [] : [track.group])),
  );
  result.groups = [...result.groups, ...groups].filter(
    (group) =>
      usedGroups.has(group.id) ||
      (!groups.includes(group) && !(keepGroups && hadMembers.has(group.id))),
  );
  if (keepGroups) {
    // The project's own groups first, then the saved ones in the saved order, as a new time line has them.
    const saved = tracks.groups.map((group) => rename.get(group.id));
    const rank = (id: string): number => {
      const at = saved.indexOf(id);
      return at < 0 ? -1 : at;
    };
    result.groups.sort((a, b) => rank(a.id) - rank(b.id));
  }
  // A link joins the clips of it that were placed (the clips are placed by their own anchors, and
  // one may be unplaced); fewer than two of them and it is not made.
  for (const link of tracks.links) {
    const placed = link.clips
      .map((id) => rename.get(id))
      .filter((id): id is string => id !== undefined && placedClips.has(id));
    if (placed.length < 2) continue;
    result.links.push({ id: fresh(link.id), clips: placed.sort(), fadesLinked: link.fadesLinked });
  }
  result.links.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const problem = editTimelineProblem(result, { looks: 'stored', assets: timelineAssets(result) });
  if (problem !== null) throw new RangeError(`The layout preset's tracks do not fit: ${problem}`);
  return { timeline: result, unplaced, dropped };
}
