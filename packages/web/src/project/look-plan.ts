/**
 * What putting the version of a look a link shows in the project needs: the layout preset parts
 * the version makes (from its `layout.json` and the drafts of its places), those of the version
 * the page applied last (the base of a merge), and the versions of each place. All of it is made
 * from the link's state and the drafts the page holds; nothing is asked of the main process here.
 */

import { sameData } from '@ord/core';
import type {
  FrameShape,
  InstalledStylePack,
  LayoutPreset,
  LayoutPresetParts,
  StyleFolderState,
} from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import { holdsLook, placesOfTracks } from '@ord/core/edit';
import type { LookFollowInput, PlaceVersions, PlacedClip } from '@ord/core/edit';
import {
  folderRole,
  shapeOfLayout,
  lookFolderToPreset,
  readLayoutFile,
} from '@ord/core/style-folders';
import type { FolderStyle, LayoutFile } from '@ord/core/style-folders';
import { misfitOf } from './look-fit.ts';
import type { PartsOfKind } from './look-fit.ts';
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
  readonly shape: FrameShape;
  /** What the version applied last gave; null when none was applied or it cannot be read now. */
  readonly base: LayoutPresetParts | null;
  /** The ids the shown version has by place, and every id of each place (the family). */
  readonly places: Readonly<Record<string, PlaceVersions>>;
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

const SHAPES = new WeakMap<object, FrameShape>();

/** The shape of the layout `text` that `holder` holds, which is read once. */
function shapeHeld(holder: object, text: string): FrameShape {
  let shape = SHAPES.get(holder);
  if (shape === undefined) {
    shape = shapeOfLayout(text);
    SHAPES.set(holder, shape);
  }
  return shape;
}

function shownShape(state: StyleFolderState): FrameShape {
  return state.shownLayout === null ? 'horizontal' : shapeHeld(state, state.shownLayout);
}

/**
 * The look a `layout.json` makes with the styles `styles` names by place, or null
 * when the text is not a usable layout, a draft is missing or a style it names is not there.
 */
function lookOf(
  text: string,
  styles: Readonly<Record<string, string>>,
  pack: (id: string) => InstalledStylePack | undefined,
): PartsOfKind | null {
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

type FindPack = (id: string) => InstalledStylePack | undefined;

function shownLook(state: StyleFolderState, pack: FindPack): PartsOfKind | null {
  const shown = shownVersion(state);
  if (state.kind !== 'look' || shown === undefined || state.shownLayout === null) return null;
  return lookOf(state.shownLayout, shown.styles, pack);
}

function appliedLook(state: StyleFolderState, pack: FindPack): PartsOfKind | null {
  return state.applied === null ? null : lookOf(state.applied.layout, appliedStyles(state), pack);
}

/** The shape of the look the version shown is, as `misfitOf` asks for it. */
function shapeOfShown(state: StyleFolderState): Pick<LayoutPreset, 'shape'> {
  return shownShape(state) === 'horizontal' ? {} : { shape: 'vertical' };
}

/** Why the version shown cannot be put in a project of `timeline`; null when it can. */
export function lookMisfit(
  state: StyleFolderState,
  timeline: Readonly<Pick<EditTimeline, 'shape' | 'others'>>,
): string | null {
  return state.kind === 'look' ? misfitOf(shapeOfShown(state), timeline) : null;
}

/**
 * The plan for the version `state` shows, from the drafts `pack` gives; null for a link that is
 * not a look, shows no version, or whose version cannot be read (a draft the page lacks). With
 * `told` (what the page told last) that the state does not say is applied yet, the base is that
 * version, not the older one the state still names.
 */
export function lookPlanOf(
  state: StyleFolderState,
  pack: FindPack,
  told: ToldVersion | null = null,
): LookPlan | null {
  const look = shownLook(state, pack);
  if (look === null) return null;
  const plan = {
    number: state.shown,
    next: look.parts,
    shape: shownShape(state),
    places: shownPlaces(state),
  };
  if (told !== null && !isEchoed(state.applied, told)) return { ...plan, base: told.parts };
  return { ...plan, base: appliedLook(state, pack)?.parts ?? null };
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
    placesPlayfield: plan.shape === 'vertical',
    base: plan.base,
    next: plan.next,
    mode,
    context: swapContext(),
    appears: state.editContext().facts.first.appears,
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
