/**
 * Putting a version of a look (what a watched look folder holds: one style for each element, card
 * and the thumbnail, and the values of `layout.json`) in a project that follows it
 * (`followLook`), as a change of the project that is no edit of the person's.
 *
 * Two things are told apart:
 * - **The style.** A clip, card, new-card look or thumbnail drawn in a style of the folder's
 *   family for its place is drawn in the version the folder shows now, wherever it is (a track
 *   the layout does not name, a locked or disabled clip, a folded group), keeping what the
 *   person set (`swapTimelineStyles`).
 * - **The values** of `layout.json`: the options, the theme, where the clip is and how big. They
 *   are merged (`mergeLook`) only into the clips of the link that the layout has a place for
 *   (`presetTracksLookOf`, `presetScenesLookOf`): an item the person left as the version applied
 *   last gave it takes the new version's value, an item they changed stays theirs. The skin is
 *   never touched: a folder cannot say one.
 *
 * The options are compared in the space of the style the clip is drawn in after the change: the
 * clip's own come from the swap (`carryOptions`), the base's are carried from the style of the
 * version it was made for, the new version's already are. What a style cannot take stays under
 * its reserved keys (`kept-options.ts`), so that going to other versions and back gives the
 * values there were. The one thing nothing can tell is a value the person set that is exactly
 * what an older version gives: it counts as left alone, since nothing records who set it.
 *
 * A clip that is not of the link is never touched, nor is a clip of the link that the layout
 * has no place for (its style is swapped, its values stay). A kind of element the new version
 * lacks keeps its clips.
 *
 * **Tracks.** A link adds the track of a place once only: the places it has given the project
 * (`given`) are kept with what was applied, and the track of one of them is never added again,
 * whether the person deleted it, or the folder dropped the element and brought it back later. A
 * track the version has for places not given yet is added when the project lacks it, and only
 * while the project still holds something of the link (a look the person replaced adds nothing).
 * Only a whole put-in (`mode: 'replace'`, what `Apply folder changes` does) brings a deleted
 * track back.
 */

import { copyData } from '../field-checks.ts';
import { sameData } from '../same-data.ts';
import { carryOptions } from '../scenes/carry-options.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import type { SceneKind } from '../scene-kinds.ts';
import type { SceneChoice, SceneLooks } from '../style-packs/scene-styles.ts';
import { isKeptKey, keptOf, withoutKept } from '../styles/kept-options.ts';
import { resolveOptions } from '../styles/option-schema.ts';
import type { OptionSchema, OptionValues } from '../styles/option-schema.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import type { ThumbnailDesign } from '../thumbnail/design.ts';
import type { BackgroundLook } from './build-timeline.ts';
import type { EditTimeline, ElementClip, SceneClip, VideoClip } from './edit-timeline.ts';
import { KEPT_BOX_KEY } from '../styles/kept-options.ts';
import { mergeLook } from './look-merge.ts';
import type { MergedLook } from './look-merge.ts';
import type { Appearances } from './play-facts.ts';
import { presetScenesLookOf } from './preset-scenes-apply.ts';
import { presetTracksLookOf } from './preset-tracks-apply.ts';
import { layLayoutPresetTracks } from './preset-tracks-place.ts';
import type { LayoutPresetTracks, LayoutPresetVideoTrack } from './preset-tracks.ts';
import {
  familyTarget,
  swapSceneStyles,
  swapThumbnailStyle,
  swapTimelineStyles,
} from './style-versions.ts';
import type { StyleVersionContext, StyleVersionSwap } from './style-versions.ts';

/**
 * What one version of a look gives: the parts of the layout preset its folder makes (the element
 * tracks, the card looks and the thumbnail); any may be left out.
 */
export interface LookParts {
  readonly tracks?: Readonly<LayoutPresetTracks> | undefined;
  readonly scenes?: Readonly<Record<SceneKind, readonly Readonly<SceneChoice>[]>> | undefined;
  readonly thumb?: Readonly<ThumbnailDesign> | undefined;
}

/** The parts of a project a look is put in. */
export interface LookProject {
  timeline: EditTimeline;
  /** The looks new cards take. */
  scenes: SceneLooks;
  thumbnail: ThumbnailDesign;
}

/** One place of the folder: the ids of every version it made, and the one it shows now. */
export interface PlaceVersions {
  /** The ids of the versions of this place; `to` is one of them. */
  readonly family: ReadonlySet<string>;
  /** The version drawn now. */
  readonly to: string;
}

/** The kinds of clip that have a place in a look: an element by its type, a card by its kind. */
export type PlacedClip =
  | { readonly kind: 'element'; readonly type: string }
  | { readonly kind: 'scene'; readonly scene: SceneKind };

/** What the merge made of a clip of the link. */
export interface MergedClip {
  readonly track: string;
  /** The time line the clip was merged in, as `structureKey` tells it. */
  readonly where: string;
  /** The clip as merged; null when it is as it was. */
  readonly made: VideoClip | null;
  readonly modified: string[];
}

/** What `followLook` is given. */
export interface LookFollowInput {
  /** The places of the folder (`styles/combo`, `cards/results`, `thumbnail`) and their versions. */
  readonly places: Readonly<Record<string, PlaceVersions>>;
  /** Which place an element or a card clip belongs to; null for none. */
  readonly placeOf: (clip: PlacedClip) => string | null;
  /** The place of the thumbnail. */
  readonly thumbnailPlace: string;
  /**
   * What the version applied last gives (the parts of the layout preset its folder makes); null
   * when none was applied: the styles change and the values stay as they are.
   */
  readonly base: LookParts | null;
  /** What the version to show gives. */
  readonly next: LookParts;
  /**
   * `merge`: as the notes of the module say. `replace`: every item of the clips of the link takes
   * the new version's value and every track it has is there (the person's changes are given
   * up). `compare`: nothing is changed; the result tells what the person's values are that the
   * new version gives otherwise.
   */
  readonly mode: 'merge' | 'replace' | 'compare';
  /**
   * The places the link has given the project a track for already (see the notes of the module);
   * `placesOfTracks` of what a whole put-in gave, then every place a merge added.
   */
  readonly given: ReadonlySet<string>;
  readonly context: StyleVersionContext;
  readonly appears: Appearances;
  /**
   * What was made of a clip, to be given again for the very same clip (an object) on the same
   * track in a time line of the same structure: the steps of a history share most of their clips.
   * Only for one input; made new for the next.
   */
  readonly memo?: WeakMap<object, MergedClip> | undefined;
  readonly backgroundOf: (
    scene: SceneKind,
    choice: Readonly<SceneChoice>,
  ) => Readonly<BackgroundLook>;
}

/** What `followLook` gave. */
export interface LookFollowResult<P extends LookProject> {
  project: P;
  /**
   * The items the person's values stay for though the new version gives another, over every clip
   * of the link: `options.<key>`, `theme.<path>`, `place`; each once.
   */
  modified: string[];
  /** How many clips, new-card looks and thumbnails hold at least one such item. */
  modifiedClips: number;
  /** The same items by place of the folder (`styles/combo`, `cards/results`, `thumbnail`), each item once for a place. */
  modifiedPlaces: { place: string; items: string[] }[];
  /** The ids of the tracks added. */
  added: string[];
  /** The places those tracks are for: to be added to `given`. */
  gave: string[];
  /** Whether a track of the version was left out because the project is at its limit of tracks or clips. */
  limited: boolean;
}

/** The part of a clip's look that sits where it is and how big. */
type Place = Pick<MergedLook, 'anchor' | 'transform'>;

/** The options and theme of a card or a thumbnail, and the style they are of. */
interface Valued {
  styleId: string;
  options: OptionValues;
  theme: MergedLook['theme'];
}

/** The options of `styleId`; null for a style the registry does not have. */
function schemaOf(styles: StyleRegistry, styleId: string): OptionSchema | null {
  return styles.get(styleId)?.options ?? null;
}

/** `options` made whole against `schema` (every option given), without what a clip keeps. */
function wholeOptions(schema: OptionSchema, options: OptionValues): OptionValues {
  return resolveOptions(schema, withoutKept(options)).values;
}

/**
 * The base's options in the space of the style `to` a clip is drawn in: made for `from` (the
 * style of the version the base is), carried as a clip's are when its style is replaced.
 */
function baseOptions(
  styles: StyleRegistry,
  options: OptionValues,
  from: string,
  to: string,
): OptionValues {
  const target = schemaOf(styles, to)!;
  const source = from === to ? null : schemaOf(styles, from);
  if (source === null) return wholeOptions(target, options);
  return wholeOptions(target, carryOptions(wholeOptions(source, options), source, target));
}

/** The reserved key of the option `key`'s value; the one of the kept box is its own. */
function optionOfKept(key: string): string | null {
  if (!isKeptKey(key) || key === KEPT_BOX_KEY) return null;
  return key.charAt(5).toLowerCase() + key.slice(6);
}

/** Stands in a base's option for a value the clip keeps waiting: equal to no value there is. */
const WAITING = '\u0000waiting';

/** What one merge gave: the clip's values, whether the place is the new version's, and what stayed the person's. */
interface Merged extends Place {
  options: OptionValues;
  theme: MergedLook['theme'];
  tookPlace: boolean;
  modified: string[];
}

/** One item to merge: the values of the base (null: none), of the clip, and of the new version. */
interface Sides {
  /** The style the clip is drawn in after the change. */
  styleId: string;
  base: (Valued & Partial<Place>) | null;
  /** The clip as it is (its options already carried to `styleId`, what it kept still in them). */
  mine: Valued & Partial<Place>;
  next: Valued & Partial<Place>;
}

/** The look of a side as `mergeLook` takes it. */
function asLook(side: Valued & Partial<Place>, options: OptionValues): MergedLook {
  return {
    options,
    theme: side.theme,
    anchor: side.anchor,
    transform: side.transform,
  };
}

/**
 * `mine` merged with the new version against the base, or given the new version's values whole
 * (`replace`). Null when the merge changes nothing (a style the registry lacks, or no base).
 */
function mergeOne(
  context: StyleVersionContext,
  sides: Sides,
  mode: 'merge' | 'replace',
): Merged | null {
  const schema = schemaOf(context.styles, sides.styleId);
  if (schema === null) return null;
  const next = asLook(sides.next, wholeOptions(schema, sides.next.options));
  if (mode === 'replace') {
    return {
      options: next.options,
      theme: copyData(next.theme),
      anchor: next.anchor,
      transform: next.transform === undefined ? next.transform : copyData(next.transform),
      tookPlace: true,
      modified: [],
    };
  }
  if (sides.base === null) return null;
  const given = wholeOptions(schema, sides.mine.options);
  const fromBase: Record<string, OptionValues[string]> = {
    ...baseOptions(context.styles, sides.base.options, sides.base.styleId, sides.styleId),
  };
  // A value the clip waits to show in another version (it keeps it, and draws the default) is the
  // person's whatever the base gives, even when the default is what the base gave.
  for (const [key, value] of Object.entries(keptOf(sides.mine.options))) {
    const option = optionOfKept(key);
    if (option !== null && !sameData(value, given[option])) fromBase[option] = WAITING;
  }
  const base = asLook(sides.base, fromBase);
  const mine = asLook(sides.mine, given);
  const merged = mergeLook(base, mine, next);
  // The place is the new version's when the person left it as the base had it; else it is theirs.
  const tookPlace = sameData(
    { anchor: base.anchor, transform: base.transform },
    { anchor: mine.anchor, transform: mine.transform },
  );
  // What the clip keeps of an option the merge now gives from the new version is not the person's
  // any more; the rest of what it keeps stays.
  const kept: Record<string, OptionValues[string]> = {};
  for (const [key, value] of Object.entries(keptOf(sides.mine.options))) {
    const option = optionOfKept(key);
    const moved = option !== null && !sameData(merged.look.options[option], given[option]);
    if (!moved && !(tookPlace && key === KEPT_BOX_KEY)) kept[key] = value;
  }
  return {
    options: { ...merged.look.options, ...kept },
    theme: merged.look.theme,
    anchor: merged.look.anchor,
    transform: merged.look.transform,
    tookPlace,
    modified: merged.modified,
  };
}

/** The fields of a saved clip the values of a place are made of. */
const valuesOfSaved = (clip: Pick<ElementClip, 'options' | 'theme' | 'anchor' | 'transform'>) => ({
  options: withoutKept(clip.options),
  theme: clip.theme,
  anchor: clip.anchor,
  transform: clip.transform,
});

/**
 * The places whose values the new version gives differently from the base (a place of the base's
 * that the new version does not give is not one: its clips stay). Every place the new version
 * has that the base had no clip, card or thumbnail for counts.
 */
function differingPlaces(input: LookFollowInput): Set<string> {
  const { base, next, placeOf } = input;
  const out = new Set<string>();
  const baseTracks = base?.tracks?.video ?? [];
  for (const entry of next.tracks?.video ?? []) {
    if (!('clips' in entry)) continue;
    const was = baseTracks.find((track) => 'clips' in track && track.id === entry.id) as
      LayoutPresetVideoTrack | undefined;
    for (const clip of entry.clips) {
      const place = placeOf(clip);
      if (place === null) continue;
      const before = was?.clips.find((candidate) => candidate.type === clip.type);
      if (before === undefined || !sameData(valuesOfSaved(before), valuesOfSaved(clip))) {
        out.add(place);
      }
    }
  }
  const plain = (choice: Valued | undefined) =>
    choice === undefined ? null : { options: withoutKept(choice.options), theme: choice.theme };
  for (const kind of SCENE_KINDS) {
    const place = placeOf({ kind: 'scene', scene: kind });
    const now = next.scenes?.[kind];
    if (place === null || now === undefined) continue;
    const before = base?.scenes?.[kind];
    if (before === undefined || !sameData(now.map(plain), before.map(plain))) out.add(place);
  }
  if (next.thumb !== undefined && !sameData(plain(next.thumb), plain(base?.thumb))) {
    out.add(input.thumbnailPlace);
  }
  return out;
}

/** The places the element tracks of `parts` are for (a track is for the places of its clips). */
export function placesOfTracks(
  parts: Pick<LookParts, 'tracks'>,
  placeOf: (clip: PlacedClip) => string | null,
): string[] {
  const places = new Set<string>();
  for (const entry of parts.tracks?.video ?? []) {
    if (!('clips' in entry)) continue;
    for (const clip of entry.clips) {
      const place = placeOf(clip);
      if (place !== null) places.add(place);
    }
  }
  return [...places];
}

/** Whether the project holds a clip, a card look or the thumbnail drawn in a style of the link's family for its place. */
export function holdsLook(
  project: LookProject,
  input: Pick<LookFollowInput, 'places' | 'placeOf' | 'thumbnailPlace'>,
): boolean {
  const { places, placeOf } = input;
  const inFamily = (place: string | null, styleId: string): boolean =>
    place !== null && places[place]?.family.has(styleId) === true;
  for (const track of project.timeline.video) {
    for (const clip of track.clips) {
      if (
        (clip.kind === 'element' || clip.kind === 'scene') &&
        inFamily(placeOf(clip), clip.styleId)
      ) {
        return true;
      }
    }
  }
  for (const kind of SCENE_KINDS) {
    const place = placeOf({ kind: 'scene', scene: kind });
    if (project.scenes[kind].some((choice) => inFamily(place, choice.styleId))) return true;
  }
  return inFamily(input.thumbnailPlace, project.thumbnail.styleId);
}

/**
 * The tracks the new version has that the project lacks and that are to be added: for places the
 * link has not given yet, with the styles of the family (and, unless the version is put in whole,
 * only while the project holds something of the link and a version was applied before).
 */
function newTracks(before: LookProject, input: LookFollowInput): LayoutPresetVideoTrack[] {
  const { base, next, mode, given } = input;
  const whole = mode === 'replace';
  if (!whole && base === null) return [];
  const have = new Set(before.timeline.video.map((track) => track.id));
  const fresh = (next.tracks?.video ?? []).filter(
    (entry): entry is LayoutPresetVideoTrack =>
      'clips' in entry &&
      !have.has(entry.id) &&
      entry.clips.every((clip) => {
        const place = input.placeOf(clip);
        return (
          place !== null &&
          input.places[place]?.family.has(clip.styleId) === true &&
          (whole || !given.has(place))
        );
      }),
  );
  return fresh.length > 0 && (whole || holdsLook(before, input)) ? fresh : [];
}

/** Puts the tracks `fresh` of the new version on `timeline` as a layout preset puts the ones it adds; the same when that cannot be done. */
function withTracks(
  timeline: EditTimeline,
  fresh: readonly LayoutPresetVideoTrack[],
  next: LookParts,
  appears: Appearances,
): { timeline: EditTimeline; added: string[]; limited: boolean } {
  if (fresh.length === 0) return { timeline, added: [], limited: false };
  const given: LayoutPresetTracks = {
    video: [...fresh],
    audio: [],
    groups: next.tracks?.groups ?? [],
    links: [],
  };
  try {
    const laid = layLayoutPresetTracks(timeline, given, appears, {
      reuse: new Set(),
      keepProjectGroups: true,
      playfieldByCaller: true,
    });
    const had = new Set(timeline.video.map((track) => track.id));
    return {
      timeline: laid.timeline,
      added: laid.timeline.video.map((track) => track.id).filter((id) => !had.has(id)),
      limited: false,
    };
  } catch (error) {
    // `layLayoutPresetTracks` throws a `RangeError` for a limit of tracks or clips.
    if (error instanceof RangeError) return { timeline, added: [], limited: true };
    throw error;
  }
}

/** The numbers of the objects a structure key is made of. */
const OBJECT_NUMBERS = new WeakMap<object, number>();
let objectCount = 0;

/**
 * What the look a clip is given depends on besides the clip itself: the rate and the tracks of its
 * time line and the clips that are no elements (the play, the cards and their backgrounds, effects
 * and media), which tell the n-th card of a kind and where the layout's clips are. Time lines that
 * share those objects have the same key; one that does not has another, also when it is equal.
 */
function structureKey(timeline: Readonly<EditTimeline>): string {
  const parts = [String(timeline.clockRate)];
  for (const track of timeline.video) {
    parts.push(`${track.id}${track.disabled ? '!' : ''}`);
    for (const clip of track.clips) {
      if (clip.kind === 'element') continue;
      let number = OBJECT_NUMBERS.get(clip);
      if (number === undefined) {
        number = ++objectCount;
        OBJECT_NUMBERS.set(clip, number);
      }
      parts.push(String(number));
    }
  }
  return parts.join(',');
}

/** Tells what the merge found of the person's changes. */
class Told {
  readonly items = new Set<string>();
  readonly places = new Map<string, Set<string>>();
  clips = 0;

  add(modified: readonly string[], place: string): void {
    if (modified.length === 0) return;
    this.clips++;
    const own = this.places.get(place) ?? new Set<string>();
    this.places.set(place, own);
    for (const item of modified) {
      this.items.add(item);
      own.add(item);
    }
  }

  /** The items by place, in the order the places were first told. */
  byPlace(): { place: string; items: string[] }[] {
    return [...this.places].map(([place, items]) => ({ place, items: [...items] }));
  }
}

/** What the values of a clip of the link are merged with: the base's and the new version's clips, from `lookOf`. */
interface ClipSides {
  base: VideoClip | null;
  next: VideoClip;
}

/**
 * The elements and cards of `timeline` that are of the link and have a place in the layout, with
 * what the merge makes of their values (`mode` `merge`, `replace` or `compare`). `after` is
 * `timeline` with the styles swapped.
 */
function mergedClips(
  before: EditTimeline,
  after: EditTimeline,
  input: LookFollowInput,
  differing: ReadonlySet<string> | null,
  told: Told,
): Map<string, VideoClip> {
  const { context, places, placeOf } = input;
  const compare = input.mode === 'compare';
  const mode = compare ? 'merge' : (input.mode as 'merge' | 'replace');
  const baseParts = compare ? input.next : input.base;
  const tracksContext = { appears: input.appears, styles: context.styles };
  /** The lookups are costly (each looks at the whole time line), so each is made when a clip needs it. */
  const once = <T>(make: () => T): (() => T) => {
    let made: { value: T } | null = null;
    return () => {
      made ??= { value: make() };
      return made.value;
    };
  };
  const nextTracks = once(() =>
    input.next.tracks === undefined
      ? null
      : presetTracksLookOf(before, input.next.tracks, tracksContext),
  );
  const baseTracks = once(() =>
    baseParts?.tracks === undefined
      ? null
      : presetTracksLookOf(before, baseParts.tracks, tracksContext),
  );
  const nextCards = once(() =>
    input.next.scenes === undefined
      ? null
      : presetScenesLookOf(before, input.next.scenes, input.backgroundOf),
  );
  const baseCards = once(() =>
    baseParts?.scenes === undefined
      ? null
      : presetScenesLookOf(before, baseParts.scenes, input.backgroundOf),
  );

  const where = once(() => structureKey(before));
  const result = new Map<string, VideoClip>();
  const now = new Map<string, VideoClip>(
    after.video.flatMap((track) => track.clips.map((clip): [string, VideoClip] => [clip.id, clip])),
  );
  const sidesOf = (c0: ElementClip | SceneClip, trackId: string): ClipSides | null => {
    const element = c0.kind === 'element';
    const next = (element ? nextTracks()?.(c0, trackId)?.clip : nextCards()?.(c0)) ?? null;
    if (next === null) return null;
    if (mode === 'replace') return { base: null, next };
    const base = (element ? baseTracks()?.(c0, trackId)?.clip : baseCards()?.(c0)) ?? null;
    return base === null ? null : { base, next };
  };
  for (const track of before.video) {
    for (const c0 of track.clips) {
      if (c0.kind !== 'element' && c0.kind !== 'scene') continue;
      const place = placeOf(c0);
      if (place === null || places[place]?.family.has(c0.styleId) !== true) continue;
      if (differing !== null && !differing.has(place)) continue;
      const c1 = now.get(c0.id);
      if (c1 === undefined || c1.kind !== c0.kind) continue;
      // A clip that several steps of a history share (a rewrite of every step) is merged once.
      const known = input.memo?.get(c0);
      if (known !== undefined && known.track === track.id && known.where === where()) {
        told.add(known.modified, place);
        if (known.made !== null) result.set(c1.id, known.made);
        continue;
      }
      const to = places[place]!.to;
      const sides = sidesOf(c0, track.id);
      if (
        sides === null ||
        sides.next.kind !== c0.kind ||
        (sides.next as ElementClip).styleId !== to
      ) {
        input.memo?.set(c0, { track: track.id, where: where(), made: null, modified: [] });
        continue;
      }
      const base = sides.base as ElementClip | SceneClip | null;
      const next = sides.next as ElementClip | SceneClip;
      // The place the person left is decided on the clip as it was, before the swap scaled its box.
      const asMine =
        c1.kind === 'element' && c0.kind === 'element'
          ? { ...c1, anchor: c0.anchor, transform: c0.transform }
          : c1;
      const merged = mergeOne(context, { styleId: to, base, mine: asMine, next }, mode);
      if (merged === null) {
        input.memo?.set(c0, { track: track.id, where: where(), made: null, modified: [] });
        continue;
      }
      told.add(merged.modified, place);
      let out: ElementClip | SceneClip = { ...c1, options: merged.options, theme: merged.theme };
      if (out.kind === 'element' && c1.kind === 'element') {
        // A place the person kept is the one the swap gave (scaled to the new style); the new
        // version's is as it says.
        out = merged.tookPlace
          ? {
              ...out,
              anchor: merged.anchor ?? c1.anchor,
              transform: merged.transform ?? c1.transform,
            }
          : { ...out, anchor: c1.anchor, transform: c1.transform };
      }
      const changed = !sameData(out, c1);
      input.memo?.set(c0, {
        track: track.id,
        where: where(),
        made: changed ? out : null,
        modified: merged.modified,
      });
      if (changed) result.set(c1.id, out);
    }
  }
  return result;
}

/** The new-card looks and the thumbnail after the merge of their values. */
function mergedLooks<P extends LookProject>(
  project: P,
  swapped: Pick<LookProject, 'scenes' | 'thumbnail'>,
  input: LookFollowInput,
  differing: ReadonlySet<string> | null,
  told: Told,
): Pick<LookProject, 'scenes' | 'thumbnail'> {
  const { context, places } = input;
  const compare = input.mode === 'compare';
  const baseParts = compare ? input.next : input.base;
  const mode = compare ? 'merge' : (input.mode as 'merge' | 'replace');
  const merge = (
    place: string | null,
    before: Valued,
    after: Valued,
    next: Valued | undefined,
    base: Valued | undefined,
  ): Valued | null => {
    if (place === null || next === undefined || (differing !== null && !differing.has(place))) {
      return null;
    }
    const versions = places[place];
    if (
      versions === undefined ||
      !versions.family.has(before.styleId) ||
      next.styleId !== versions.to
    ) {
      return null;
    }
    const merged = mergeOne(
      context,
      { styleId: versions.to, base: base ?? null, mine: after, next },
      mode,
    );
    if (merged === null) return null;
    told.add(merged.modified, place);
    return sameData(
      { options: after.options, theme: after.theme },
      { options: merged.options, theme: merged.theme },
    )
      ? null
      : { ...after, options: merged.options, theme: merged.theme };
  };

  let scenes = swapped.scenes;
  for (const kind of SCENE_KINDS) {
    const place = input.placeOf({ kind: 'scene', scene: kind });
    const choices = swapped.scenes[kind].map((choice, index) => {
      const nextList = input.next.scenes?.[kind];
      const baseList = baseParts?.scenes?.[kind];
      const at = (list: readonly SceneChoice[] | undefined) =>
        list?.[Math.min(index, list.length - 1)];
      const made = merge(place, project.scenes[kind][index]!, choice, at(nextList), at(baseList));
      return made === null ? choice : ({ ...choice, ...made } as SceneChoice);
    });
    if (choices.some((choice, index) => choice !== swapped.scenes[kind][index])) {
      scenes = { ...scenes, [kind]: choices };
    }
  }
  const design = swapped.thumbnail;
  const made = merge(
    input.thumbnailPlace,
    project.thumbnail,
    design,
    input.next.thumb,
    baseParts?.thumb,
  );
  const thumbnail = made === null ? design : ({ ...design, ...made } as ThumbnailDesign);
  return { scenes, thumbnail };
}

/** The swaps of the places as `familyTarget` takes them. */
function swapsOf(places: LookFollowInput['places']): StyleVersionSwap[] {
  return Object.values(places).map((place) => ({ family: place.family, to: place.to }));
}

/**
 * `project` with the version of the look `input` describes put in it, as the notes of the module
 * say. The project itself is returned when nothing changes (and always for `compare`).
 */
export function followLook<P extends LookProject>(
  project: P,
  input: LookFollowInput,
): LookFollowResult<P> {
  const swaps = swapsOf(input.places);
  const target = (styleId: string): string | null => familyTarget(swaps, styleId);
  const { context } = input;
  // The style first: the clips of the family are drawn in the version shown, options carried.
  const timeline = swapTimelineStyles(project.timeline, (clip) => target(clip.styleId), context);
  const swapped = {
    scenes: swapSceneStyles(project.scenes, target, context),
    thumbnail: swapThumbnailStyle(project.thumbnail, target(project.thumbnail.styleId), context),
  };
  const told = new Told();
  const skip = input.mode === 'merge' && input.base === null;
  const differing = input.mode === 'merge' && input.base !== null ? differingPlaces(input) : null;
  let valued = timeline;
  let looks = swapped;
  let added: string[] = [];
  let gave: string[] = [];
  let limited = false;
  if (!skip && (differing === null || differing.size > 0)) {
    const merged = mergedClips(project.timeline, timeline, input, differing, told);
    if (merged.size > 0 && input.mode !== 'compare') {
      valued = {
        ...timeline,
        video: timeline.video.map((track) => {
          if (!track.clips.some((clip) => merged.has(clip.id))) return track;
          return { ...track, clips: track.clips.map((clip) => merged.get(clip.id) ?? clip) };
        }),
      };
    }
    looks = mergedLooks(project, swapped, input, differing, told);
  }
  if (input.mode !== 'compare' && !skip) {
    const fresh = newTracks(project, input);
    const laid = withTracks(valued, fresh, input.next, input.appears);
    valued = laid.timeline;
    added = laid.added;
    limited = laid.limited;
    gave = placesOfTracks(
      {
        tracks: { video: fresh.filter((entry) => added.includes(entry.id)) } as LayoutPresetTracks,
      },
      input.placeOf,
    );
  }
  const summary = {
    modified: [...told.items],
    modifiedClips: told.clips,
    modifiedPlaces: told.byPlace(),
    added,
    gave,
    limited,
  };
  if (
    input.mode === 'compare' ||
    (valued === project.timeline &&
      looks.scenes === project.scenes &&
      looks.thumbnail === project.thumbnail)
  ) {
    return { project, ...summary };
  }
  return {
    project: { ...project, timeline: valued, scenes: looks.scenes, thumbnail: looks.thumbnail },
    ...summary,
  };
}
