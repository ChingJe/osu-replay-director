/**
 * A layout preset's saved tracks on a time line that is already cut (`applyLayoutPresetTracks`):
 * what the layout preset gives is the look, never the times, as Paste Attributes does in a video
 * editor. A new time line takes the tracks whole (`layLayoutPresetTracks`).
 *
 * Tracks are matched by id. On a track both have, the clips, cuts and transitions stay where the
 * user put them; each element clip takes the look (style, options, theme, anchor, box) and the
 * animated properties of the saved clip of its type that fits it best. Tracks only the layout
 * preset has are added; tracks only the project has are removed when they hold nothing but the
 * game's and the application's own elements (the skin's HUD, the widgets), and stay otherwise.
 */

import { copyData } from '../field-checks.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import { sameData } from '../same-data.ts';
import { atItsEnd } from './at-its-end.ts';
import { clipEnd } from './clips.ts';
import type {
  Animated,
  ClipTransform,
  EditTimeline,
  ElementClip,
  FailClip,
  PlayfieldClip,
  VideoClip,
  VideoTrack,
} from './edit-timeline.ts';
import { withoutClips } from './links.ts';
import { shiftKeys } from './ops/geometry.ts';
import { PRESET_LOOK_FIELDS } from './preset-clip-look.ts';
import type { PresetLookField } from './preset-clip-look.ts';
import { playfieldClipsOf, primaryPlayfieldLook } from './playfield-look.ts';
import { playOf } from './plays.ts';
import type { PlayNumber } from './plays.ts';
import { spanOf } from './preset-tracks-fill.ts';
import { layLayoutPresetTracks } from './preset-tracks-place.ts';
import { withSkinFallback } from './preset-tracks-skins.ts';
import type { SkinFallback } from './preset-tracks-skins.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { onSidesOf } from './preset-tracks-sides.ts';
import type { DrawnBoxes } from './other-side.ts';
import { playfieldPlaceOf, timelineStructure } from './preset-tracks.ts';
import type {
  LayoutPresetElementClip,
  LayoutPresetTracks,
  LayoutPresetVideoTrack,
} from './preset-tracks.ts';
import type { Appearances } from './play-facts.ts';
import { replaceableTrack, structureTracks } from './structure-tracks.ts';
import { arrangementOf, isShared } from './two-plays-sides.ts';
import { withPlayerNames } from './two-plays-names.ts';
import type { PlayNames } from './two-plays-names.ts';
import { shapeOf } from './frame-shape.ts';

export interface TwoPlaysContext {
  players: PlayNames;
  /** `appears` and `skinFallback` of the second. */
  appears: Appearances;
  skinFallback?: Readonly<SkinFallback> | undefined;
}

/** What applying tracks needs to know of the play. */
export interface ApplyTracksContext {
  appears: Appearances;
  two?: TwoPlaysContext | undefined;
  /** Where the clips of the project that have no place of their own are drawn. */
  boxes?: DrawnBoxes | undefined;
  /**
   * The skin the saved clips that draw a skin's images take when the layout preset names none
   * for them (see `withSkinFallback`): what its skin part gives the playfield clips. Absent: the
   * skin and the switch of the playfield clip of the first play that starts first.
   */
  skinFallback?: Readonly<SkinFallback>;
  /** The styles the clips are drawn in; absent: the application's own. */
  styles?: StyleRegistry;
}

/** What applying the tracks of a layout preset gave. */
export interface AppliedTracks {
  timeline: EditTimeline;
  /** Clips made disabled for want of a place or length (added tracks only). */
  unplaced: number;
  /** Clips left out for want of room (added tracks only). */
  dropped: number;
  /** Clips that kept the keyframes of at least one property the user had set. */
  keptKeyframes: number;
  /** Tracks the layout preset added. */
  added: number;
  /** The ids of those tracks. */
  addedTracks: string[];
  /** Tracks the layout preset removed. */
  removed: number;
}

const ANIMATED = ['position', 'scale', 'rotation', 'opacity', 'crop'] as const;

/**
 * Gives `transform` the box and the animated properties of `from`: a property the user keyed
 * stays theirs, the others are taken whole (the value and the keys, at their times from the
 * clip's start). Returns whether a property that differs from the saved one stayed.
 */
function takeTransform(transform: ClipTransform, from: Readonly<ClipTransform>): boolean {
  let kept = false;
  transform.rect = from.rect === null ? null : { ...from.rect };
  for (const property of ANIMATED) {
    const mine = transform[property] as Animated<unknown>;
    if (mine.keys.length > 0) {
      if (!sameAnimation(mine, from[property] as Animated<unknown>)) kept = true;
      continue;
    }
    (transform as unknown as Record<string, unknown>)[property] = copyData(from[property]);
  }
  return kept;
}

/**
 * What applying takes of a saved clip's look, field by field: one taker for each of
 * `PRESET_LOOK_FIELDS` (the type says so), which the "Modified" comparison reads too. A taker
 * returns whether a property of the clip's own that differs from the saved one stayed.
 */
const TAKERS: Record<
  PresetLookField,
  (element: ElementClip, saved: Readonly<LayoutPresetElementClip>) => boolean
> = {
  styleId: (element, saved) => {
    element.styleId = saved.styleId;
    return false;
  },
  options: (element, saved) => {
    element.options = copyData(saved.options);
    return false;
  },
  theme: (element, saved) => {
    element.theme = copyData(saved.theme);
    return false;
  },
  anchor: (element, saved) => {
    element.anchor = saved.anchor;
    return false;
  },
  // The saved clip's skin (the one it draws with, or that of its mod icons) and its beatmap-skin
  // switch, as `withSkinIds` and `withSkinFallback` made them.
  skin: (element, saved) => {
    if (saved.skinId === undefined) delete element.skinId;
    else element.skinId = saved.skinId;
    if (saved.ignoreBeatmapSkin === undefined) delete element.ignoreBeatmapSkin;
    else element.ignoreBeatmapSkin = saved.ignoreBeatmapSkin;
    return false;
  },
  transform: (element, saved) => takeTransform(element.transform, saved.transform),
};

/** Gives `element` the look of `saved`; returns whether a keyframed property of its own stayed. */
function takeLook(element: ElementClip, saved: Readonly<LayoutPresetElementClip>): boolean {
  let kept = false;
  for (const field of PRESET_LOOK_FIELDS) if (TAKERS[field](element, saved)) kept = true;
  return kept;
}

/** Whether two animated values have the same value and keys (times, values, easing; not key ids). */
function sameAnimation(a: Readonly<Animated<unknown>>, b: Readonly<Animated<unknown>>): boolean {
  const plain = (animated: Readonly<Animated<unknown>>): string =>
    JSON.stringify([animated.value, animated.keys.map((k) => [k.at, k.value, k.curve])]);
  return plain(a) === plain(b);
}

/** A saved clip with where it is on this time line. */
interface Counterpart {
  saved: LayoutPresetElementClip;
  start: number;
  end: number;
}

const EPSILON = 1e-6;

/**
 * The saved clip a clip from `start` to `end` takes its look from: the one whose range contains
 * `start`; else the one it overlaps longest; else the earliest. Ties go to the earlier one.
 */
function counterpartOf(
  candidates: readonly Counterpart[],
  start: number,
  end: number,
): Counterpart | null {
  const sorted = [...candidates].sort((a, b) => a.start - b.start);
  const containing = sorted.find(
    (entry) => entry.start <= start + EPSILON && start < entry.end - EPSILON,
  );
  if (containing !== undefined) return containing;
  let best: Counterpart | null = null;
  let bestOverlap = EPSILON;
  for (const entry of sorted) {
    const overlap = Math.min(end, entry.end) - Math.max(start, entry.start);
    if (overlap > bestOverlap) {
      best = entry;
      bestOverlap = overlap;
    }
  }
  return best ?? sorted[0] ?? null;
}

/** Whether a project track holds only the elements of the game and the application (not the user's own content). */
function onlyHudAndInfo(track: Readonly<VideoTrack>): boolean {
  return (
    track.clips.length > 0 &&
    track.clips.every(
      (clip) =>
        clip.kind === 'element' &&
        (ELEMENT_TYPE_INFO[clip.type].group === 'hud' ||
          ELEMENT_TYPE_INFO[clip.type].group === 'info'),
    )
  );
}

/** What applying a layout preset's tracks gives one clip of the time line. */
export interface PresetLook {
  /** The clip as applying leaves it (a copy; the clip given is not changed). */
  clip: VideoClip;
  /** Whether a property the user keyed, and that differs from the saved one, stayed theirs. */
  keptKeyframes: boolean;
}

/**
 * The look one clip on the track `trackId` takes when a layout preset's tracks are applied, or
 * `null` when applying leaves the clip alone: no saved track of its id, no saved clip of its type
 * there, or a kind of clip that takes no look.
 */
export type PresetLookOf = (clip: Readonly<VideoClip>, trackId: string) => PresetLook | null;

/** `given` with the skin fallbacks of `context` (or those of its playfields), on the sides the plays of `timeline` are on. */
function prepared(
  timeline: Readonly<EditTimeline>,
  given: Readonly<LayoutPresetTracks>,
  context: ApplyTracksContext,
): LayoutPresetTracks {
  const fallbackOf = (play: PlayNumber): SkinFallback => {
    const { skinId, ignoreBeatmapSkin } = primaryPlayfieldLook(timeline, play);
    return { skinId, ignoreBeatmapSkin };
  };
  const second = timeline.others === undefined ? undefined : fallbackOf(2);
  const named = context.two === undefined ? given : withPlayerNames(given, context.two.players);
  const skinned = withSkinFallback(
    named,
    context.skinFallback ?? fallbackOf(1),
    shapeOf(timeline),
    context.styles,
    context.two?.skinFallback ?? second,
  );
  // Where a clip without a place is drawn is known by its skin too, so that is put on first.
  return onSidesOf(timeline, skinned, context.boxes);
}

function playfieldBefore(
  timeline: Readonly<EditTimeline>,
  fail: Readonly<FailClip>,
): PlayfieldClip | null {
  const before = playfieldClipsOf(timeline).filter(
    (clip) => playOf(clip) === playOf(fail) && clip.start < fail.start,
  );
  return before.toSorted((a, b) => b.start - a.start)[0] ?? null;
}

/** `presetTracksLookOf` for tracks the skin fallback was already put on. */
function lookOfPrepared(
  timeline: Readonly<EditTimeline>,
  tracks: Readonly<LayoutPresetTracks>,
): PresetLookOf {
  const structure = structureTracks(timeline);
  const where = timelineStructure(timeline);
  const rate = timeline.clockRate;
  const isStructure = (id: string): boolean => Object.values(structure).includes(id);
  const arrangementFor = arrangementOf(timeline);

  /** The saved tracks the project has too (same id), saved id → saved track. */
  const matched = new Map<string, LayoutPresetVideoTrack>();
  for (const entry of tracks.video) {
    if ('role' in entry) continue;
    if (!isStructure(entry.id) && timeline.video.some((track) => track.id === entry.id)) {
      matched.set(entry.id, entry);
    }
  }
  /** The saved clips of each matched track with where they are on this time line, made once. */
  const placed = new Map<string, Counterpart[]>();
  const counterparts = (entry: Readonly<LayoutPresetVideoTrack>): Counterpart[] => {
    let found = placed.get(entry.id);
    if (found === undefined) {
      found = entry.clips.map((saved): Counterpart => {
        const span = spanOf(where, saved.timing);
        return { saved, start: span.start, end: span.start + span.length };
      });
      placed.set(entry.id, found);
    }
    return found;
  };
  // Every playfield clip (a cut of the play may sit on a track of its own) takes the saved
  // playfield's box and animated properties.
  const ofPlayfield = (clip: Readonly<PlayfieldClip>) => {
    const placeTransform = playfieldPlaceOf(tracks, playOf(clip))?.transform;
    if (placeTransform === undefined) return null;
    const copy = copyData(clip);
    return { clip: copy, keptKeyframes: takeTransform(copy.transform, placeTransform) };
  };

  return (clip, trackId) => {
    if (clip.kind === 'playfield') return ofPlayfield(clip);
    if (clip.kind === 'fail' && timeline.others !== undefined) {
      const field = playfieldBefore(timeline, clip);
      if (field === null || !sameData(clip.transform, atItsEnd(field.transform))) return null;
      const look = ofPlayfield(field);
      if (look === null) return null;
      return {
        clip: { ...copyData(clip), transform: atItsEnd(look.clip.transform) },
        keptKeyframes: false,
      };
    }
    if (clip.kind !== 'element') return null;
    const entry = matched.get(trackId);
    if (entry === undefined) return null;
    const ofType = counterparts(entry).filter((candidate) => candidate.saved.type === clip.type);
    const ofPlay = ofType.filter(({ saved }) => (saved.play ?? 1) === playOf(clip));
    const same =
      ofPlay.length > 0
        ? ofPlay
        : ofType.filter(({ saved }) => isShared(saved as unknown as ElementClip, arrangementFor));
    const taken = counterpartOf(same, clip.start, clipEnd(clip, rate));
    if (taken === null) return null;
    const copy = copyData(clip) as ElementClip;
    const transform = copyData(taken.saved.transform);
    // A vertical video starts the elements under its card late on its own: their keys stay where
    // they are in the play. Elsewhere they count from the clip's start, as Paste Attributes does.
    if (timeline.shape === 'vertical') shiftKeys(transform, taken.start - clip.start);
    return { clip: copy, keptKeyframes: takeLook(copy, { ...taken.saved, transform }) };
  };
}

/**
 * What applying the saved `tracks` to `timeline` gives each of its clips, one clip at a time (see
 * `PresetLookOf`): the look `applyLayoutPresetTracks` puts on it. A clip of a track that applying
 * removes is told as if its track stayed.
 */
export function presetTracksLookOf(
  timeline: Readonly<EditTimeline>,
  given: Readonly<LayoutPresetTracks>,
  context: ApplyTracksContext,
): PresetLookOf {
  return lookOfPrepared(timeline, prepared(timeline, given, context));
}

/**
 * `timeline` with the saved `tracks` applied (what is matched and what changes is in the header
 * of this file). The saved clips' anchors are worked out on `timeline`'s own structure. Throws a
 * `RangeError` when the result is not a valid time line (a limit of tracks, clips or keyframes,
 * say); `timeline` is not changed.
 *
 * The order of the tracks is the layout preset's (the matched and the added ones, against the
 * structure tracks); a track of the project that stays is put above the track that was below it.
 * Every playfield clip takes the saved playfield's box and animated properties as any clip does.
 */
export function applyLayoutPresetTracks(
  timeline: Readonly<EditTimeline>,
  given: Readonly<LayoutPresetTracks>,
  context: ApplyTracksContext,
): AppliedTracks {
  const result = copyData(timeline) as EditTimeline;
  const tracks = prepared(timeline, given, context);
  const lookOf = lookOfPrepared(timeline, tracks);
  const structure = structureTracks(result);
  const isStructure = (id: string): boolean => Object.values(structure).includes(id);

  /** The ids of the saved tracks the project has too. */
  const reuse = new Set<string>();
  for (const entry of tracks.video) {
    if ('role' in entry) continue;
    if (!isStructure(entry.id) && result.video.some((track) => track.id === entry.id)) {
      reuse.add(entry.id);
    }
  }
  for (const entry of tracks.audio) {
    if ('role' in entry) continue;
    if (!isStructure(entry.id) && result.audio.some((track) => track.id === entry.id)) {
      reuse.add(entry.id);
    }
  }

  // Project tracks the layout preset lacks and that hold only HUD and info elements go.
  const savedIds = new Set([...tracks.video, ...tracks.audio].map((entry) => entry.id));
  const gone = new Set<string>();
  let removed = 0;
  for (const track of result.video) {
    if (savedIds.has(track.id) || !replaceableTrack(track, structure)) continue;
    if (!onlyHudAndInfo(track)) continue;
    removed++;
    gone.add(track.id);
    for (const clip of track.clips) gone.add(clip.id);
  }
  result.video = result.video.filter((track) => !gone.has(track.id));
  result.links = withoutClips(result.links, gone);

  // The look of the clips of the tracks both have, and of every playfield clip.
  let keptKeyframes = 0;
  for (const track of result.video) {
    track.clips = track.clips.map((clip) => {
      const look = lookOf(clip, track.id);
      if (look === null) return clip;
      if (look.keptKeyframes) keptKeyframes++;
      return look.clip;
    });
  }

  // Folders the removed tracks emptied go with them.
  const stillUsed = new Set(
    result.video.flatMap((track) => (track.group === null ? [] : [track.group])),
  );
  const wasUsed = new Set(
    [...timeline.video].flatMap((track) => (track.group === null ? [] : [track.group])),
  );
  result.groups = result.groups.filter(
    (g) => stillUsed.has(g.id) || !wasUsed.has(g.id) || result.audio.some((t) => t.group === g.id),
  );

  const before = new Set([...result.video, ...result.audio].map((track) => track.id));
  const laid = layLayoutPresetTracks(result, tracks, context.appears, {
    reuse,
    keepProjectGroups: true,
    playfieldByCaller: true,
    secondAppears: context.two?.appears,
  });
  const addedTracks = [...laid.timeline.video, ...laid.timeline.audio]
    .map((track) => track.id)
    .filter((id) => !before.has(id));
  return {
    timeline: laid.timeline,
    unplaced: laid.unplaced,
    dropped: laid.dropped,
    keptKeyframes,
    added: addedTracks.length,
    addedTracks,
    removed,
  };
}
