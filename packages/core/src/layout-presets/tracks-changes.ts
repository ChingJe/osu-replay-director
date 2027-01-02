/**
 * What a project's tracks changed of a layout preset's (`tracksChange`): the tracks added, taken
 * out and changed, matched by track id. A track changed when its name, its eye (on or off), its
 * folder or its number of clips differ, or when any clip's kind, look, anchor, transform,
 * enabled state, name, mod icon skin or replay offset differs, or when the clip, placed on this project's play,
 * starts or ends more than a frame away from where the layout preset's clip would be (the anchors
 * are not compared directly: the same clip can be anchored to different points of two plays).
 * What a project had when it was made is not told (`MadeMemory`).
 */

import { SEEN_AT_TIMES } from '../edit/appearance.ts';
import type { EditTimeline } from '../edit/edit-timeline.ts';
import { styleKey } from '../edit/clip-look.ts';
import { withoutKept } from '../styles/kept-options.ts';
import { PRESET_LOOK_FIELDS, presetLookValue } from '../edit/preset-clip-look.ts';
import { playfieldPlaceOf, resolveAnchors } from '../edit/preset-tracks.ts';
import type {
  LayoutPresetAudioTrack,
  LayoutPresetElementClip,
  LayoutPresetMediaClip,
  LayoutPresetTracks,
  LayoutPresetVideoTrack,
  TimelineStructure,
} from '../edit/preset-tracks.ts';
import { primaryPlayfieldLook } from '../edit/playfield-look.ts';
import { withSkinFallback } from '../edit/preset-tracks-skins.ts';
import type { SkinFallback } from '../edit/preset-tracks-skins.ts';
import type { PlayNames } from '../edit/two-plays-names.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { resolveStoredOptions } from '../scenes/stored-options.ts';
import { sameData } from '../same-data.ts';
import { withPresentDefaults } from '../stored-looks/added-options.ts';
import { sameAsPreset } from '../theme/style-themes.ts';
import { comparedSinceMade, digestOf, madeMemory, orderChanged } from './made-changes.ts';
import type { MadeMemory } from './made-changes.ts';
import { ownOptions, ownTheme } from './made-content.ts';
import type { FrameShape } from '../styles/reference-frame.ts';

/**
 * What a layout preset's parts are compared in: the structure of the project's play and its frame
 * length (ms), and the time line when the cards are compared (which kinds it has).
 */
export interface TracksContext {
  structure: Readonly<TimelineStructure>;
  frameMs: number;
  timeline?: Pick<EditTimeline, 'video'>;
  /** The shape of the video the tracks are on. */
  shape: FrameShape;
  /**
   * The skin (by name) and the switch the layout preset's clips that draw a skin's images
   * without a skin of their own are compared as having: what applying the layout preset would
   * give them (see `withSkinFallback`). Absent: the switch of the first playfield clip of
   * `timeline` and no name, when there is a time line.
   */
  skinFallback?: Readonly<SkinFallback>;
  /** `skinFallback` of the clips of the second of two plays. */
  secondSkinFallback?: Readonly<SkinFallback> | undefined;
  /** The styles the clips are drawn in; absent: the application's own. */
  styles?: StyleRegistry;
  /** Of a video of two plays: a change of one of them is told with whose it is. */
  players?: PlayNames | undefined;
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

/** The name of the folder a track is in, null for none. */
function folderOf(tracks: Readonly<LayoutPresetTracks>, track: SavedTrack): string | null {
  return tracks.groups.find((group) => group.id === track.group)?.name ?? null;
}

/**
 * A saved clip as its look is compared: with the options its style gained since it was stored, and
 * without what it keeps for other versions of the style.
 */
function comparedLook(
  clip: LayoutPresetElementClip,
  styles: StyleRegistry = BUILTIN_STYLES,
): LayoutPresetElementClip {
  const style = styles.get(clip.styleId);
  const own = withoutKept(clip.options);
  return {
    ...clip,
    options: style === undefined ? own : resolveStoredOptions(style, own).values,
  };
}

/**
 * The project's clip as it is compared with the layout preset's: what a former version gave it and
 * it never changed reads as today's. Not the other way round.
 */
function asToday(
  look: LayoutPresetElementClip,
  preset: LayoutPresetElementClip,
  styles: StyleRegistry = BUILTIN_STYLES,
): LayoutPresetElementClip {
  const style = styles.get(look.styleId);
  const options =
    style === undefined ? look.options : withPresentDefaults(style, look.options, preset.options);
  const theme = sameAsPreset(preset.theme, look.theme) ? preset.theme : look.theme;
  return { ...look, options, theme } as LayoutPresetElementClip;
}

function sameClip(a: SavedClip, b: SavedClip, context: TracksContext, memory: MadeMemory): boolean {
  if (a.kind !== b.kind || a.disabled !== b.disabled || a.name !== b.name) return false;
  if (a.kind === 'element' && b.kind === 'element') {
    // The fields applying a layout preset copies (the same list), and the replay offset.
    const saved = comparedLook(a, context.styles);
    const now = asToday(comparedLook(b, context.styles), saved, context.styles);
    const [had, has] = comparedSinceMade(saved.options, now.options, memory);
    const was = { ...saved, options: had } as LayoutPresetElementClip;
    const is = { ...now, options: has } as LayoutPresetElementClip;
    if (
      // The name of the song is of both plays, and reads the one that opens the video.
      (a.play !== b.play && a.type !== 'mapInfo') ||
      styleKey(was) !== styleKey(is) ||
      !sameData(a.replay, b.replay) ||
      PRESET_LOOK_FIELDS.some(
        (field) => !sameData(presetLookValue(was, field), presetLookValue(is, field)),
      )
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
  memory: MadeMemory,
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
  return left.every((clip, index) => sameClip(clip, right[index]!, context, memory));
}

/** What of a saved track is compared, without the ids, which a track made again does not keep. */
function trackContent(
  track: SavedTrack,
  tracks: Readonly<LayoutPresetTracks>,
  styles: StyleRegistry = BUILTIN_STYLES,
): unknown {
  const clips = (track.clips as SavedClip[]).map((clip) => {
    const { kind, disabled, name, timing } = clip;
    const same = { kind, disabled, name, timing };
    if (clip.kind === 'media') return { ...same, sha256: clip.source.asset.sha256 };
    const look = comparedLook(clip, styles);
    return {
      ...same,
      type: look.type,
      replay: clip.replay,
      ...(clip.play === undefined ? {} : { play: clip.play }),
      ...Object.fromEntries(PRESET_LOOK_FIELDS.map((f) => [f, presetLookValue(look, f)])),
      options: ownOptions(look.options, look.styleId, styles),
      theme: ownTheme(look.theme),
    };
  });
  return {
    kind: track.kind,
    name: track.name,
    folder: folderOf(tracks, track),
    off: track.kind === 'video' ? track.disabled : track.muted,
    clips: clips.map(digestOf).sort(),
  };
}

/**
 * How `now` (the tracks of the project, `layoutPresetTracksOf`) differs from `saved` (the layout
 * preset's), told in words ("2 tracks changed, 1 added"); null when it does not.
 */
export function tracksChange(
  given: Readonly<LayoutPresetTracks>,
  now: Readonly<LayoutPresetTracks>,
  context: TracksContext,
  memory: MadeMemory = madeMemory(null),
): string | null {
  // A layout preset that names no skin for a skin element is compared as giving it the one its
  // playfield clips get.
  const first = context.timeline === undefined ? null : primaryPlayfieldLook(context.timeline, 1);
  const fallback =
    context.skinFallback ??
    (first === null ? null : { ignoreBeatmapSkin: first.ignoreBeatmapSkin });
  const saved =
    fallback === null
      ? given
      : withSkinFallback(
          given,
          fallback,
          context.shape,
          context.styles,
          context.secondSkinFallback,
        );
  const after = savedTracks(now);
  // A track of what is seen only at times (the skip button, the countdown) is not made on a play
  // that never shows it: its absence is the play's, not a change.
  const before = new Map(
    [...savedTracks(saved)].filter(
      ([id, track]) => after.has(id) || !seenOnlyAtTimes(track as SavedTrack),
    ),
  );
  const made = (id: string, track: SavedTrack | null): boolean =>
    memory.has(`tracks:track:${id}`, () => track && trackContent(track, now, context.styles));
  let changed = 0;
  let added = 0;
  for (const [id, track] of after) {
    const was = before.get(id);
    if (was === undefined) {
      if (!made(id, track)) added++;
    } else if (!sameTrack(was, track, context, [saved, now], memory) && !made(id, track)) changed++;
  }
  // A playfield keeps its clips' look in its place.
  for (const [play, key] of [
    [1, 'tracks:playfield'],
    [2, 'tracks:playfield:2'],
  ] as const) {
    const place = playfieldPlaceOf(now, play)?.transform;
    if (sameData(playfieldPlaceOf(saved, play)?.transform, place)) continue;
    if (!memory.has(key, () => place ?? null)) changed++;
  }
  const removed = [...before.keys()].filter((id) => !after.has(id) && !made(id, null)).length;
  // The places too: a track can be moved past one.
  const all = [...now.video, ...now.audio].map(({ id }) => id);
  const reordered = orderChanged([...before.keys()], all, memory.order('tracks:order', all));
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
