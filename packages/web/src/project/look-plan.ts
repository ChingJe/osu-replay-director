/**
 * What putting the version of a look a link shows in the project needs: the layout preset parts
 * the version makes (from its `layout.json` and the drafts of its places), those of the version
 * the page applied last (the base of a merge), and the versions of each place. All of it is made
 * from the link's state and the drafts the page holds; nothing is asked of the main process here.
 */

import { sameData } from '@ord/core';
import type {
  InstalledStylePack,
  LayoutPreset,
  LayoutPresetParts,
  StyleFolderState,
} from '@ord/core';
import { holdsLook, placesOfTracks } from '@ord/core/edit';
import type { LookFollowInput, PlaceVersions, PlacedClip } from '@ord/core/edit';
import {
  folderRole,
  frameOfLayout,
  lookFolderToPreset,
  readLayoutFile,
} from '@ord/core/style-folders';
import type { FolderStyle, LayoutFile, LookFrame } from '@ord/core/style-folders';
import { fittedParts, isShrunkFor, misfitOf } from './look-fit.ts';
import type { FitInto, ShapedParts } from './look-fit.ts';
import type { StudioState } from './studio-state.ts';
import { cardBackgroundOf } from './project.ts';
import { shownPlaces, shownStyles, shownVersion } from './style-link-states.ts';
import { swapContext } from './style-swap.ts';

/** The place of the thumbnail in a look folder. */
const THUMBNAIL_PLACE = 'thumbnail';

/** What a version of a look is, as far as putting it in a project needs. */
export interface LookPlan {
  /** The version shown. */
  readonly number: number;
  /** What it gives: the parts of the layout preset its folder makes, in the shape of the project. */
  readonly next: LayoutPresetParts;
  readonly frame: LookFrame;
  /** What the version applied last gave; null when none was applied or it cannot be read now. */
  readonly base: LayoutPresetParts | null;
  /** The ids the shown version has by place, and every id of each place (the family). */
  readonly places: Readonly<Record<string, PlaceVersions>>;
  /** The names of the skins that could not be read, whose elements are not made smaller. */
  readonly unreadSkins: readonly string[];
  /** The places of those elements. */
  readonly unplaced: ReadonlySet<string>;
}

/**
 * A version the page told the main process is in the project, with what it gives: the base of the
 * next merge for as long as the main process does not say it holds that version (the answer is on
 * its way, or could not be told).
 */
export interface ToldVersion {
  readonly number: number;
  /** The SHA-256 of the version's `layout.json`; undefined when the link did not list the version. */
  readonly sha256: string | undefined;
  /** The draft of each place; a number starts at 1 again in every run, so it alone tells no version. */
  readonly styles: Readonly<Record<string, string>>;
  /** Null when they could not be read. */
  readonly parts: LayoutPresetParts | null;
  readonly frame: LookFrame;
}

export type VersionId = Pick<ToldVersion, 'number' | 'sha256' | 'styles'>;

export function versionIdOf(state: StyleFolderState, number: number): VersionId {
  const version = state.versions.find((listed) => listed.number === number);
  return { number, sha256: version?.layout, styles: version?.styles ?? {} };
}

function isVersion(a: VersionId, b: VersionId): boolean {
  return a.number === b.number && a.sha256 === b.sha256 && sameData(a.styles, b.styles);
}

/** Whether the version the main process holds as applied (`applied` of a state) is `told`. */
export function isEchoed(applied: StyleFolderState['applied'], told: ToldVersion): boolean {
  return applied !== null && isVersion(applied, told);
}

/** The version the main process holds as applied, which gives `parts`; null when it holds none. */
export function appliedVersion(
  { applied }: StyleFolderState,
  parts: LayoutPresetParts | null,
): ToldVersion | null {
  if (applied === null) return null;
  const { number, sha256, styles, layout } = applied;
  return { number, sha256, styles, parts, frame: frameOf(applied, layout) };
}

/**
 * Whether the main process is to be told that the version `plan` makes is in the project: it holds
 * another version as applied, or lacks a place of `given`.
 */
export function owesTelling(
  state: StyleFolderState,
  plan: LookPlan,
  given: Iterable<string>,
): boolean {
  const { applied } = state;
  if (applied === null) return true;
  if (!isVersion(applied, versionIdOf(state, plan.number))) return true;
  return [...given].some((place) => !applied.given.includes(place));
}

/** The place a clip of a look belongs to (`styles/combo`, `cards/results`); null when it has none. */
function placeOfClip(clip: PlacedClip): string | null {
  const place = clip.kind === 'scene' ? `cards/${clip.scene}` : `styles/${clip.type}`;
  return folderRole(place) === null ? null : place;
}

function layoutOf(text: string): LayoutFile | null {
  try {
    return readLayoutFile(JSON.parse(text)).layout;
  } catch {
    return null;
  }
}

const FRAMES = new WeakMap<object, LookFrame>();

/** The frame of the layout `text` that `holder` holds, which is read once. */
function frameOf(holder: object, text: string): LookFrame {
  let frame = FRAMES.get(holder);
  if (frame === undefined) {
    frame = frameOfLayout(text);
    FRAMES.set(holder, frame);
  }
  return frame;
}

function shownFrame(state: StyleFolderState): LookFrame {
  return state.shownLayout === null ? 'horizontal' : frameOf(state, state.shownLayout);
}

/**
 * Whether the version shown is for another frame than the one in the project: the background and
 * what is added round a horizontal picture would have to change too, which following does not do.
 */
export function isReshaped(state: StyleFolderState, told: ToldVersion | null): boolean {
  if (state.kind !== 'look' || state.shownLayout === null) return false;
  if (told !== null && !isEchoed(state.applied, told)) return told.frame !== shownFrame(state);
  const { applied } = state;
  return applied !== null && frameOf(applied, applied.layout) !== shownFrame(state);
}

/**
 * The look a `layout.json` makes with the styles `styles` names by place, or null
 * when the text is not a usable layout, a draft is missing or a style it names is not there.
 */
function lookOf(
  text: string,
  styles: Readonly<Record<string, string>>,
  pack: (id: string) => InstalledStylePack | undefined,
): ShapedParts | null {
  const layout = layoutOf(text);
  if (layout === null) return null;
  const held = new Map<string, FolderStyle>();
  for (const [place, id] of Object.entries(styles)) {
    const own = pack(id);
    if (own === undefined) return null;
    held.set(place, { manifest: own.manifest, needs: own.needs, sha256: own.sha256 });
  }
  try {
    return lookFolderToPreset({ layout, styles: held }, { appVersion: '0.0.0', createdAt: '' });
  } catch {
    // A choice names a style the folder has not (a place missing from the version).
    return null;
  }
}

/**
 * The drafts the base is made of: those of the version the page applied last (the main process
 * keeps them with it, so also after the program was closed and the version is no longer listed),
 * else those of the version shown.
 */
export function appliedStyles(state: StyleFolderState): Record<string, string> {
  if (state.applied !== null) return state.applied.styles;
  return shownStyles(state);
}

function unplacedOf({ parts }: ShapedParts, clips: ReadonlySet<string>): Set<string> {
  if (clips.size === 0) return new Set();
  const video = (parts.tracks?.video ?? []).flatMap((track) =>
    'clips' in track ? [{ ...track, clips: track.clips.filter(({ id }) => clips.has(id)) }] : [],
  );
  return new Set(video.flatMap((track) => track.clips.flatMap((clip) => placeOfClip(clip) ?? [])));
}

type FindPack = (id: string) => InstalledStylePack | undefined;

function shownLook(state: StyleFolderState, pack: FindPack): ShapedParts | null {
  const shown = shownVersion(state);
  if (state.kind !== 'look' || shown === undefined || state.shownLayout === null) return null;
  return lookOf(state.shownLayout, shown.styles, pack);
}

function appliedLook(state: StyleFolderState, pack: FindPack): ShapedParts | null {
  return state.applied === null ? null : lookOf(state.applied.layout, appliedStyles(state), pack);
}

/** The shape of the look the version shown is: what `misfitOf` and `isShrunkFor` ask for. */
export function shapeOfShown(state: StyleFolderState): Pick<LayoutPreset, 'shape'> {
  return shownFrame(state) === 'horizontal' ? {} : { shape: 'vertical' };
}

/** Why the version shown cannot be put in a project of `timeline`; null when it can. */
export function lookMisfit(state: StyleFolderState, timeline: FitInto['timeline']): string | null {
  if (state.kind !== 'look' || isShrunkFor(shapeOfShown(state), timeline)) return null;
  return misfitOf(shapeOfShown(state), timeline);
}

/** Reads the skins that say how the look is made smaller; null when it is not, or nothing reads them. */
export function prepareLook(
  state: StyleFolderState,
  pack: FindPack,
  { timeline, fit }: FitInto,
): Promise<unknown> | null {
  if (fit === null || !isShrunkFor({}, timeline)) return null;
  const looks = [shownLook(state, pack), appliedLook(state, pack)].filter(
    (look) => look !== null && isShrunkFor(look, timeline),
  );
  if (looks.length === 0) return null;
  return Promise.all(looks.map((look) => fit.prepare(look!, timeline)));
}

/**
 * The plan for the version `state` shows, from the drafts `pack` gives, for the project `into`;
 * null for a link that is not a look, shows no version, or whose version cannot be read (a draft
 * the page lacks); `unfitted` until `prepareLook` has read the skins it needs. With `told` (what
 * the page told last) that the state does not say is applied yet, the base is that version, not
 * the older one the state still names.
 */
export function lookPlanOf(
  state: StyleFolderState,
  pack: FindPack,
  into: FitInto,
  told: ToldVersion | null = null,
): LookPlan | 'unfitted' | null {
  const look = shownLook(state, pack);
  if (look === null) return null;
  const next = fittedParts(look, into);
  if (next === null) return 'unfitted';
  const plan = {
    number: state.shown,
    next: next.parts,
    frame: shownFrame(state),
    places: shownPlaces(state),
    unreadSkins: next.unreadSkins,
    unplaced: unplacedOf(look, next.unplaced),
  };
  if (told !== null && !isEchoed(state.applied, told)) return { ...plan, base: told.parts };
  const before = appliedLook(state, pack);
  if (before === null) return { ...plan, base: null };
  const base = fittedParts(before, into);
  return base === null ? 'unfitted' : { ...plan, base: base.parts };
}

/** The places the tracks of the version `plan` makes are for: what a whole put-in gives the project. */
export function placesGivenBy(plan: LookPlan): string[] {
  return placesOfTracks(plan.next, placeOfClip);
}

/**
 * What `followLook` is given for `plan` against the project `state` holds; `given` are the places
 * the link has given a track for already.
 */
export function lookInput(
  plan: LookPlan,
  mode: LookFollowInput['mode'],
  state: StudioState,
  given: ReadonlySet<string>,
): LookFollowInput {
  return {
    given,
    places: plan.places,
    placeOf: placeOfClip,
    thumbnailPlace: THUMBNAIL_PLACE,
    placesPlayfield: plan.frame === 'vertical',
    base: plan.base,
    next: plan.next,
    mode,
    context: swapContext(),
    appears: state.editContext().facts.appears,
    backgroundOf: cardBackgroundOf,
  };
}

/**
 * Whether `project` holds a clip, a card look or the thumbnail drawn in a style of the link's
 * family: what a look that is followed has in the project (a look put in meanwhile leaves none).
 */
export function holdsLink(project: StudioState['committed'], link: StyleFolderState): boolean {
  const places = Object.fromEntries(
    Object.entries(link.families).map(([place, ids]) => [place, { family: new Set(ids), to: '' }]),
  );
  return holdsLook(project, { places, placeOf: placeOfClip, thumbnailPlace: THUMBNAIL_PLACE });
}
