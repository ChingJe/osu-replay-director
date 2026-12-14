/**
 * Putting the version each link shows in the project the studio holds: the drafts it names are
 * fetched and their pictures loaded first, then every clip, card, new-card look and thumbnail of
 * the link's family is drawn in it as a change that is no step of the history
 * (`StudioState.rewrite`). One run at a time for a link; a state that comes while the drafts load
 * takes the place of the one waited for.
 *
 * What was applied belongs to the project it was applied to (`StudioState.lineage`): it is never
 * applied to another project that is put in the same state, and it is put right again at once when
 * something puts an older version back (an undo to a state made before the link, a layout preset
 * saved earlier).
 */

import type { StyleFolderState } from '@ord/core';
import type { StyleVersionSwap } from '@ord/core/edit';
import type { FetchDrafts } from '../render/pack/draft-packs.ts';
import { shownStyles } from './style-link-states.ts';
import type { LinkStates } from './style-link-states.ts';
import { prepareDrafts } from './style-link-pictures.ts';
import { staysBehind, swapFamilies } from './style-swap.ts';
import type { StudioState } from './studio-state.ts';

/** What the applier asks of the follower it is part of. */
export interface ApplyHost {
  /** The state of the open project; null before it exists. */
  state(): StudioState | null;
  /** The project the links in `LinkStates` were told for (null: not known yet). */
  bound(): object | null;
  disposed(): boolean;
  fetch: FetchDrafts;
}

/** The swaps that draw each place of `state` in the version it shows; none when it shows none. */
function swapsOf(state: StyleFolderState): StyleVersionSwap[] {
  return Object.entries(shownStyles(state)).map(([place, to]) => ({
    family: new Set([...(state.families[place] ?? []), to]),
    to,
  }));
}

export class LinkApplier {
  /** The swaps of each link as they were last applied, the revision they were made from, and the project they were applied to. */
  private readonly applied = new Map<
    string,
    { swaps: StyleVersionSwap[]; revision: number; whose: object }
  >();
  private readonly busy = new Set<string>();
  private readonly states: LinkStates;
  private readonly host: ApplyHost;

  constructor(states: LinkStates, host: ApplyHost) {
    this.states = states;
    this.host = host;
  }

  /** Whether the version of `link` that is held was applied (or there is nothing to apply). */
  isCurrent(link: string): boolean {
    const held = this.states.get(link);
    return held === undefined || (this.applied.get(link)?.revision ?? -1) >= held.revision;
  }

  forget(link?: string): void {
    if (link === undefined) this.applied.clear();
    else this.applied.delete(link);
  }

  /**
   * Puts the version `link` shows in the project; a run that is going on takes the newest state
   * when it comes round again.
   */
  async apply(link: string): Promise<void> {
    if (this.busy.has(link)) return;
    this.busy.add(link);
    try {
      for (;;) {
        const state = this.states.get(link);
        const target = this.host.state();
        if (state === undefined || target === null || this.host.disposed()) return;
        const whose = target.lineage;
        // The links were told for another project than this one: nothing of them is put in it.
        const bound = this.host.bound();
        if (bound !== null && bound !== whose) return;
        const swaps = swapsOf(state);
        if (swaps.length === 0) return;
        const ready = await prepareDrafts(
          swaps.map((swap) => swap.to),
          this.host.fetch,
        );
        if (!ready) return;
        // A newer state came, or the link or the project went, while the drafts loaded.
        if (
          this.states.get(link) !== state ||
          this.host.state() !== target ||
          target.lineage !== whose ||
          this.host.disposed()
        ) {
          if (this.states.get(link) !== undefined && !this.host.disposed()) continue;
          return;
        }
        this.applied.set(link, { swaps, revision: state.revision, whose });
        target.rewrite(swapFamilies(this.swapsFor(whose)));
        return;
      }
    } finally {
      this.busy.delete(link);
    }
  }

  /** A project change that put an earlier version of a link's style in the project is undone at once. */
  keepUp(): void {
    const state = this.host.state();
    if (state === null || this.applied.size === 0) return;
    const swaps = this.swapsFor(state.lineage);
    if (staysBehind(state.project, swaps)) state.rewrite(swapFamilies(swaps));
  }

  /** The swaps made for the project `whose` names: what was made for another is never applied. */
  private swapsFor(whose: object): StyleVersionSwap[] {
    return [...this.applied.values()]
      .filter((entry) => entry.whose === whose)
      .flatMap((entry) => entry.swaps);
  }
}
