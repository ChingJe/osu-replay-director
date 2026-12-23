/**
 * The page's side of the style folders the person watches (`StyleLinks`): it holds the latest
 * state the main process sends of each link of the open project (`LinkStates`), keeps the project
 * drawn in the version each link shows (`LinkApplier`), and tells the main process which version
 * was applied (`markApplied`). A folder is edited by someone else (an editor, a program); the
 * main process reads it and keeps every usable version as a draft, an ordinary style pack.
 */

import type { InstalledStylePack, StyleFolderState, StyleFolderUseAnswer } from '@ord/core';
import { IpcCallError, call, onEvent } from '../ipc.ts';
import { holdDrafts } from '../render/pack/installed-packs.ts';
import { LaterEdit } from './later-edit.ts';
import type { LookFit } from './look-fit.ts';
import { appliedVersion, isReshaped, versionIdOf } from './look-plan.ts';
import type { LookPlan, ToldVersion, VersionId } from './look-plan.ts';
import { LookModified } from './look-modified.ts';
import type { LookDifferences } from './look-modified.ts';
import { LinkApplier } from './style-link-apply.ts';
import { prepareDrafts } from './style-link-pictures.ts';
import { LinkStates } from './style-link-states.ts';
import type { StudioState } from './studio-state.ts';

/** What the page asks of the main process; the page's own tests stand in for it. */
export interface StyleLinksPort {
  follow(project: string | null, carry: boolean): Promise<StyleFolderState[]>;
  drafts(except: string[], want?: string[]): Promise<InstalledStylePack[]>;
  show(link: string, number: number): Promise<StyleFolderState>;
  /**
   * Says that version `number` of the look `link` is in the project, and which places a track was
   * given for; the state with it kept. `sha256` (of its `layout.json`) names one that is no
   * longer listed.
   */
  applied?(
    link: string,
    number: number,
    given: string[],
    sha256?: string,
  ): Promise<StyleFolderState>;
  /** `unsaved` when the folder has changes that are in no version and `replace` is false. */
  useVersion(link: string, number: number, replace: boolean): Promise<StyleFolderUseAnswer>;
  stop(link: string): Promise<void>;
  /** A state of a link, as the main process sends them. */
  onChanged(listener: (state: StyleFolderState) => void): () => void;
}

/** The port that goes through the bridge to the main process. */
const ipcStyleLinksPort: StyleLinksPort = {
  follow: (project, carry) => call('styleFolders.follow', { project, carry }),
  drafts: (except, want) =>
    call('styleFolders.drafts', want === undefined ? { except } : { except, want }),
  show: (link, number) => call('styleFolders.show', { link, number }),
  applied: (link, number, given, sha256) =>
    call('styleFolders.applied', {
      link,
      number,
      given,
      ...(sha256 === undefined ? {} : { sha256 }),
    }),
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

/** Runs `run` after `ms` milliseconds of real time; returns what cancels it. */
function afterMs(ms: number, run: () => void): () => void {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
}

/** A step of the history that put a look in another shape than the one the project had. */
interface ShapeStep {
  readonly step: object;
  /** Whether the project is at the step or after it. */
  done: boolean;
  /** The version the project has on the other side of the step. */
  other: ToldVersion;
}

/** Which project the page had open at a moment (see `StyleLinks.here`). */
export interface ProjectMark {
  readonly away: number;
  readonly whose: object | null;
}

const NO_DIFFERENCES: LookDifferences = { items: [], lines: [], reshaped: false };

/** The link that owns the project's styles at the moment; only its page may leave the project. */
let owner: StyleLinks | null = null;

const FOLLOWERS = new WeakMap<StudioState, StyleLinks>();

/** The links of the project `state` holds, when it is followed; null otherwise. */
export function linksOf(state: StudioState): StyleLinks | null {
  return FOLLOWERS.get(state) ?? null;
}

export class StyleLinks {
  private readonly known = new LinkStates();
  private readonly applier: LinkApplier;
  private fitter: LookFit | null = null;
  private readonly differences = new LookModified(
    () => this.fitter,
    () => this.changed(),
  );
  private readonly listeners = new Set<() => void>();
  private state: StudioState | null = null;
  private stopState: (() => void) | null = null;
  private readonly stopEvents: () => void;
  private followed: string | null | undefined;
  /** Counts the project changes of `sync`, so that what an older one asked is dropped. */
  private generation = 0;
  /** Counts the times the page went to another project (what a link made meanwhile is not of). */
  private away = 0;
  private disposed = false;
  private revision = 0;
  /** The project the links held were told for (by the main process, for the project the page had then). */
  private bound: object | null = null;
  /** How many times in a row the main process did not answer which links the project has. */
  private failures = 0;
  /** The version the project has of each link, as it was told last, until the project is left. */
  private readonly last = new Map<string, ToldVersion>();
  /** The steps that put each link in another shape, in the order they were made. */
  private readonly shapes = new Map<string, ShapeStep[]>();
  /** The number of the latest `markApplied` call of each link. */
  private readonly calls = new Map<string, number>();
  /** What the main process could not be told of what was applied, by link: told again when a state of the link comes. */
  private readonly owed = new Map<
    string,
    { version: VersionId; given: readonly string[]; mark: ProjectMark }
  >();

  private readonly projectId: () => string | null;
  private readonly port: StyleLinksPort;
  private readonly tell: (message: string) => void;

  /**
   * `projectId` tells which project the page has open (null for one without a file yet); `tell`
   * is given what the person is to be told (a message in English); `after` runs a call later
   * (the tries to get a version's drafts).
   */
  constructor(
    projectId: () => string | null,
    port: StyleLinksPort = ipcStyleLinksPort,
    tell: (message: string) => void = () => {},
    after: (ms: number, run: () => void) => () => void = afterMs,
  ) {
    this.projectId = projectId;
    this.port = port;
    this.tell = tell;
    this.applier = new LinkApplier(this.known, {
      state: () => this.state,
      bound: () => this.bound,
      disposed: () => this.disposed,
      fetch: (except, want) => this.port.drafts(except, want),
      fit: () => this.fitter,
      applied: (link, number, given, look) => this.markApplied(link, number, given, look),
      told: (link) => this.last.get(link) ?? null,
      isIn: (link, step) => this.isIn(link, step),
      tell: (message) => this.tell(message),
      after,
    });
    this.stopEvents = port.onChanged((state) => this.accept(state, false));
  }

  get fit(): LookFit | null {
    return this.fitter;
  }

  /** The studio can make horizontal looks smaller from now on: those that waited for it are put in. */
  fitWith(fit: LookFit): void {
    this.fitter = fit;
    for (const { link } of this.known.all()) {
      if (!this.applier.isCurrent(link)) void this.applier.apply(link);
    }
  }

  /** The states of the links of the open project, in the order they were made. */
  states(): StyleFolderState[] {
    return this.known.all();
  }

  /** The link that has `styleId` among the ids of its versions; null when none. */
  linkOf(styleId: string): StyleFolderState | null {
    return this.known.linkOf(styleId);
  }

  /**
   * What the person changed in the project that the version the look `link` shows gives otherwise
   * (the values of its clips, cards and thumbnail); none for a link that is no look.
   */
  modified(link: string): LookDifferences {
    const held = this.known.get(link);
    return held === undefined
      ? NO_DIFFERENCES
      : this.differences.of(this.state, held, this.last.get(link) ?? null);
  }

  private isIn(link: string, at: object): boolean {
    return (this.shapes.get(link) ?? []).every(
      ({ step, done }) => this.state?.isSince(step, at) === done,
    );
  }

  /** An undo or a redo went over a step that put a look in another shape: the project has the version of that side. */
  private followSteps(state: StudioState): void {
    for (const [link, all] of this.shapes) {
      const kept = all.filter(({ step }) => state.isSince(step) !== null);
      this.shapes.set(link, kept);
      const crossed = kept.find(({ step, done }) => state.isSince(step) !== done);
      if (crossed === undefined) continue;
      const has = crossed.other;
      crossed.other = this.last.get(link)!;
      crossed.done = !crossed.done;
      this.last.set(link, has);
      this.applier.switched(link);
      void this.tellApplied(link, has, this.known.get(link)?.applied?.given ?? []);
    }
  }

  /** Whether the project takes the version `folder` shows by itself: not one in another shape than it has. */
  follows(folder: StyleFolderState): boolean {
    return !isReshaped(folder, this.last.get(folder.link) ?? null);
  }

  /** The last step put the whole look `folder` in, in another shape than the version the project had (which gave `base`). */
  startedNow(folder: StyleFolderState, base: LookPlan['base']): void {
    const other = this.last.get(folder.link) ?? appliedVersion(folder, base);
    if (this.state === null || other === null) return;
    const before = this.shapes.get(folder.link) ?? [];
    this.shapes.set(folder.link, [...before, { step: this.state.step, done: true, other }]);
  }

  /** Calls `listener` when a state of a link changed or a link was added or ended; returns what stops it. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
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
    // Links of another state's project are not this one's.
    if (this.state !== null) this.forget();
    this.state = state;
    this.bound = state.lineage;
    FOLLOWERS.set(state, this);
    // Anything that puts an older version in the project is put right after it.
    this.stopState = state.subscribe((change) => {
      if (change !== 'project') return;
      this.followSteps(state);
      this.applier.keepUp();
    });
    for (const held of this.known.all()) void this.applier.apply(held.link);
  }

  /** A new project with no file takes the place of the one the page had, in a state that is still to come. */
  startOver(): void {
    this.stopState?.();
    this.stopState = null;
    if (this.state !== null) FOLLOWERS.delete(this.state);
    this.state = null;
    this.followed = undefined;
    this.sync(false);
  }

  /**
   * The project the page has open may be another one now: tell the main process which project it
   * is. `carry` says the project is the one the page had, with an id of its own now (it was
   * written for the first time, or saved as another): the links go with it. A project that
   * became a draft (its file was deleted) keeps its links.
   */
  sync(carry: boolean): void {
    const id = this.projectId();
    this.bound = this.state?.lineage ?? null;
    if (this.disposed || id === this.followed) return;
    if (id === null && this.followed !== undefined) return;
    this.followed = id;
    owner = this;
    const mine = ++this.generation;
    if (!carry) this.forget();
    this.port.follow(id, carry).then(
      (answered) => {
        if (mine !== this.generation || this.disposed) return;
        this.failures = 0;
        const links = new Set(answered.map((state) => state.link));
        for (const link of this.known.missingFrom(links)) this.drop(link);
        for (const state of answered) this.accept(state, true);
        this.changed();
      },
      () => {
        if (mine !== this.generation || this.disposed) return;
        // Not told which links the project has: asked again at the next chance (the next change
        // of the project), and the person is told when it fails twice in a row.
        this.followed = undefined;
        this.failures++;
        if (this.failures === 2) {
          this.tell(
            'The style folders of this project could not be read. Its styles are shown as they were saved.',
          );
        }
      },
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
    this.applier.forget();
    if (this.state !== null && FOLLOWERS.get(this.state) === this) FOLLOWERS.delete(this.state);
    if (owner === this) {
      owner = null;
      void this.port.follow(null, false).catch(() => {});
    }
  }

  /** Which project the page has open now, for {@link isHere}: what a dialog that waits asks first. */
  here(): ProjectMark {
    return { away: this.away, whose: this.state?.lineage ?? null };
  }

  /** Whether the page has the project `mark` was made in still open (and the page was not left). */
  isHere(mark: ProjectMark): boolean {
    return (
      !this.disposed && mark.away === this.away && mark.whose === (this.state?.lineage ?? null)
    );
  }

  async readyFor(mark: ProjectMark): Promise<boolean> {
    if (this.state !== null && this.isHere(mark)) await new LaterEdit(this.state).ready();
    return this.isHere(mark);
  }

  /**
   * Stops a link the page does not follow (an answer that came after the project was left, or
   * after the dialog was closed, or a folder that could not be used): nothing of the project
   * changes.
   */
  async discard(link: string): Promise<void> {
    this.drop(link);
    this.changed();
    await this.port.stop(link).catch(() => {});
  }

  /** A link the person just made or opened: it is followed from now on. */
  adopt(state: StyleFolderState): void {
    this.accept(state, true);
    this.changed();
  }

  /**
   * Tells the main process that version `number` of the look `link` is in the project (the person's
   * step that put the whole look in, or a new version merged), with the places a track was given
   * for; the state that comes back is taken. It does not fail: what could not be told is told
   * again when the next state of the link comes (the main process sends it every few seconds),
   * for as long as the page has the project open. Calls of a link are numbered: a call that fails
   * after a newer one began leaves nothing owed, so an older version is never told after a newer
   * one; a version the main process does not know is not told again.
   */
  async markApplied(
    link: string,
    number: number,
    given: readonly string[],
    look?: Pick<LookPlan, 'next' | 'frame'>,
  ): Promise<void> {
    const state = this.known.get(link);
    const version =
      state === undefined ? { number, sha256: undefined, styles: {} } : versionIdOf(state, number);
    if (look !== undefined) {
      this.last.set(link, { ...version, parts: look.next, frame: look.frame });
    }
    await this.tellApplied(link, version, given);
  }

  private async tellApplied(link: string, version: VersionId, given: readonly string[]) {
    if (this.port.applied === undefined) return;
    const mark = this.here();
    const call = (this.calls.get(link) ?? 0) + 1;
    this.calls.set(link, call);
    this.owed.delete(link);
    try {
      this.accept(await this.port.applied(link, version.number, [...given], version.sha256), false);
    } catch (error) {
      const gone = error instanceof IpcCallError && error.code === 'BAD_REQUEST';
      if (
        call === this.calls.get(link) &&
        !gone &&
        this.isHere(mark) &&
        this.known.get(link) !== undefined
      ) {
        this.owed.set(link, { version, given, mark });
        this.changed();
      }
    }
  }

  /** Tells again what could not be told of `link`, when the project it was applied to is still open. */
  private payOwed(link: string): void {
    const debt = this.owed.get(link);
    if (debt === undefined) return;
    if (!this.isHere(debt.mark)) {
      this.owed.delete(link);
      return;
    }
    void this.tellApplied(link, debt.version, debt.given);
  }

  /** Shows version `number` of `link` (a click on `‹` or `›`). */
  async show(link: string, number: number): Promise<void> {
    this.accept(await this.port.show(link, number), false);
  }

  /**
   * Writes version `number` of `link` back into the folder; `unsaved` when it asks first,
   * `notWritten` when the link was paused or stopped before anything was written.
   */
  async useVersion(
    link: string,
    number: number,
    replace: boolean,
  ): Promise<'done' | 'unsaved' | 'notWritten'> {
    const answer = await this.port.useVersion(link, number, replace);
    if (answer.status === 'done') this.accept(answer.state, false);
    return answer.status;
  }

  /** Stops watching `link`; what was drawn stays in the project. */
  async stop(link: string): Promise<void> {
    await this.port.stop(link);
    this.drop(link);
    this.changed();
  }

  /**
   * Gets the drafts `ids` into the page and loads their pictures and fonts, so that a clip given
   * one of them is drawn at once; false when one cannot be had.
   */
  prepare(ids: readonly string[]): Promise<boolean> {
    return prepareDrafts(ids, (except, want) => this.port.drafts(except, want));
  }

  private forget(): void {
    this.away++;
    this.owed.clear();
    this.calls.clear();
    this.last.clear();
    this.shapes.clear();
    this.known.clear();
    this.differences.forget();
    this.applier.forget();
    this.holdShown();
    this.changed();
  }

  private drop(link: string): void {
    this.owed.delete(link);
    this.calls.delete(link);
    this.last.delete(link);
    this.shapes.delete(link);
    this.known.drop(link);
    this.differences.forget(link);
    this.applier.forget(link);
    this.holdShown();
  }

  /** Takes `state` when it is of a link of this project and newer than what the page has. */
  private accept(state: StyleFolderState, adding: boolean): void {
    if (this.disposed) return;
    switch (this.known.take(state, adding)) {
      case 'ignored':
        return;
      case 'again':
        // Sent again: nothing is new, but a change that could not be made (a draft the page
        // could not get) is tried again, and so is what could not be told.
        if (!this.applier.isCurrent(state.link)) void this.applier.apply(state.link);
        this.payOwed(state.link);
        return;
      case 'new':
        this.holdShown();
        this.changed();
        void this.applier.apply(state.link);
        this.payOwed(state.link);
    }
  }

  /** Keeps the pictures and fonts of the versions the links show and of those in the project. */
  private holdShown(): void {
    holdDrafts(this.known.drawnIds());
  }
}
