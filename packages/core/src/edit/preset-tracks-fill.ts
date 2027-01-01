/**
 * Placing the clips of a layout preset's saved tracks on tracks of a time line: where each saved
 * clip goes by its anchors (`spanOf`), which of the clips of a track fit side by side
 * (`arrange`), and what a laid element clip reads of the replay. The tracks themselves are made
 * by `layLayoutPresetTracks` (`preset-tracks-place.ts`).
 */

import { copyData } from '../field-checks.ts';
import type { SceneKind } from '../scene-kinds.ts';
import type {
  AudioTrack,
  EditTimeline,
  ElementClip,
  MediaAudioClip,
  VideoTrack,
} from './edit-timeline.ts';
import { replayVideoSpans } from './appearance.ts';
import { fitFades } from './clips.ts';
import { uniqueId } from './ids.ts';
import { EDIT_LIMITS, MIN_CLIP_MS } from './limits.ts';
import { resolveAnchors } from './preset-tracks.ts';
import { extentOfAll } from './plays.ts';
import type { PlayNumber } from './plays.ts';
import { sharedTimeAt } from './replay.ts';
import type {
  ClipAnchor,
  LayoutPresetElementClip,
  LayoutPresetMediaClip,
  TimelineStructure,
} from './preset-tracks.ts';
import type { Appearances } from './play-facts.ts';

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

export type SavedClip = LayoutPresetElementClip | LayoutPresetMediaClip;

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
  play: PlayNumber,
): { replay: { inPoint: number } | null; length: number } {
  const extent = extentOfAll(timeline);
  const rate = timeline.clockRate;
  const wanted = (sharedTimeAt(timeline, start, play) ?? extent.start) + saved.offset;
  const inPoint = Math.max(extent.start, Math.min(wanted, extent.end));
  const room = (extent.end - inPoint) / rate;
  if (room < MIN_CLIP_MS) return { replay: null, length };
  return { replay: { inPoint }, length: Math.min(length, room) };
}

/** What placing clips on tracks needs from `layLayoutPresetTracks`. */
export interface FillContext {
  result: EditTimeline;
  where: TimelineStructure;
  taken: Set<string>;
  fresh: (id: string) => string;
  appears: Appearances;
  secondAppears?: Appearances | undefined;
  videoOut: VideoTrack[];
  audioOut: AudioTrack[];
}

/** What placing clips on tracks counts and remembers. */
interface Tally {
  /** Clips made disabled for want of a place or length. */
  unplaced: number;
  /** Clips left out for want of room. */
  dropped: number;
  /** The ids of the clips placed (one more for each stretch of a clip that is seen only at times). */
  placedClips: Set<string>;
}

/** How one saved clip is laid: its new id, whether it is disabled, and its fades fitted to its place. */
interface Placing {
  id: string;
  disabled: boolean;
  fades: { fadeInMs: number; fadeOutMs: number };
}

/**
 * Lays a saved element clip on `track`. One that is seen only at times gets a clip over each of
 * the stretches of the play that show it (none when there is none).
 */
function placeElementClip(
  { result, taken, appears, secondAppears }: FillContext,
  track: VideoTrack | AudioTrack,
  item: Item,
  element: Readonly<LayoutPresetElementClip>,
  { id, disabled, fades }: Placing,
  tally: Tally,
): void {
  const { timing: _timing, replay: savedReplay, ...saved } = element;
  const read =
    savedReplay === null
      ? { replay: null, length: item.length }
      : replayOf(result, item.start, item.length, savedReplay, saved.play ?? 1);
  // A shorter place holds shorter fades.
  fitFades(fades, read.length);
  const times = (saved.play === undefined ? appears : secondAppears)?.[saved.type];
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
      tally.placedClips.add(spanId);
      const spanFades = { ...fades };
      fitFades(spanFades, span.end - span.start);
      (track.clips as ElementClip[]).push({
        ...copyData(saved),
        id: spanId,
        start: span.start,
        disabled,
        duration: span.end - span.start,
        ...spanFades,
        replay: { inPoint: read.replay!.inPoint + (span.start - item.start) * rate },
      });
    });
    if (spans.length === 0) tally.placedClips.delete(id);
    return;
  }
  (track.clips as ElementClip[]).push({
    ...saved,
    id,
    start: item.start,
    disabled,
    duration: read.length,
    ...fades,
    replay: read.replay,
  });
}

/** Lays a saved clip on `track` where `item` puts it. */
function placeClip(
  context: FillContext,
  track: VideoTrack | AudioTrack,
  item: Item,
  tally: Tally,
): void {
  const id = context.fresh(item.saved.id);
  tally.placedClips.add(id);
  if (!item.placed) tally.unplaced++;
  const disabled = item.saved.disabled || !item.placed;
  // A shorter place holds shorter fades.
  const fades = { fadeInMs: item.saved.fadeInMs, fadeOutMs: item.saved.fadeOutMs };
  fitFades(fades, item.length);
  if (item.saved.kind === 'element') {
    placeElementClip(context, track, item, item.saved, { id, disabled, fades }, tally);
    return;
  }
  const { timing: _timing, ...saved } = item.saved;
  (track.clips as MediaAudioClip[]).push({
    ...saved,
    id,
    start: item.start,
    disabled,
    duration: item.length,
    ...fades,
  });
}

/**
 * Places the saved clips of one new track by their anchors. What does not fit on the track goes
 * to new tracks beside it (same name, group and settings), until the limit of tracks is reached.
 */
function fillTrack(
  context: FillContext,
  { track, clips }: { track: VideoTrack | AudioTrack; clips: SavedClip[] },
  tally: Tally,
): void {
  const { where, taken, videoOut, audioOut } = context;
  const list: (VideoTrack | AudioTrack)[] = track.kind === 'video' ? videoOut : audioOut;
  const room = track.kind === 'video' ? EDIT_LIMITS.videoTracks : EDIT_LIMITS.audioTracks;
  let current = track;
  let rest: Item[] = clips.map((saved) => ({ saved, ...spanOf(where, saved.timing) }));
  for (;;) {
    const { fits, rest: left } = arrange(rest, where.videoEnd);
    for (const item of fits) placeClip(context, current, item, tally);
    if (left.length === 0) return;
    if (list.length >= room) {
      tally.dropped += left.length;
      return;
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

/**
 * Places the saved clips on the tracks just made (`toFill`), each by its anchors: a clip that runs
 * into another moves on, one that cannot fit goes to a new track beside its own. Returns how many
 * clips are unplaced or dropped and the ids of those placed.
 */
export function fillTracks(
  context: FillContext,
  toFill: readonly { track: VideoTrack | AudioTrack; clips: SavedClip[] }[],
): Tally {
  const tally: Tally = { unplaced: 0, dropped: 0, placedClips: new Set<string>() };
  for (const entry of toFill) fillTrack(context, entry, tally);
  return tally;
}
