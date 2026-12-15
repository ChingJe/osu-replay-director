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
 * what the next merge is made against, also after the program was closed; the places the link
 * has given a track for are told with it, and the track of one of them is never added again. A
 * version whose base (the drafts of the version applied last) cannot be read is not put in until
 * it can: the state is sent again every few seconds.
 */

import type { LayoutPresetParts, StyleFolderState } from '@ord/core';
import { followLook } from '@ord/core/edit';
import type { StyleVersionSwap } from '@ord/core/edit';
import { installedPacks } from '../render/pack/installed-packs.ts';
import type { FetchDrafts } from '../render/pack/draft-packs.ts';
import { appliedStyles, isEchoed, lookInput, lookPlanOf } from './look-plan.ts';
import type { LookPlan, ToldVersion } from './look-plan.ts';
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
   * open, and which places a track was given for; called only for the project the version was put
   * in. It does not fail: what could not be told is told again at the next chance.
   */
  applied(
    link: string,
    number: number,
    given: readonly string[],
    parts: LayoutPresetParts,
  ): Promise<void>;
  /** The version of `link` the page told last that the main process may not hold yet; null when none. */
  told(link: string): ToldVersion | null;
  /** Tells the person something (a message in English). */
  tell(message: string): void;
  /** Runs `run` once after `ms` milliseconds; returns what cancels it. */
  after(ms: number, run: () => void): () => void;
}

/**
 * How long to wait before each new try to get the drafts of a version the page could not get
 * (the main process also sends the state again every few seconds, which tries once more).
 */
export const DRAFT_RETRY_MS: readonly number[] = [2000, 6000, 18_000];

/** The swaps that draw each place of `state` in the version it shows; none when it shows none. */
function swapsOf(state: StyleFolderState): StyleVersionSwap[] {
  return Object.entries(shownStyles(state)).map(([place, to]) => ({
    family: new Set([...(state.families[place] ?? []), to]),
    to,
  }));
}

/** What was applied of a link: its swaps, for a look the plan and the places given, the revision they were made from, the project. */
interface Done {
  swaps: StyleVersionSwap[];
  plan: LookPlan | null;
  /** The places the link has given a track for (a look only). */
  given: ReadonlySet<string>;
  revision: number;
  whose: object;
}

/** What the person can be told about a link. */
type Problem = 'failed' | 'limited' | 'drafts';

const MESSAGES: Record<Problem, (name: string) => string> = {
  failed: (name) =>
    `The style folder "${name}" could not be put in the project. It is tried again.`,
  limited: (name) => `The style folder "${name}" has a track that the project has no room for.`,
  drafts: (name) => `The styles of the style folder "${name}" could not be loaded.`,
};

/** What the merges of a rewrite found, by link. */
interface Rewritten {
  /** The links whose merge threw. */
  readonly failed: Set<string>;
  /** The links with a track the project at its current step has no room for. */
  readonly limited: Set<string>;
  /** The places a track was added for, in any step. */
  readonly gave: Map<string, Set<string>>;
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

/** The places given a track for that the main process was told of or the page gave since. */
function givenOf(state: StyleFolderState, since: ReadonlySet<string> | undefined): Set<string> {
  return new Set([...(state.applied?.given ?? []), ...(since ?? [])]);
}

export class LinkApplier {
  /** What was applied of each link, as it was last applied. */
  private readonly applied = new Map<string, Done>();
  private readonly busy = new Set<string>();
  /** The problem the person was told of for each link, until the link is applied again without it. */
  private readonly reported = new Map<string, Problem>();
  /** The tries made to get the drafts of each link, and what cancels the next one. */
  private readonly retries = new Map<string, { tries: number; cancel: () => void }>();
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
    return (this.applied.get(link)?.revision ?? -1) >= held.revision;
  }

  forget(link?: string): void {
    for (const [own, retry] of this.retries) {
      if (link !== undefined && own !== link) continue;
      retry.cancel();
      this.retries.delete(own);
    }
    if (link === undefined) {
      this.applied.clear();
      this.reported.clear();
    } else {
      this.applied.delete(link);
      this.reported.delete(link);
    }
  }

  private stopRetrying(link: string): void {
    this.retries.get(link)?.cancel();
    this.retries.delete(link);
  }

  /**
   * The drafts of the version of `link` could not be had: tries again after a longer wait each
   * time; when the last try has failed, the person is told once. The state the main process
   * sends again still tries after that.
   */
  private retryLater(link: string): void {
    const now = this.retries.get(link);
    const tries = now?.tries ?? 0;
    now?.cancel();
    if (tries >= DRAFT_RETRY_MS.length) {
      // The tries stay counted, so that the states sent again do not start another round.
      this.retries.set(link, { tries, cancel: () => {} });
      this.report(link, 'drafts');
      return;
    }
    const cancel = this.host.after(DRAFT_RETRY_MS[tries]!, () => void this.apply(link));
    this.retries.set(link, { tries: tries + 1, cancel });
  }

  /**
   * A version of `link` that could not be put in: nothing counts as applied for the link, so the
   * state that comes next tries again; the person is told once until the link is put in.
   */
  private fail(link: string): void {
    this.applied.delete(link);
    this.report(link, 'failed');
  }

  private report(link: string, problem: Problem): void {
    if (this.reported.get(link) === problem) return;
    this.reported.set(link, problem);
    const name = this.states.get(link)?.name ?? 'a style folder';
    this.host.tell(MESSAGES[problem](name));
  }

  /**
   * Puts the version `link` shows in the project; a run that is going on takes the newest state
   * when it comes round again. A failure is contained: see {@link LinkApplier.fail}.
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
        if (!ready) {
          this.retryLater(link);
          return;
        }
        // The drafts of the version applied last are what a merge is made against: without them
        // nothing is put in (as when a draft of the version shown is missing), and it is tried
        // again when the state comes again.
        const told = this.host.told(link);
        const pending = told !== null && !isEchoed(state.applied, told);
        if (state.kind === 'look' && state.applied !== null && !pending) {
          if (!(await prepareDrafts(appliedIds(state), this.host.fetch))) {
            this.retryLater(link);
            return;
          }
        }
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
        const plan = lookPlanOf(state, packOf, told);
        const given = givenOf(state, this.applied.get(link)?.given);
        this.applied.set(link, { swaps, plan, given, revision: state.revision, whose });
        const { failed, limited } = this.rewrite(target, whose);
        if (failed.has(link)) return;
        if (limited.has(link)) this.report(link, 'limited');
        else this.reported.delete(link);
        this.stopRetrying(link);
        if (plan !== null && state.applied !== null && this.stillHere(target, whose)) {
          const now = this.applied.get(link)!.given;
          if (this.toTell(state, plan, now)) {
            // The main process keeps the version the next merge is made against.
            void this.host.applied(link, plan.number, [...now], plan.next);
          }
        }
        return;
      }
    } catch {
      this.fail(link);
    } finally {
      this.busy.delete(link);
    }
  }

  /** Whether the main process is to be told that the version `plan` makes is in the project, or of places given. */
  private toTell(state: StyleFolderState, plan: LookPlan, given: ReadonlySet<string>): boolean {
    const { applied } = state;
    if (applied === null) return true;
    if (applied.number !== plan.number || applied.sha256 !== shownSha(state)) return true;
    return [...given].some((place) => !applied.given.includes(place));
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
    if (staysBehind(state.project, swaps)) this.rewrite(state, state.lineage);
  }

  /**
   * Puts every link of the project `whose` names in `target` as a change that is no step of the
   * history. The links whose version could not be put in are failed. The places a track was added
   * for, in any step, are given from now on: the track of one of them is never added again.
   * Nothing escapes: a throw of one link's merge leaves the others, and the project, as they are.
   */
  private rewrite(target: StudioState, whose: object): Rewritten {
    const outcome: Rewritten = { failed: new Set(), limited: new Set(), gave: new Map() };
    target.rewrite(this.change(whose, target, outcome));
    for (const link of outcome.failed) this.fail(link);
    for (const [link, places] of outcome.gave) {
      const entry = this.applied.get(link);
      if (entry === undefined || outcome.failed.has(link)) continue;
      this.applied.set(link, { ...entry, given: new Set([...entry.given, ...places]) });
    }
    return outcome;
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
   * look the styles with the values of its layout merged. What the merges found is added to
   * `outcome`; a link whose merge throws is left out of the steps after it.
   */
  private change(
    whose: object,
    target: StudioState,
    outcome: Rewritten,
  ): (project: StudioProject) => StudioProject {
    const current = target.committed;
    const entries = [...this.applied].filter(([, entry]) => entry.whose === whose);
    const swaps = entries
      .filter(([, entry]) => entry.plan === null)
      .flatMap(([, entry]) => entry.swaps);
    const styles = swapFamilies(swaps);
    // One input for every step of the history: the clips the steps share are merged once.
    const inputs = entries.flatMap(([link, entry]) =>
      entry.plan === null
        ? []
        : [
            {
              link,
              input: {
                ...lookInput(entry.plan, 'merge', target, entry.given),
                memo: new WeakMap(),
              },
            },
          ],
    );
    return (project) => {
      let next = styles(project);
      for (const { link, input } of inputs) {
        if (outcome.failed.has(link)) continue;
        try {
          const followed = followLook(next, input);
          next = followed.project;
          const places = outcome.gave.get(link) ?? new Set<string>();
          for (const place of followed.gave) places.add(place);
          outcome.gave.set(link, places);
          // The person is told of the project as it is, not of a step of its history.
          if (followed.limited && project === current) outcome.limited.add(link);
        } catch {
          outcome.failed.add(link);
        }
      }
      return next;
    };
  }
}
