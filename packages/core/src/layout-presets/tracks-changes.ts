/**
 * What a project's tracks changed of a layout preset's (`tracksChange`): the tracks added, taken
 * out and changed, matched by track id. A track changed when its name, its eye (on or off), its
 * folder or its number of clips differ, or when any clip's kind, look, anchor, transform,
 * enabled state, name or replay offset differs, or when the clip, placed on this project's play,
 * starts or ends more than a frame away from where the layout preset's clip would be (the anchors
 * are not compared directly: the same clip can be anchored to different points of two plays).
 */

import { SEEN_AT_TIMES } from '../edit/appearance.ts';
import type { EditTimeline } from '../edit/edit-timeline.ts';
import { lookKey } from '../edit/clip-look.ts';
import { resolveStoredOptions } from '../edit/stored-options.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { resolveAnchors } from '../edit/preset-tracks.ts';
import type {
  LayoutPresetAudioTrack,
  LayoutPresetElementClip,
  LayoutPresetMediaClip,
  LayoutPresetTrackPlace,
  LayoutPresetTracks,
  LayoutPresetVideoTrack,
  TimelineStructure,
} from '../edit/preset-tracks.ts';
import { sameData } from './same-data.ts';

/**
 * What a layout preset's parts are compared in: the structure of the project's play and its frame
 * length (ms), and the time line when the cards are compared (which kinds it has).
 */
export interface TracksContext {
  structure: Readonly<TimelineStructure>;
  frameMs: number;
  timeline?: Pick<EditTimeline, 'video'>;
}

type SavedTrack = LayoutPresetVideoTrack | LayoutPresetAudioTrack;
type SavedClip = LayoutPresetElementClip | LayoutPresetMediaClip;

/** The tracks that hold clips (not the places of the structure), by id. */
function savedTracks(tracks: Readonly<LayoutPresetTracks>): Map<string, SavedTrack> {
  const found = new Map<string, SavedTrack>();
  for (const entry of [...tracks.video, ...tracks.audio]) {
    if (!('role' in entry)) found.set(entry.id, entry);
  }
  return found;
}

/** Whether `track` holds element clips of types seen only at times, and nothing else. */
function seenOnlyAtTimes(track: SavedTrack): boolean {
  const clips = track.clips as SavedClip[];
  return (
    clips.length > 0 &&
    clips.every((clip) => clip.kind === 'element' && SEEN_AT_TIMES.includes(clip.type))
  );
}

function placeOf(
  tracks: Readonly<LayoutPresetTracks>,
  role: LayoutPresetTrackPlace['role'],
): LayoutPresetTrackPlace | undefined {
  return [...tracks.video, ...tracks.audio].find(
    (entry): entry is LayoutPresetTrackPlace => 'role' in entry && entry.role === role,
  );
}

/** The name of the folder a track is in, null for none. */
function folderOf(tracks: Readonly<LayoutPresetTracks>, track: SavedTrack): string | null {
  return tracks.groups.find((group) => group.id === track.group)?.name ?? null;
}

/**
 * The look of an element clip as a string with its options completed from its style's (as the
 * project draws it): a layout preset saved before a style gained an option names fewer options
 * than the project has, and is the same look all the same.
 */
function completedLook(clip: LayoutPresetElementClip, registry: StyleRegistry): string {
  const style = registry.get(clip.styleId);
  if (style === undefined) return lookKey(clip);
  return lookKey({ ...clip, options: resolveStoredOptions(style, clip.options).values });
}

function sameClip(
  a: SavedClip,
  b: SavedClip,
  context: TracksContext,
  registry: StyleRegistry,
): boolean {
  if (a.kind !== b.kind || a.disabled !== b.disabled || a.name !== b.name) return false;
  if (a.kind === 'element' && b.kind === 'element') {
    if (
      completedLook(a, registry) !== completedLook(b, registry) ||
      a.anchor !== b.anchor ||
      !sameData(a.transform, b.transform) ||
      !sameData(a.replay, b.replay)
    ) {
      return false;
    }
  } else if (a.kind === 'media' && b.kind === 'media') {
    if (a.source.asset.sha256 !== b.source.asset.sha256) return false;
  }
  const at = resolveAnchors(context.structure, a.timing);
  const to = resolveAnchors(context.structure, b.timing);
  if (at === null || to === null) return at === to;
  return (
    Math.abs(at.start - to.start) <= context.frameMs && Math.abs(at.end - to.end) <= context.frameMs
  );
}

function sameTrack(
  a: SavedTrack,
  b: SavedTrack,
  context: TracksContext,
  tracks: readonly [Readonly<LayoutPresetTracks>, Readonly<LayoutPresetTracks>],
  registry: StyleRegistry,
): boolean {
  if (a.kind !== b.kind || a.name !== b.name) return false;
  if (folderOf(tracks[0], a) !== folderOf(tracks[1], b)) return false;
  if (a.kind === 'video' && b.kind === 'video' && a.disabled !== b.disabled) return false;
  if (a.kind === 'audio' && b.kind === 'audio' && a.muted !== b.muted) return false;
  if (a.clips.length !== b.clips.length) return false;
  // The clips by where they are on this play, so that the same clips pair up.
  const startOf = (clip: SavedClip): number =>
    resolveAnchors(context.structure, clip.timing)?.start ?? Number.NEGATIVE_INFINITY;
  const order = (clips: readonly SavedClip[]): SavedClip[] =>
    [...clips].sort((x, y) => startOf(x) - startOf(y) || (x.id < y.id ? -1 : 1));
  const left = order(a.clips as SavedClip[]);
  const right = order(b.clips as SavedClip[]);
  return left.every((clip, index) => sameClip(clip, right[index]!, context, registry));
}

/**
 * How `now` (the tracks of the project, `layoutPresetTracksOf`) differs from `saved` (the layout
 * preset's), told in words ("2 tracks changed, 1 added"); null when it does not. The looks of the
 * clips are compared with their options completed from the styles of `registry`.
 */
export function tracksChange(
  saved: Readonly<LayoutPresetTracks>,
  now: Readonly<LayoutPresetTracks>,
  context: TracksContext,
  registry: StyleRegistry = BUILTIN_STYLES,
): string | null {
  const after = savedTracks(now);
  // A track of what is seen only at times (the skip button, the countdown) is not made on a play
  // that never shows it: its absence is the play's, not a change.
  const before = new Map(
    [...savedTracks(saved)].filter(
      ([id, track]) => after.has(id) || !seenOnlyAtTimes(track as SavedTrack),
    ),
  );
  let changed = 0;
  for (const [id, track] of after) {
    const was = before.get(id);
    if (was !== undefined && !sameTrack(was, track, context, [saved, now], registry)) changed++;
  }
  // The playfield keeps its clips' look in its place.
  if (!sameData(placeOf(saved, 'playfield')?.transform, placeOf(now, 'playfield')?.transform)) {
    changed++;
  }
  const added = [...after.keys()].filter((id) => !before.has(id)).length;
  const removed = [...before.keys()].filter((id) => !after.has(id)).length;
  const common = (list: Iterable<string>, other: Map<string, SavedTrack>): string[] =>
    [...list].filter((id) => other.has(id));
  const reordered = !sameData(common(before.keys(), after), common(after.keys(), before));
  // The ids in the lists above are in the order of video then audio tracks, as saved.
  if (changed + added + removed === 0 && !reordered) return null;
  const tracks = (count: number): string => `${count} track${count === 1 ? '' : 's'}`;
  return [
    changed > 0 ? `${tracks(changed)} changed` : null,
    added > 0 ? `${added} added` : null,
    removed > 0 ? `${removed} taken out` : null,
    reordered ? 'order changed' : null,
  ]
    .filter((part) => part !== null)
    .join(', ');
}
