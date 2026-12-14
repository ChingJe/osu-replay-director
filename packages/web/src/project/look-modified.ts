/**
 * What the person changed in the project that the version a look link shows gives otherwise: the
 * values of the clips, cards and thumbnail of the link that are not what the version says
 * (`followLook` in `compare` mode). It is asked for at every drawing of the panels, so the answer
 * is kept for as long as the parts of the project it reads (the time line, the new-card looks and
 * the thumbnail of what was last committed: the In and Out marks make another project object but
 * none of these), the link's state and the drafts the page holds are the ones it was made from.
 */

import { followLook } from '@ord/core/edit';
import type { StyleFolderState } from '@ord/core';
import { installedPacks } from '../render/pack/installed-packs.ts';
import { lookInput, lookPlanOf } from './look-plan.ts';
import type { StudioState } from './studio-state.ts';

/** What differs. */
export interface LookDifferences {
  /** The items (`options.size`, `theme.accent`, `place`), each once. */
  readonly items: readonly string[];
  /** How many clips, new-card looks and thumbnails hold one. */
  readonly clips: number;
}

const NONE: LookDifferences = Object.freeze({ items: [], clips: 0 });

/** A comparison adds no track, so no place is given. */
const NO_PLACES: ReadonlySet<string> = new Set();

export class LookModified {
  private readonly made = new Map<
    string,
    { from: readonly object[]; state: StyleFolderState; packs: object; result: LookDifferences }
  >();

  /** The differences of the project `state` holds from the version `link` shows; none for a link that is no look. */
  of(state: StudioState | null, link: StyleFolderState): LookDifferences {
    if (state === null || link.kind !== 'look') return NONE;
    const project = state.committed;
    const from = [project.timeline, project.scenes, project.thumbnail];
    const packs = installedPacks();
    const had = this.made.get(link.link);
    if (
      had !== undefined &&
      had.state === link &&
      had.packs === packs &&
      had.from.every((part, index) => part === from[index])
    ) {
      return had.result;
    }
    const plan = lookPlanOf(link, (id) => packs.find((pack) => pack.manifest.id === id));
    let result = NONE;
    if (plan !== null) {
      const told = followLook(project, lookInput(plan, 'compare', state, NO_PLACES));
      if (told.modified.length > 0) result = { items: told.modified, clips: told.modifiedClips };
    }
    this.made.set(link.link, { from, state: link, packs, result });
    return result;
  }

  forget(link?: string): void {
    if (link === undefined) this.made.clear();
    else this.made.delete(link);
  }
}
