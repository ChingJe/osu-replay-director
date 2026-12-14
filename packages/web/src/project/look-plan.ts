/**
 * What putting the version of a look a link shows in the project needs: the layout preset parts
 * the version makes (from its `layout.json` and the drafts of its places), those of the version
 * the page applied last (the base of a merge), and the versions of each place. All of it is made
 * from the link's state and the drafts the page holds; nothing is asked of the main process here.
 */

import type { InstalledStylePack, LayoutPresetParts, StyleFolderState } from '@ord/core';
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
 * The version the base is made of: the listed one that has the layout applied last (the one with
 * the number applied last, when several have it), else the one shown (a version of an earlier run,
 * or one the list dropped: its styles are taken to be the shown version's).
 */
export function appliedStyles(state: StyleFolderState): Record<string, string> {
  const { applied } = state;
  const shown = state.versions.find((version) => version.number === state.shown);
  if (applied === null) return shown?.styles ?? {};
  const same = state.versions.filter((version) => version.layout === applied.sha256);
  const named = same.find((version) => version.number === applied.number) ?? same.at(-1);
  return (named ?? shown)?.styles ?? {};
}

/**
 * The plan for the version `state` shows, from the drafts `pack` gives; null for a link that is
 * not a look, shows no version, or whose version cannot be read (a draft the page lacks).
 */
export function lookPlanOf(
  state: StyleFolderState,
  pack: (id: string) => InstalledStylePack | undefined,
): LookPlan | null {
  const shown = state.versions.find((version) => version.number === state.shown);
  if (state.kind !== 'look' || shown === undefined || state.shownLayout === null) return null;
  const next = partsOf(state.shownLayout, shown.styles, pack);
  if (next === null) return null;
  const base =
    state.applied === null ? null : partsOf(state.applied.layout, appliedStyles(state), pack);
  const places = Object.fromEntries(
    Object.entries(shown.styles).map(([place, to]) => [
      place,
      { family: new Set([...(state.families[place] ?? []), to]), to },
    ]),
  );
  return { number: shown.number, next, base, places };
}

/** What `followLook` is given for `plan` against the project `state` holds. */
export function lookInput(
  plan: LookPlan,
  mode: LookFollowInput['mode'],
  state: StudioState,
): LookFollowInput {
  return {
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
