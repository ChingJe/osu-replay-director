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
 *
 * A look (a folder with a `layout.json`) is put in the project with `followLook`: the styles as
 * for a folder of one style, and the values of the layout merged against the version applied
 * last. Once a version is in the project the main process is told (`ApplyHost.applied`), which is
 * what the next merge is made against, also after the program was closed.
 */

import type { StyleFolderState } from '@ord/core';
import { followLook } from '@ord/core/edit';
import type { StyleVersionSwap } from '@ord/core/edit';
import { installedPacks } from '../render/pack/installed-packs.ts';
import type { FetchDrafts } from '../render/pack/draft-packs.ts';
import { appliedStyles, lookInput, lookPlanOf } from './look-plan.ts';
import type { LookPlan } from './look-plan.ts';
import { shownStyles } from './style-link-states.ts';
import type { LinkStates } from './style-link-states.ts';
import { prepareDrafts } from './style-link-pictures.ts';
import { staysBehind, swapFamilies } from './style-swap.ts';
import type { StudioProject } from './project.ts';
import type { StudioState } from './studio-state.ts';

/** What the applier asks of the follower it is part of. */
export interface ApplyHost {
  /** The state of the open project; null before it exists. */
  state(): StudioState | null;
  /** The project the links in `LinkStates` were told for (null: not known yet). */
  bound(): object | null;
  disposed(): boolean;
  fetch: FetchDrafts;
  /**
   * Tells the main process that version `number` of the look `link` is in the project the page has
   * open; called only for the project the version was put in.
   */
  applied(link: string, number: number): Promise<void>;
}

/** The swaps that draw each place of `state` in the version it shows; none when it shows none. */
function swapsOf(state: StyleFolderState): StyleVersionSwap[] {
  return Object.entries(shownStyles(state)).map(([place, to]) => ({
    family: new Set([...(state.families[place] ?? []), to]),
    to,
  }));
}

/** What was applied of a link: its swaps, for a look the plan, the revision they were made from, the project. */
interface Done {
  swaps: StyleVersionSwap[];
  plan: LookPlan | null;
  revision: number;
  whose: object;
}

/** The pack of the style `id` the page holds (an installed one or a draft). */
const packOf = (id: string) => installedPacks().find((pack) => pack.manifest.id === id);

/** The ids of the drafts of the version `state` says was applied last (those that are not the version shown). */
function appliedIds(state: StyleFolderState): string[] {
  return Object.values(appliedStyles(state));
}

/** The SHA-256 of the `layout.json` of the version `state` shows. */
function shownSha(state: StyleFolderState): string | undefined {
  return state.versions.find((version) => version.number === state.shown)?.layout;
}

export class LinkApplier {
  /** What was applied of each link, as it was last applied. */
  private readonly applied = new Map<string, Done>();
  private readonly busy = new Set<string>();
  /** The looks whose version was put in the project, with the main process not told yet. */
  private readonly untold = new Set<string>();
  private readonly states: LinkStates;
  private readonly host: ApplyHost;

  constructor(states: LinkStates, host: ApplyHost) {
    this.states = states;
    this.host = host;
  }

  /** Whether the version of `link` that is held was applied (or there is nothing to apply). */
  isCurrent(link: string): boolean {
    const held = this.states.get(link);
    if (held === undefined) return true;
    // A look whose version the main process was not told of (or not yet) is not current.
    return (this.applied.get(link)?.revision ?? -1) >= held.revision && !this.untold.has(link);
  }

  forget(link?: string): void {
    if (link === undefined) {
      this.applied.clear();
      this.untold.clear();
    } else {
      this.applied.delete(link);
      this.untold.delete(link);
    }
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
        // The drafts of the version applied last are what a merge is made against: without them
        // the values are left as they are.
        if (state.kind === 'look') await prepareDrafts(appliedIds(state), this.host.fetch);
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
        const plan = lookPlanOf(state, packOf);
        this.applied.set(link, { swaps, plan, revision: state.revision, whose });
        target.rewrite(this.change(whose, target));
        this.untold.delete(link);
        if (plan?.base != null && this.toTell(state, plan) && this.stillHere(target, whose)) {
          // The main process keeps the version the next merge is made against. When that fails
          // the link is not current: the state is sent again every few seconds, which puts the
          // version in the project again (the same project comes out) and tells again.
          this.untold.add(link);
          this.host.applied(link, plan.number).then(
            () => this.untold.delete(link),
            () => {},
          );
        }
        return;
      }
    } finally {
      this.busy.delete(link);
    }
  }

  /** Whether the main process is to be told that the version `plan` makes is in the project. */
  private toTell(state: StyleFolderState, plan: LookPlan): boolean {
    const { applied } = state;
    return applied === null || applied.number !== plan.number || applied.sha256 !== shownSha(state);
  }

  /** Whether the project `whose` names is still the one `target` holds and the links are told for. */
  private stillHere(target: StudioState, whose: object): boolean {
    const bound = this.host.bound();
    return (
      this.host.state() === target &&
      target.lineage === whose &&
      (bound === null || bound === whose) &&
      !this.host.disposed()
    );
  }

  /** A project change that put an earlier version of a link's style in the project is undone at once. */
  keepUp(): void {
    const state = this.host.state();
    if (state === null || this.applied.size === 0) return;
    const swaps = this.swapsFor(state.lineage);
    if (staysBehind(state.project, swaps)) state.rewrite(this.change(state.lineage, state));
  }

  /** The swaps made for the project `whose` names: what was made for another is never applied. */
  private swapsFor(whose: object): StyleVersionSwap[] {
    return [...this.applied.values()]
      .filter((entry) => entry.whose === whose)
      .flatMap((entry) => entry.swaps);
  }

  /**
   * The change of a project that puts every link of the project `whose` names in the version it
   * shows: the styles of the folders of one style (and of the looks that have no plan), and for a
   * look the styles with the values of its layout merged.
   */
  private change(whose: object, target: StudioState): (project: StudioProject) => StudioProject {
    const entries = [...this.applied.values()].filter((entry) => entry.whose === whose);
    const looks = entries.flatMap((entry) => (entry.plan === null ? [] : [entry.plan]));
    const swaps = entries.filter((entry) => entry.plan === null).flatMap((entry) => entry.swaps);
    const styles = swapFamilies(swaps);
    // One input for every step of the history: the clips the steps share are merged once.
    const inputs = looks.map((plan) => ({
      ...lookInput(plan, 'merge', target),
      memo: new WeakMap(),
    }));
    return (project) => {
      let next = styles(project);
      for (const input of inputs) next = followLook(next, input).project;
      return next;
    };
  }
}
