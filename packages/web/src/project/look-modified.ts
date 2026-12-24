/**
 * What the person changed in the project that the version a look link shows gives otherwise: the
 * values of the clips, cards and thumbnail of the link that are not what the version says
 * (`followLook` in `compare` mode). It is asked for at every drawing of the panels, so the answer
 * is kept for as long as the parts of the project it reads (the time line, the new-card looks and
 * the thumbnail of what was last committed: the In and Out marks make another project object but
 * none of these), the link's state and the drafts the page holds are the ones it was made from.
 */

import { PLAYFIELD_PLACE, followLook } from '@ord/core/edit';
import { elementName, folderRole, sceneName } from '@ord/core/style-folders';
import type { OptionSpec, StyleFolderState } from '@ord/core';
import { currentStyles, installedPack, installedPacks } from '../render/pack/installed-packs.ts';
import { lookInput, lookMisfit, lookPlanOf } from './look-plan.ts';
import type { StudioState } from './studio-state.ts';

/** What differs. */
export interface LookDifferences {
  /** The items (`options.size`, `theme.accent`, `place`), each once. */
  readonly items: readonly string[];
  /** What differs, one line for each element, card or the thumbnail, by the studio's names (`Combo: position and size`). */
  readonly lines: readonly string[];
}

const NONE: LookDifferences = Object.freeze({ items: [], lines: [] });

/** The name the studio gives the element, card, thumbnail or playfield of a place of the folder. */
function placeName(place: string): string {
  if (place === PLAYFIELD_PLACE) return 'Playfield';
  const role = folderRole(place);
  if (role === null || role.kind === 'thumbnail') return 'Thumbnail';
  return role.kind === 'element' ? elementName(role.type) : sceneName(role.scene);
}

/** What a difference is called to the person: the option's label in the style, `theme accent`, `position and size`. */
function itemName(item: string, schema: readonly OptionSpec[] | undefined): string {
  if (item === 'place') return 'position and size';
  if (item.startsWith('theme.')) return `theme ${item.slice(6).replace(/\./g, ' ')}`;
  const key = item.replace(/^options\./, '');
  return schema?.find((option) => option.key === key)?.label.toLowerCase() ?? key;
}

/** A comparison adds no track, so no place is given. */
const NO_PLACES: ReadonlySet<string> = new Set();

/** The options of the style `styleId` the page holds; undefined for none. */
const styleOptions = (styleId: string | undefined): readonly OptionSpec[] | undefined =>
  styleId === undefined ? undefined : currentStyles().get(styleId)?.options;

export class LookModified {
  private readonly made = new Map<
    string,
    {
      from: readonly (object | null)[];
      state: StyleFolderState;
      packs: object;
      result: LookDifferences;
    }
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
    const result = this.compare(state, link);
    this.made.set(link.link, { from, state: link, packs, result });
    return result;
  }

  private compare(state: StudioState, link: StyleFolderState): LookDifferences {
    const project = state.committed;
    if (lookMisfit(link, project.timeline) !== null) return NONE;
    const plan = lookPlanOf(link, installedPack);
    if (plan === null) return NONE;
    const told = followLook(project, lookInput(plan, 'compare', state, NO_PLACES));
    const places = told.modifiedPlaces;
    if (places.length === 0) return NONE;
    return {
      items: [...new Set(places.flatMap(({ items }) => items))],
      lines: places.map(({ place, items }) => {
        const schema = styleOptions(plan.places[place]?.to);
        return `${placeName(place)}: ${items.map((item) => itemName(item, schema)).join(', ')}`;
      }),
    };
  }

  forget(link?: string): void {
    if (link === undefined) this.made.clear();
    else this.made.delete(link);
  }
}
