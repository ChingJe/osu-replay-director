/**
 * What the page knows of the links of the open project: the latest state of each, taken by its
 * revision (`LinkStates.take`). This is also the one place that says which version of a state is
 * the one shown, and the versions of each place that follow from it.
 */

import type { StyleFolderState } from '@ord/core';
import type { PlaceVersions } from '@ord/core/edit';

/** The version of `state` that is shown; undefined for a number the list does not have. */
export function shownVersion(
  state: StyleFolderState,
): StyleFolderState['versions'][number] | undefined {
  return state.versions.find((version) => version.number === state.shown);
}

/** The draft ids of the version shown, by place (empty when none is shown). */
export function shownStyles(state: StyleFolderState): Record<string, string> {
  return shownVersion(state)?.styles ?? {};
}

/** The draft of the version shown for a folder of one style (the place `''`). */
export function shownDraft(state: StyleFolderState): string | undefined {
  return shownStyles(state)[''];
}

/**
 * Each place of the version shown with the draft it is drawn in and the family of that place:
 * every id of its versions, the one shown among them.
 */
export function shownPlaces(state: StyleFolderState): Record<string, PlaceVersions> {
  return Object.fromEntries(
    Object.entries(shownStyles(state)).map(([place, to]) => [
      place,
      { family: new Set([...(state.families[place] ?? []), to]), to },
    ]),
  );
}

/** What came of a state offered to {@link LinkStates.take}. */
export type Taken =
  /** It is newer than what was held: now held. */
  | 'new'
  /** It has the revision held: nothing is new. */
  | 'again'
  /** It is older, or of a link the project does not have. */
  | 'ignored';

export class LinkStates {
  private readonly held = new Map<string, StyleFolderState>();

  get(link: string): StyleFolderState | undefined {
    return this.held.get(link);
  }

  /** The states held, in the order the links were made. */
  all(): StyleFolderState[] {
    return [...this.held.values()];
  }

  /**
   * Takes `state` when it is of a link held, or when `adding` says it is one the project has
   * (what the main process answers `follow` with, or a link the person just made), and newer
   * than the one held. The main process sends a state whole at every change and again every few
   * seconds, so what arrives may be late, repeated, reordered or missing: only a state with a
   * higher revision than the one held is taken, and a state of a link the project does not have
   * (it was left, or it is another project's) is ignored.
   */
  take(state: StyleFolderState, adding: boolean): Taken {
    const had = this.held.get(state.link);
    if (had === undefined && !adding) return 'ignored';
    if (had !== undefined && state.revision < had.revision) return 'ignored';
    if (had !== undefined && state.revision === had.revision) return 'again';
    this.held.set(state.link, state);
    return 'new';
  }

  drop(link: string): void {
    this.held.delete(link);
  }

  clear(): void {
    this.held.clear();
  }

  /** The links held that are not among `links`. */
  missingFrom(links: ReadonlySet<string>): string[] {
    return [...this.held.keys()].filter((link) => !links.has(link));
  }

  /** The state of the link that has `styleId` among the ids of its versions; null when none. */
  linkOf(styleId: string): StyleFolderState | null {
    for (const state of this.held.values()) {
      if (Object.values(state.families).some((ids) => ids.includes(styleId))) return state;
    }
    return null;
  }

  /** The ids of the drafts every link shows now, or gave the project last. */
  drawnIds(): Set<string> {
    return new Set(
      this.all().flatMap((state) => [
        ...Object.values(shownStyles(state)),
        ...Object.values(state.applied?.styles ?? {}),
      ]),
    );
  }
}
