/**
 * Laying a layout preset's saved tracks on a time line (`layLayoutPresetTracks`), for a new project
 * (`buildEditTimeline`) and for one that exists (`withLayoutPresetTracks`, after `withoutLayoutPresetTracks`).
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
import type { VideoLayout } from '../layout/layout.ts';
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
import { fitFades } from './clips.ts';
import { clipsOf, settleTimelineTransitions } from './settle-transitions.ts';
import { CATEGORY_GROUPS, elementCategory, foldered } from './element-tracks.ts';
import type { ElementCategory } from './element-tracks.ts';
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
import { reconcileElementClips } from './reconcile.ts';
import { replaceableTrack, structureTracks } from './structure-tracks.ts';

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
function spanOf(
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
  /** Clips left out for naming an element, or a kind of element, the layout does not have. */
  dropped: number;
}

/** Whether a saved clip can be shown with `layout`: the element it names is there. */
function usable(clip: SavedClip, elements: ReadonlyMap<string, string>): boolean {
  if (clip.kind === 'element') {
    const type = elements.get(clip.elementId);
    return type !== undefined && type !== 'playfield';
  }
  return clip.source.kind === 'asset' || elements.get(clip.source.elementId) === 'video';
}

/**
 * `base` with the saved `tracks` laid on it: the places of the structure tracks are the base's
 * own (`structureTracks`); tracks of the base that are not places (a cut of the play on a track
 * of its own) stay beside the track before them. `base` holds none of the tracks a layout preset
 * replaces. Throws a `RangeError` when the result is not a valid time line (a limit of tracks
 * or clips, say).
 */
export function layLayoutPresetTracks(
  base: Readonly<EditTimeline>,
  tracks: Readonly<LayoutPresetTracks>,
  layout: Readonly<VideoLayout>,
): LaidTracks {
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
  const elements = new Map(layout.elements.map((element) => [element.id, element.type]));
  for (const entry of [...tracks.video, ...tracks.audio]) {
    const id = 'role' in entry ? structure[entry.role] : null;
    if ('role' in entry && id !== null) rename.set(entry.id, id);
  }

  const groups = tracks.groups.map((saved) => {
    const { keysFrom, ...group } = copyData(saved);
    group.id = fresh(saved.id);
    return { group: group as Group, keysFrom, clips: [] as { start: number }[] };
  });
  /** The saved group with the time line's id `id`. */
  const groupOf = (id: string | null) =>
    id === null ? undefined : groups.find((entry) => entry.group.id === id);

  const videoOut: VideoTrack[] = [];
  const audioOut: AudioTrack[] = [];
  const toFill: { track: VideoTrack | AudioTrack; clips: SavedClip[] }[] = [];
  /** The transitions the saved tracks have, by saved clip ids; put on the tracks the clips land on. */
  const savedTransitions: VideoTransition[] = [];
  for (const entry of tracks.video) {
    if ('role' in entry) {
      const found = result.video.find((track) => track.id === structure[entry.role]);
      if (found !== undefined) videoOut.push(found);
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

  // The base's tracks that are not places stay beside the track before them.
  const stay = <T extends VideoTrack | AudioTrack>(existing: readonly T[], out: T[]): void => {
    let before: T | null = null;
    for (const track of existing) {
      if (!out.includes(track)) out.splice(before === null ? 0 : out.indexOf(before) + 1, 0, track);
      before = track;
    }
  };
  stay(result.video, videoOut);
  stay(result.audio, audioOut);

  let unplaced = 0;
  let dropped = 0;
  const placedClips = new Set<string>();
  for (const { track, clips } of toFill) {
    const items: Item[] = [];
    for (const saved of clips) {
      if (!usable(saved, elements)) {
        dropped++;
        continue;
      }
      items.push({ saved, ...spanOf(where, saved.timing) });
    }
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
        groupOf(track.group)?.clips.push({ start: item.start });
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

  // Groups: keys given in ms from an anchor go to video time.
  for (const { group, keysFrom, clips } of groups) {
    if (keysFrom === null) continue;
    // Where the anchor is; with its structure missing, where the group's first clip is.
    const from =
      resolveAnchors(where, { start: keysFrom, end: { duration: 0 } })?.start ??
      (clips.length === 0 ? 0 : Math.min(...clips.map((clip) => clip.start)));
    const adjust = group.adjust as unknown as Record<string, { keys: { at: number }[] }>;
    for (const property of Object.values(adjust)) {
      if (property !== null && typeof property === 'object' && 'keys' in property) {
        for (const key of property.keys) key.at += from;
      }
    }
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
  result.groups = [...result.groups, ...groups.map((entry) => entry.group)];
  // A link keeps the `sync` it was saved with. The two sides are placed by their own anchors (and
  // one may be moved to a gap), so their offset can differ from the one saved; `sync` is not
  // worked out again, and the offset shows as the mark the user puts right with "Move into sync".
  for (const link of tracks.links) {
    const video = rename.get(link.video);
    const audio = rename.get(link.audio);
    if (video === undefined || audio === undefined) continue;
    if (!placedClips.has(video) || !placedClips.has(audio)) continue;
    result.links.push({
      id: fresh(link.id),
      video,
      audio,
      sync: link.sync,
      fadesLinked: link.fadesLinked,
    });
  }
  result.links.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const problem = editTimelineProblem(result, { layout, assets: timelineAssets(result) });
  if (problem !== null) throw new RangeError(`The layout preset's tracks do not fit: ${problem}`);
  return { timeline: result, unplaced, dropped };
}

/**
 * `timeline` without the tracks a layout preset replaces (see `replaceableTrack`), the groups left
 * without tracks and the links of the clips taken out: what a layout preset's tracks are laid on.
 */
export function withoutLayoutPresetTracks(timeline: Readonly<EditTimeline>): EditTimeline {
  const result = copyData(timeline) as EditTimeline;
  const structure = structureTracks(result);
  const gone = new Set<string>();
  for (const track of [...result.video, ...result.audio]) {
    if (!replaceableTrack(track, structure)) continue;
    gone.add(track.id);
    for (const clip of track.clips) gone.add(clip.id);
  }
  result.video = result.video.filter((track) => !gone.has(track.id));
  result.audio = result.audio.filter((track) => !gone.has(track.id));
  result.links = result.links.filter((link) => !gone.has(link.video) && !gone.has(link.audio));
  const used = new Set(
    [...result.video, ...result.audio].flatMap((track) =>
      track.group === null ? [] : [track.group],
    ),
  );
  result.groups = result.groups.filter((group) => used.has(group.id));
  return result;
}

/** The ids of the elements the saved clips show or play. */
function coveredElements(tracks: Readonly<LayoutPresetTracks>): Set<string> {
  const covered = new Set<string>();
  for (const track of [...tracks.video, ...tracks.audio]) {
    if (!('clips' in track)) continue;
    for (const clip of track.clips as SavedClip[]) {
      if (clip.kind === 'element') covered.add(clip.elementId);
      else if (clip.source.kind === 'element') covered.add(clip.source.elementId);
    }
  }
  return covered;
}

/**
 * `after` (a time line `reconcileElementClips` gave `before`) with the element tracks it added
 * over the playfield track put in the folder of their category, as a new time line has them: a
 * category with two such tracks or more and no folder gets one (same id, name and state), the
 * tracks brought together at the place of its first. Folders and tracks already there are not
 * touched, and a folder the user took away is made again only here, never by an ordinary edit.
 */
export function withCategoryFolders(
  after: EditTimeline,
  before: Readonly<EditTimeline>,
  layout: Readonly<VideoLayout>,
): EditTimeline {
  const elements = new Map(layout.elements.map((element) => [element.id, element]));
  // A track is told by its id and its element: an id freed by an element that went is taken by
  // the next one added, and that track is new all the same.
  const keyOf = (track: Readonly<VideoTrack>): string => {
    const first = track.clips[0];
    return `${track.id}|${first?.kind === 'element' ? first.elementId : ''}`;
  };
  const known = new Set(before.video.map(keyOf));
  const floor = after.video.findIndex((track) => track.id === structureTracks(after).playfield);
  const added: { track: VideoTrack; category: ElementCategory }[] = [];
  after.video.forEach((track, index) => {
    if (known.has(keyOf(track)) || track.group !== null || index < floor) return;
    const first = track.clips[0];
    const element = first?.kind === 'element' ? elements.get(first.elementId) : undefined;
    if (element === undefined) return;
    const category = elementCategory(element);
    if (after.groups.some((group) => group.id === CATEGORY_GROUPS[category].id)) return;
    added.push({ track, category });
  });
  if (added.length === 0) return after;
  const moved = new Set(added.map(({ track }) => track.id));
  // Those the user did not add go over the cards, as in a new time line; the rest under them.
  const hud = foldered(added.filter(({ category }) => category !== 'overlays'));
  const overlays = foldered(added.filter(({ category }) => category === 'overlays'));
  const rest = after.video.filter((track) => !moved.has(track.id));
  const cards = rest.findIndex((track) => track.id === structureTracks(after).cards);
  const under = cards < 0 ? rest.length : cards;
  return {
    ...after,
    video: [...rest.slice(0, under), ...hud.tracks, ...rest.slice(under), ...overlays.tracks],
    groups: [...after.groups, ...hud.groups, ...overlays.groups],
  };
}

/**
 * `timeline` with the tracks of a layout preset laid on it (`layLayoutPresetTracks`), the elements of the
 * layout that are shown and have no saved clip getting theirs by the rules of a new time line
 * (`appears`: when the ones seen only at times can be seen), in the folders of their categories
 * (made again where the switch took them away, see `withCategoryFolders`).
 */
export function withLayoutPresetTracks(
  base: Readonly<EditTimeline>,
  tracks: Readonly<LayoutPresetTracks>,
  layout: Readonly<VideoLayout>,
  appears: Appearances,
): LaidTracks {
  const laid = layLayoutPresetTracks(base, tracks, layout);
  const covered = coveredElements(tracks);
  const known: VideoLayout = {
    ...layout,
    elements: layout.elements.filter(
      (element) => element.type === 'playfield' || covered.has(element.id),
    ),
  };
  const reconciled = reconcileElementClips(laid.timeline, layout, known, appears);
  return { ...laid, timeline: withCategoryFolders(reconciled, laid.timeline, layout) };
}
