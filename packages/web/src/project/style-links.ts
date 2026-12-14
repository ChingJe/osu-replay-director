/**
 * The page's side of the style folders the person watches: it holds the state the main process
 * sends of each link of the open project, and keeps the project drawn in the version each link
 * shows. A folder is edited by someone else (an editor, a program); the main process reads it,
 * keeps every usable version as a draft (an ordinary style pack) and says which one to show.
 * All the page does is replace, in the project it has open, the styles of a link's earlier
 * versions with the one shown (see `swapFamilies`), as a change that is no step of the history
 * (`StudioState.rewrite`): an undo goes back to what the person did, drawn in the style shown now.
 *
 * What it relies on, and what it does not:
 * - A state is the whole of the link and carries a `revision`; the main process sends it at every
 *   change and again every few seconds, so the page takes any state whose revision is higher
 *   than the one it has and loses nothing by missing, repeating or reordering events.
 * - A state of a link this project does not have is ignored (the project was left, or it is
 *   another project's).
 * - The drafts a version names are fetched and their pictures and fonts loaded before the project
 *   changes, so no element is blank for a moment; a state that comes while that waits replaces
 *   the one waited on.
 * - Whatever else puts an old version in the project (a layout preset saved earlier, an undo to a
 *   state made before the link) is put right after the change, so a clip never stays behind.
 */

import type { InstalledStylePack, StyleFolderState } from '@ord/core';
import { call, onEvent } from '../ipc.ts';
import {
  addDraftPacks,
  draftIds,
  holdDrafts,
  packSourceOf,
} from '../render/pack/installed-packs.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { preparePacks } from '../render/pack/pack-resources.ts';
import type { StyleVersionSwap } from '@ord/core/edit';
import { staysBehind, swapFamilies } from './style-swap.ts';
import type { StudioState } from './studio-state.ts';

/** What the page asks of the main process; the page's own tests stand in for it. */
export interface StyleLinksPort {
  follow(project: string | null, carry: boolean): Promise<StyleFolderState[]>;
  drafts(except: string[]): Promise<InstalledStylePack[]>;
  show(link: string, number: number): Promise<StyleFolderState>;
  /** `unsaved` when the folder has changes that are in no version and `replace` is false. */
  useVersion(
    link: string,
    number: number,
    replace: boolean,
  ): Promise<{ status: 'done'; state: StyleFolderState } | { status: 'unsaved' }>;
  stop(link: string): Promise<void>;
  /** A state of a link, as the main process sends them. */
  onChanged(listener: (state: StyleFolderState) => void): () => void;
}

/** The port that goes through the bridge to the main process. */
const ipcStyleLinksPort: StyleLinksPort = {
  follow: (project, carry) => call('styleFolders.follow', { project, carry }),
  drafts: (except) => call('styleFolders.drafts', { except }),
  show: (link, number) => call('styleFolders.show', { link, number }),
  useVersion: (link, number, replace) => call('styleFolders.useVersion', { link, number, replace }),
  stop: async (link) => {
    await call('styleFolders.stop', { link });
  },
  onChanged: (listener) =>
    onEvent(
      typeof window === 'undefined' ? undefined : window.ord,
      'styleFolders.changed',
      listener,
    ),
};

/** Fetches the drafts the page does not have and registers them. */
export async function refreshDrafts(port: StyleLinksPort = ipcStyleLinksPort): Promise<void> {
  addDraftPacks(await port.drafts(draftIds()));
}

/** The version of `state` that is shown; undefined for a number the list does not have. */
function shownVersion(state: StyleFolderState): StyleFolderState['versions'][number] | undefined {
  return state.versions.find((version) => version.number === state.shown);
}

/** The swaps that draw each place of `state` in the version it shows; none when it shows none. */
function swapsOf(state: StyleFolderState): StyleVersionSwap[] {
  const shown = shownVersion(state);
  if (shown === undefined) return [];
  return Object.entries(shown.styles).map(([place, to]) => ({
    family: new Set([...(state.families[place] ?? []), to]),
    to,
  }));
}

/** The link that owns the project's styles at the moment; only its page may leave the project. */
let owner: StyleLinks | null = null;

const FOLLOWERS = new WeakMap<StudioState, StyleLinks>();

/** The links of the project `state` holds, when it is followed; null otherwise. */
export function linksOf(state: StudioState): StyleLinks | null {
  return FOLLOWERS.get(state) ?? null;
}

export class StyleLinks {
  private readonly known = new Map<string, StyleFolderState>();
  /** The swaps of each link as they were last applied to the project, and the revision they were made from. */
  private readonly applied = new Map<string, { swaps: StyleVersionSwap[]; revision: number }>();
  private readonly busy = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private state: StudioState | null = null;
  private stopState: (() => void) | null = null;
  private readonly stopEvents: () => void;
  private followed: string | null | undefined;
  /** Counts the project changes of `sync`, so that what an older one asked is dropped. */
  private generation = 0;
  private disposed = false;
  private revision = 0;

  private readonly projectId: () => string | null;
  private readonly port: StyleLinksPort;

  /** `projectId` tells which project the page has open (null for one without a file yet). */
  constructor(projectId: () => string | null, port: StyleLinksPort = ipcStyleLinksPort) {
    this.projectId = projectId;
    this.port = port;
    this.stopEvents = port.onChanged((state) => this.accept(state));
  }

  /** The states of the links of the open project, in the order they were made. */
  states(): StyleFolderState[] {
    return [...this.known.values()];
  }

  /** The link that has `styleId` among the ids of its versions; null when none. */
  linkOf(styleId: string): StyleFolderState | null {
    for (const state of this.known.values()) {
      if (Object.values(state.families).some((ids) => ids.includes(styleId))) return state;
    }
    return null;
  }

  /** Calls `listener` when a state of a link changed or a link was added or ended; returns what stops it. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Whether nothing of the links is being put in the project now (every state that came is applied or given up). */
  get idle(): boolean {
    return this.busy.size === 0;
  }

  /** Changes whenever what the links show or hold changes (what the panels that draw them depend on). */
  get version(): number {
    return this.revision;
  }

  private changed(): void {
    this.revision++;
    for (const listener of [...this.listeners]) listener();
  }

  /** The studio's state exists (the playback loaded): what the links show is put in it. */
  attach(state: StudioState): void {
    if (this.state === state) return;
    this.stopState?.();
    this.state = state;
    FOLLOWERS.set(state, this);
    // Anything that puts an older version in the project is put right after it.
    this.stopState = state.subscribe((change) => {
      if (change === 'project') this.keepUp();
    });
    for (const link of this.known.keys()) void this.apply(link);
  }

  /**
   * The project the page has open may be another one now: tell the main process which project it
   * is. `carry` says the project is the one the page had, with an id of its own now (it was
   * written for the first time, or saved as another): the links go with it. A project that
   * became a draft (its file was deleted) keeps its links.
   */
  sync(carry: boolean): void {
    const id = this.projectId();
    if (this.disposed || id === this.followed) return;
    if (id === null && this.followed !== undefined) return;
    this.followed = id;
    owner = this;
    const mine = ++this.generation;
    if (!carry) this.forget();
    this.port.follow(id, carry).then(
      (states) => {
        if (mine !== this.generation || this.disposed) return;
        const links = new Set(states.map((state) => state.link));
        for (const link of [...this.known.keys()]) {
          if (!links.has(link)) this.drop(link);
        }
        for (const state of states) this.accept(state, true);
        this.changed();
      },
      () => {},
    );
  }

  /** The page is left: the links pause (unless another page has taken over), and nothing more is applied. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopEvents();
    this.stopState?.();
    this.stopState = null;
    this.listeners.clear();
    if (this.state !== null && FOLLOWERS.get(this.state) === this) FOLLOWERS.delete(this.state);
    if (owner === this) {
      owner = null;
      void this.port.follow(null, false).catch(() => {});
    }
  }

  /** A link the person just made or opened: it is followed from now on. */
  adopt(state: StyleFolderState): void {
    this.accept(state, true);
    this.changed();
  }

  /** Shows version `number` of `link` (a click on `‹` or `›`). */
  async show(link: string, number: number): Promise<void> {
    this.accept(await this.port.show(link, number));
  }

  /** Writes version `number` of `link` back into the folder; `unsaved` when it asks first. */
  async useVersion(link: string, number: number, replace: boolean): Promise<'done' | 'unsaved'> {
    const answer = await this.port.useVersion(link, number, replace);
    if (answer.status === 'done') this.accept(answer.state);
    return answer.status;
  }

  /** Stops watching `link`; what was drawn stays in the project. */
  async stop(link: string): Promise<void> {
    await this.port.stop(link);
    this.drop(link);
    this.changed();
  }

  /** Forgets `link` without telling the main process (it ended there, or was installed). */
  end(link: string): void {
    this.drop(link);
    this.changed();
  }

  private forget(): void {
    this.known.clear();
    this.applied.clear();
    this.holdShown();
    this.changed();
  }

  private drop(link: string): void {
    this.known.delete(link);
    this.applied.delete(link);
    this.holdShown();
  }

  /** Takes `state` when it is of a link of this project and newer than what the page has. */
  private accept(state: StyleFolderState, added = false): void {
    if (this.disposed) return;
    const had = this.known.get(state.link);
    if (had === undefined && !added) return;
    if (had !== undefined && state.revision < had.revision) return;
    if (had !== undefined && state.revision === had.revision) {
      // Sent again: nothing is new, but a change that could not be made (a draft the page could
      // not get) is tried again.
      if ((this.applied.get(state.link)?.revision ?? -1) < state.revision)
        void this.apply(state.link);
      return;
    }
    this.known.set(state.link, state);
    this.holdShown();
    this.changed();
    void this.apply(state.link);
  }

  /** Keeps the pictures and fonts of the versions the links show. */
  private holdShown(): void {
    const ids = new Set<string>();
    for (const state of this.known.values()) {
      for (const id of Object.values(shownVersion(state)?.styles ?? {})) ids.add(id);
    }
    holdDrafts(ids);
  }

  /**
   * Puts the version `link` shows in the project: the drafts are fetched and their pictures and
   * fonts loaded first, and a newer state that comes meanwhile takes the place of the one waited
   * for. One run at a time for a link.
   */
  private async apply(link: string): Promise<void> {
    if (this.busy.has(link)) return;
    this.busy.add(link);
    try {
      for (;;) {
        const state = this.known.get(link);
        const target = this.state;
        if (state === undefined || target === null || this.disposed) return;
        const swaps = swapsOf(state);
        if (swaps.length === 0) return;
        if (!(await this.prepare(swaps.map((swap) => swap.to)))) return;
        // A newer state came, or the link or the project went, while the drafts loaded.
        if (this.known.get(link) !== state || this.state !== target || this.disposed) {
          if (this.known.has(link) && !this.disposed) continue;
          return;
        }
        this.applied.set(link, { swaps, revision: state.revision });
        target.rewrite(swapFamilies(this.allSwaps()));
        return;
      }
    } finally {
      this.busy.delete(link);
    }
  }

  /**
   * Gets the drafts `ids` into the page and loads their pictures and fonts, so that a clip given
   * one of them is drawn at once; false when one cannot be had.
   */
  async prepare(ids: readonly string[]): Promise<boolean> {
    if (ids.some((id) => currentStyles().get(id) === undefined)) {
      try {
        await refreshDrafts(this.port);
      } catch {
        return false;
      }
    }
    const sources = ids.map((id) => packSourceOf(id));
    if (sources.some((source) => source === undefined)) return false;
    await preparePacks(sources.filter((source) => source !== undefined));
    return true;
  }

  private allSwaps(): StyleVersionSwap[] {
    return [...this.applied.values()].flatMap((entry) => entry.swaps);
  }

  /** A project change that put an earlier version of a link's style in the project is undone at once. */
  private keepUp(): void {
    const state = this.state;
    if (state === null || this.applied.size === 0) return;
    const swaps = this.allSwaps();
    if (staysBehind(state.project, swaps)) state.rewrite(swapFamilies(swaps));
  }
}
