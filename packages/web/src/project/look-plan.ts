/**
 * What putting the version of a look a link shows in the project needs: the layout preset parts
 * the version makes (from its `layout.json` and the drafts of its places), those of the version
 * the page applied last (the base of a merge), and the versions of each place. All of it is made
 * from the link's state and the drafts the page holds; nothing is asked of the main process here.
 */

import type { InstalledStylePack, LayoutPresetParts, StyleFolderState } from '@ord/core';
import { holdsLook, placesOfTracks } from '@ord/core/edit';
import type { LookFollowInput, PlaceVersions, PlacedClip } from '@ord/core/edit';
import { folderRole, lookFolderToPreset, readLayoutFile } from '@ord/core/style-folders';
import type { FolderStyle } from '@ord/core/style-folders';
import type { StudioState } from './studio-state.ts';
import { cardBackgroundOf } from './project.ts';
import { swapContext } from './style-swap.ts';

/** The place of the thumbnail in a look folder. */
const THUMBNAIL_PLACE = 'thumbnail';

/** What a version of a look is, as far as putting it in a project needs. */
export interface LookPlan {
  /** The version shown. */
  readonly number: number;
  /** What it gives: the parts of the layout preset its folder makes. */
  readonly next: LayoutPresetParts;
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
  readonly parts: LayoutPresetParts;
}

/** Whether the version the main process holds as applied (`applied` of a state) is `told`. */
export function isEchoed(applied: StyleFolderState['applied'], told: ToldVersion): boolean {
  return applied !== null && applied.number === told.number && applied.sha256 === told.sha256;
}

/** The SHA-256 of the `layout.json` of the version `state` shows. */
function shownSha(state: StyleFolderState): string | undefined {
  return state.versions.find((version) => version.number === state.shown)?.layout;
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
  if (applied.number !== plan.number || applied.sha256 !== shownSha(state)) return true;
  return [...given].some((place) => !applied.given.includes(place));
}

/** The place a clip of a look belongs to (`styles/combo`, `cards/results`); null when it has none. */
function placeOfClip(clip: PlacedClip): string | null {
  const place = clip.kind === 'scene' ? `cards/${clip.scene}` : `styles/${clip.type}`;
  return folderRole(place) === null ? null : place;
}

/**
 * The layout preset parts a `layout.json` makes with the styles `styles` names by place, or null
 * when the text is not a usable layout, a draft is missing or a style it names is not there.
 */
function partsOf(
  text: string,
  styles: Readonly<Record<string, string>>,
  pack: (id: string) => InstalledStylePack | undefined,
): LayoutPresetParts | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const { layout } = readLayoutFile(json);
  if (layout === null) return null;
  const held = new Map<string, FolderStyle>();
  for (const [place, id] of Object.entries(styles)) {
    const own = pack(id);
    if (own === undefined) return null;
    held.set(place, { manifest: own.manifest, needs: own.needs, sha256: own.sha256 });
  }
  try {
    return lookFolderToPreset({ layout, styles: held }, { appVersion: '0.0.0', createdAt: '' })
      .parts;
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
  return state.versions.find((version) => version.number === state.shown)?.styles ?? {};
}

/**
 * The plan for the version `state` shows, from the drafts `pack` gives; null for a link that is
 * not a look, shows no version, or whose version cannot be read (a draft the page lacks). With
 * `told` (what the page told last) that the state does not say is applied yet, the base is
 * that version, not the older one the state still names.
 */
export function lookPlanOf(
  state: StyleFolderState,
  pack: (id: string) => InstalledStylePack | undefined,
  told: ToldVersion | null = null,
): LookPlan | null {
  const shown = state.versions.find((version) => version.number === state.shown);
  if (state.kind !== 'look' || shown === undefined || state.shownLayout === null) return null;
  const next = partsOf(state.shownLayout, shown.styles, pack);
  if (next === null) return null;
  const pending = told !== null && !isEchoed(state.applied, told);
  const base = pending
    ? told.parts
    : state.applied === null
      ? null
      : partsOf(state.applied.layout, appliedStyles(state), pack);
  const places = Object.fromEntries(
    Object.entries(shown.styles).map(([place, to]) => [
      place,
      { family: new Set([...(state.families[place] ?? []), to]), to },
    ]),
  );
  return { number: shown.number, next, base, places };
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
