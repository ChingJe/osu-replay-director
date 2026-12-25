/**
 * The folders of styles the person is editing (`styleFolders.*`): one link for each folder, kept
 * by the main process. A link watches its folder (see `link-watch.ts`), keeps every usable
 * version of it as a draft (`style-packs/drafts.ts`) and says what the page needs to show it
 * (`StyleFolderState`); the page only replaces, in the project it has open, the styles that are
 * the link's with the version the link shows.
 *
 * Links belong to projects. Only the links of the project the page has open are watched; the
 * others wait, with their versions, for the project to be open again. A project that has no file
 * yet (a draft) has links too, until the page leaves it.
 *
 * Nothing outside the folder the person chose is read or written, and the folder is known by its
 * real path, taken once, when it is linked.
 */

import { randomBytes } from 'node:crypto';
import { mkdtemp, rename, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { BUILTIN_STYLES, draftHashOf } from '@ord/core';
import type {
  InstalledStylePack,
  LayoutPreset,
  SceneKind,
  StyleFolderSaveAnswer,
  StyleFolderState,
  StyleFolderUseAnswer,
  StyledType,
} from '@ord/core';
import {
  checkFolderLayout,
  elementName,
  lookFolderToPreset,
  presetToLookFolder,
  readLayoutFile,
  sceneName,
  styleIdsByRole,
} from '@ord/core/style-folders';
import type { FolderStyle, LayoutFile } from '@ord/core/style-folders';
import { OrdError } from '../errors.ts';
import { temporaryBeside } from '../fs/fitting-name.ts';
import { removeFailedWrite } from '../fs/zip.ts';
import { writeLayoutPresetArchive } from '../layout-presets/archive.ts';
import type { DraftStore } from '../style-packs/drafts.ts';
import { writeArchiveOf } from '../style-packs/write-archive.ts';
import type { AppliedRecord, AppliedStore } from './applied-store.ts';
import { FolderLink } from './folder-link.ts';
import {
  ONE_STYLE_PROBLEM,
  WHOLE_LOOK_PROBLEM,
  readFolder,
  readLook,
  realFolder,
} from './link-folder.ts';
import type { FolderPayload } from './link-folder.ts';
import { LinkModel } from './link-state.ts';
import { LinkRunner } from './link-watch.ts';
import type { Seen } from './write-version.ts';

/** What a clock gives the links: the time, and a wait that can be cut short. */
export interface LinkClock {
  now(): number;
  /** Resolves after `ms`; `cancel` resolves it at once. */
  delay(ms: number): { done: Promise<void>; cancel(): void };
}

/** The system's clock. */
const systemClock: LinkClock = {
  now: () => Date.now(),
  delay(ms) {
    let timer: NodeJS.Timeout | undefined;
    let resolve!: () => void;
    const done = new Promise<void>((resolveDone) => {
      resolve = resolveDone;
      timer = setTimeout(resolveDone, ms);
    });
    return {
      done,
      cancel: () => {
        clearTimeout(timer);
        resolve();
      },
    };
  },
};

/** How often the state of a watched link is sent again, ms: a lost event is late by that much at most. */
export const RESEND_MS = 5000;

export interface StyleLinkServiceOptions {
  drafts: DraftStore;
  /** Sends the state of a link to the page (`styleFolders.changed`). */
  emit(state: StyleFolderState): void;
  clock?: LinkClock;
  refuseWrite?: (folder: string) => Promise<void>;
  suspended?: () => boolean | Promise<boolean>;
  /** Where what the page applied last of a look is kept; without it that is only remembered while the program runs. */
  applied?: AppliedStore;
  /** The application's version: what a layout preset made of a look says it was made by. */
  appVersion?: string;
  warn(message: string, error?: unknown): void;
}

/** What linking a folder came to. */
export type LinkOutcome =
  | { status: 'linked'; state: StyleFolderState }
  | { status: 'refused'; name: string; problems: string[]; omitted: number }
  | { status: 'wrongType'; name: string; type: StyledType };

/** How long a link that has nothing to do (its project is not open) waits before it looks again, ms. */
const IDLE_MS = 60_000;

/** One watched folder. */
class Link {
  readonly id = randomBytes(16).toString('hex');
  readonly root: string;
  readonly name: string;
  /** The project it belongs to; null while that project has no file. */
  project: string | null;
  readonly folder: FolderLink;
  readonly runner: LinkRunner<FolderPayload, Seen>;
  /** What the page said it applied last (a look), with what a record of it needs. */
  applied: AppliedRecord | null = null;
  /** The record of `applied` is not in its file yet (the file is written when the library is not moving). */
  unkept = false;
  /** The writes of records of this link, one after the other: the last one asked for is the last on disk. */
  writing: Promise<unknown> = Promise.resolve();
  /** The scratch folder of the file made for the install dialog, once there is one. */
  offers: string | null = null;
  #running = false;
  #wake: (() => void) | null = null;

  constructor(
    root: string,
    project: string | null,
    folder: FolderLink,
    model: LinkModel,
    now: () => number,
    changed: () => void,
  ) {
    this.root = root;
    this.name = path.basename(root);
    this.project = project;
    this.folder = folder;
    this.runner = new LinkRunner(model, folder, now, changed);
  }

  get running(): boolean {
    return this.#running;
  }

  /** Runs `loop` for as long as the link lives; there is one at a time. */
  start(loop: (link: Link) => Promise<void>): void {
    if (this.#running) return;
    this.#running = true;
    void loop(this).finally(() => {
      this.#running = false;
    });
  }

  /** Lets the loop's wait end now. */
  wake(): void {
    this.#wake?.();
  }

  /** Waits for `done` (a clock's wait), ended early by {@link wake}. */
  async waitFor(wait: { done: Promise<void>; cancel(): void }): Promise<void> {
    this.#wake = wait.cancel;
    await wait.done;
    this.#wake = null;
  }
}

export class StyleLinkService {
  readonly #options: StyleLinkServiceOptions;
  readonly #clock: LinkClock;
  readonly #links = new Map<string, Link>();
  /** The project the page has open (null for none, or one with no file). */
  #current: string | null = null;
  /** The links that are watched now. */
  #active = new Set<string>();
  #resending: { cancel(): void } | null = null;
  /** The folders being linked now, by project and real path: a folder is linked once however often it is asked for. */
  readonly #opening = new Map<string, Promise<LinkOutcome>>();
  /** The project each linking under way is for; a project that goes on as another carries them. */
  readonly #openingFor = new Set<{ project: string | null }>();
  #closed = false;

  constructor(options: StyleLinkServiceOptions) {
    this.#options = options;
    this.#clock = options.clock ?? systemClock;
  }

  // -- states ----------------------------------------------------------------------------------

  #stateOf(link: Link): StyleFolderState {
    return { link: link.id, name: link.name, ...link.runner.model.snapshot() };
  }

  #link(id: string): Link {
    const link = this.#links.get(id);
    if (link === undefined) throw new OrdError('NOT_FOUND', 'That folder is not being watched.');
    return link;
  }

  /** The state of the link `id`; NOT_FOUND when it is not watched. */
  stateOf(id: string): StyleFolderState {
    return this.#stateOf(this.#link(id));
  }

  /** The state of every link that is watched now, in the order they were made. */
  states(): StyleFolderState[] {
    return [...this.#active].map((id) => this.#stateOf(this.#links.get(id)!));
  }

  // -- linking ---------------------------------------------------------------------------------

  /**
   * Links the folder `chosen`, which the person chose: it must hold one usable style (of `type`
   * when that is given), or when `type` is `'look'` a whole look. The folder is known by its real
   * path from here on. A folder that is linked to this project already is not linked twice.
   */
  async open(chosen: string, type: StyledType | 'look' | null): Promise<LinkOutcome> {
    // The project the page has open when it asks: not the one it may go to while this is done,
    // unless that project goes on as another (see `follow`).
    const opening = { project: this.#current };
    this.#openingFor.add(opening);
    try {
      return await this.#open(chosen, type, opening);
    } finally {
      this.#openingFor.delete(opening);
    }
  }

  async #open(
    chosen: string,
    type: StyledType | 'look' | null,
    opening: { readonly project: string | null },
  ): Promise<LinkOutcome> {
    let root: string;
    try {
      root = await realFolder(chosen);
    } catch (error) {
      throw new OrdError('NOT_FOUND', 'That folder is not there.', error);
    }
    const key = `${opening.project ?? ''}\0${root}`;
    let linking = this.#opening.get(key);
    if (linking === undefined) {
      linking = this.#linkRoot(root, opening, type).finally(() => this.#opening.delete(key));
      this.#opening.set(key, linking);
    }
    const outcome = await linking;
    // Asked at the same time for the other kind of folder than the first asker wanted.
    if (outcome.status === 'linked' && (outcome.state.kind === 'look') !== (type === 'look')) {
      return {
        status: 'refused',
        name: outcome.state.name,
        problems: [type === 'look' ? ONE_STYLE_PROBLEM : WHOLE_LOOK_PROBLEM],
        omitted: 0,
      };
    }
    // Asked at the same time for another type than the first asker wanted.
    if (
      outcome.status === 'linked' &&
      type !== null &&
      type !== 'look' &&
      outcome.state.type !== type
    ) {
      return {
        status: 'wrongType',
        name: outcome.state.name,
        type: outcome.state.type as StyledType,
      };
    }
    return outcome;
  }

  async #linkRoot(
    root: string,
    opening: { readonly project: string | null },
    type: StyledType | 'look' | null,
  ): Promise<LinkOutcome> {
    const { project } = opening;
    const name = path.basename(root);
    const look = type === 'look';
    const same = [...this.#links.values()].find(
      (link) => link.root === root && link.project === project,
    );
    if (same !== undefined) {
      if (same.runner.model.kind !== (look ? 'look' : 'style')) {
        return {
          status: 'refused',
          name,
          problems: [look ? ONE_STYLE_PROBLEM : WHOLE_LOOK_PROBLEM],
          omitted: 0,
        };
      }
      if (type !== null && !look && same.runner.model.type !== type) {
        return { status: 'wrongType', name, type: same.runner.model.type as StyledType };
      }
      return { status: 'linked', state: this.#stateOf(same) };
    }
    const read = look ? await readLook(root) : await readFolder(root);
    const { outcome } = read;
    if (outcome.kind === 'problems') {
      return { status: 'refused', name, problems: outcome.lines, omitted: outcome.omitted };
    }
    if (outcome.kind === 'unreadable') {
      return { status: 'refused', name, problems: [outcome.message], omitted: 0 };
    }
    if (type !== null && !look && outcome.type !== type) {
      return { status: 'wrongType', name, type: outcome.type as StyledType };
    }
    const payload = read.payload!;
    const folder = new FolderLink(
      root,
      this.#options.drafts,
      look ? 'look' : 'style',
      this.#options.refuseWrite,
    );
    const first = await folder.keepNow(payload);
    const model = new LinkModel(outcome.type, first.id, look ? first.content : undefined);
    const link: Link = new Link(
      root,
      opening.project,
      folder,
      model,
      () => this.#clock.now(),
      () => this.#changed(link),
    );
    if (look && link.project !== null) await this.#restoreApplied(link);
    link.project = opening.project;
    this.#links.set(link.id, link);
    // The project may have been left while the folder was read: the link waits for its project.
    if (link.project === this.#current) this.#active.add(link.id);
    else link.runner.pause();
    this.#begin(link);
    return { status: 'linked', state: this.#stateOf(link) };
  }

  /** Writes the record of what `link` applied last when it is not in its file yet and the library is not moving. */
  async #keepRecord(link: Link): Promise<void> {
    if (!link.unkept || link.applied === null || link.project === null) return;
    if ((await this.#options.suspended?.()) === true) return;
    // Another call may have written it meanwhile.
    if (!link.unkept) return;
    const record = link.applied;
    // Cleared while the write runs, so that a second call does not write the same record too.
    link.unkept = false;
    const { applied: store } = this.#options;
    const root = link.root;
    const project = link.project;
    // Each write runs after the one before whether that one resolved or rejected.
    const run = (): Promise<boolean | undefined> | undefined => store?.write(root, project, record);
    const write = link.writing.then(run, run);
    link.writing = write;
    const kept = await write;
    // A record that could not be written is written again by the next call of `#drive`; a newer
    // record (`unkept` is set again for it) is not this one's to put back.
    if (kept === false && link.applied === record) link.unkept = true;
  }

  /** Takes up what a record says was applied last in this project of this folder. */
  async #restoreApplied(link: Link): Promise<void> {
    const store = this.#options.applied;
    if (store === undefined || link.project === null) return;
    const record = await store.read(link.root, link.project);
    if (record === null) return;
    link.applied = record;
    link.runner.model.restoreApplied(record);
  }

  /** The page was told what `link` is now. */
  #changed(link: Link): void {
    if (this.#closed || !this.#links.has(link.id)) return;
    this.#options.emit(this.#stateOf(link));
  }

  // -- following the project ---------------------------------------------------------------------

  /**
   * Which project the page has open. The links of the other projects wait; those of a project
   * that had no file end when the page leaves it. With `carry` the links watched now go with the
   * page to the project `project` (its file got an id, or it was saved as another project).
   * Answers the states of the links of the project.
   */
  follow(project: string | null, carry: boolean): StyleFolderState[] {
    if (carry) {
      for (const opening of this.#openingFor) {
        if (opening.project === this.#current) opening.project = project;
      }
      for (const id of this.#active) {
        const link = this.#links.get(id)!;
        link.project = project;
        // What was applied in the project that went on in another is kept for the new one too,
        // as soon as the library is not moving (a move would take the file with it or miss it).
        if (link.applied !== null && project !== null) {
          link.unkept = true;
          void this.#keepRecord(link);
        }
      }
      this.#current = project;
      return this.states();
    }
    for (const id of [...this.#active]) {
      const link = this.#links.get(id)!;
      if (link.project === null) void this.#end(link);
      else link.runner.pause();
    }
    this.#active.clear();
    this.#current = project;
    if (project !== null) {
      for (const link of this.#links.values()) {
        if (link.project !== project) continue;
        this.#active.add(link.id);
        link.runner.resume();
        this.#begin(link);
        link.wake();
      }
    }
    return this.states();
  }

  // -- what a person asks ----------------------------------------------------------------------

  show(id: string, number: number): StyleFolderState {
    const link = this.#link(id);
    if (!link.runner.show(number)) throw new OrdError('BAD_REQUEST', 'That version is not listed.');
    return this.#stateOf(link);
  }

  /**
   * The page applied the version `number` of a look to its project: what later versions are
   * merged against, with the places the link has given a track for (`given`). It is kept beside
   * the drafts for the project the link belongs to.
   */
  async applied(
    id: string,
    number: number,
    given: readonly string[],
    sha256?: string,
  ): Promise<StyleFolderState> {
    const link = this.#link(id);
    if (link.runner.model.kind !== 'look') {
      throw new OrdError('BAD_REQUEST', 'This folder holds one style, not a look.');
    }
    const applied = link.runner.markApplied(number, given, sha256);
    if (applied === null) {
      throw new OrdError('BAD_REQUEST', 'That version is not listed.');
    }
    const drafts = Object.values(applied.styles).flatMap((draft) => draftHashOf(draft) ?? []);
    link.applied = { ...applied, drafts };
    link.unkept = true;
    await this.#keepRecord(link);
    return this.#stateOf(link);
  }

  async useVersion(id: string, number: number, replace: boolean): Promise<StyleFolderUseAnswer> {
    const link = this.#link(id);
    const wait = link.runner.useVersion(number, replace);
    link.wake();
    const result = await wait;
    switch (result.status) {
      case 'done':
        return { status: 'done', state: this.#stateOf(link) };
      case 'gone':
        return { status: 'notWritten' };
      case 'unsaved':
        return { status: 'unsaved' };
      case 'failed':
        throw new OrdError('WRITE_FAILED', result.message);
      case 'refused':
        throw new OrdError(
          'BAD_REQUEST',
          result.reason === 'busy'
            ? 'The folder is busy; try again.'
            : 'That version is not listed.',
        );
    }
  }

  /** Ends the link: nothing more is watched, and the file made for the install dialog is removed. */
  async stop(id: string): Promise<void> {
    const link = this.#links.get(id);
    if (link === undefined) return;
    await this.#end(link);
  }

  /** Forgets the link at once. */
  #detach(link: Link): void {
    link.runner.stop();
    link.wake();
    this.#links.delete(link.id);
    this.#active.delete(link.id);
  }

  /** Removes what the link made for the install dialog. */
  async #clean(link: Link): Promise<void> {
    if (link.offers === null) return;
    await rm(link.offers, { recursive: true, force: true }).catch((error: unknown) =>
      this.#options.warn('The file made for an install could not be removed.', error),
    );
  }

  async #end(link: Link): Promise<void> {
    this.#detach(link);
    await this.#clean(link);
  }

  /**
   * Writes the version shown as the file `file`: for one style as it was written (its own id) a
   * `.ordstyle`; for a look a `.ordlayout` whose styles are the drafts.
   */
  async saveVersion(id: string, file: string): Promise<void> {
    const link = this.#link(id);
    const temporary = temporaryBeside(file);
    try {
      if (link.runner.model.kind === 'look') {
        const preset = await this.lookPreset(id, 'drafts');
        await writeLayoutPresetArchive(
          temporary,
          preset,
          () => {
            throw new OrdError('NOT_FOUND', 'A look folder packs no media files.');
          },
          (pack) => this.#options.drafts.archiveFile(pack.sha256),
          (message, cause) => this.#options.warn(message, cause),
        );
      } else {
        await writeArchiveOf(temporary, await link.folder.filesOf(link.runner.model.shown.id));
      }
      await rename(temporary, file);
    } catch (error) {
      await removeFailedWrite(temporary, (message, cause) => this.#options.warn(message, cause));
      throw error;
    }
  }

  /**
   * Makes the version shown into a file for the install dialog; its path: for one style a
   * `.ordstyle`, for a look a `.ordlayout` whose styles are named as the person wrote them.
   */
  async offer(id: string): Promise<string> {
    const link = this.#link(id);
    link.offers ??= await mkdtemp(path.join(os.tmpdir(), 'ord-style-offer-'));
    const base = link.name.replace(/[^A-Za-z0-9._ -]/g, '_') || 'style';
    if (link.runner.model.kind === 'look') {
      const file = path.join(link.offers, `${base}.ordlayout`);
      await rm(file, { force: true });
      const scratch = await mkdtemp(path.join(link.offers, 'styles-'));
      try {
        const preset = await this.lookPreset(id, 'originals', scratch);
        await writeLayoutPresetArchive(
          file,
          preset,
          () => {
            throw new OrdError('NOT_FOUND', 'A look folder packs no media files.');
          },
          (pack) => path.join(scratch, `${pack.sha256}.ordstyle`),
          (message, cause) => this.#options.warn(message, cause),
        );
      } finally {
        await rm(scratch, { recursive: true, force: true });
      }
      return file;
    }
    const file = path.join(link.offers, `${base}.ordstyle`);
    await rm(file, { force: true });
    await writeArchiveOf(file, await link.folder.filesOf(link.runner.model.shown.id));
    return file;
  }

  /**
   * The layout preset the version shown of a look makes: with its styles as the drafts (`drafts`;
   * a layout preset kept in the library or saved as a file names them), or as the person wrote
   * them (`originals`: their files are made in the folder `scratch`, named by their hashes, for
   * a file to install them from).
   */
  async lookPreset(
    id: string,
    as: 'drafts' | 'originals',
    scratch?: string,
  ): Promise<LayoutPreset> {
    const link = this.#link(id);
    const { shown } = link.runner.model;
    const content = link.runner.model.shownContent;
    if (content.layout === null) {
      throw new OrdError('BAD_REQUEST', 'This folder holds one style, not a look.');
    }
    const layout = readLayoutFile(JSON.parse(content.layout.text)).layout;
    if (layout === null) throw new OrdError('INTERNAL', 'The look kept is not usable.');
    const originals = as === 'originals' ? (await link.folder.lookFilesOf(shown.id)).places : null;
    const styles = new Map<string, FolderStyle>();
    for (const [place, own] of link.folder.placesOf(shown.id)) {
      if (originals === null) {
        styles.set(place, {
          manifest: { ...own.manifest, id: own.id },
          needs: own.needs,
          sha256: own.sha256,
        });
        continue;
      }
      // The style as it was written, in a file of its own: its hash is what the layout preset names.
      const file = path.join(scratch!, `${place.replaceAll('/', '-')}.ordstyle`);
      const sha256 = await writeArchiveOf(file, originals.get(place)!);
      await rename(file, path.join(scratch!, `${sha256}.ordstyle`));
      styles.set(place, { manifest: own.manifest, needs: own.needs, sha256 });
    }
    return lookFolderToPreset(
      { layout, styles },
      {
        appVersion: this.#options.appVersion ?? '0.0.0',
        createdAt: new Date(this.#clock.now()).toISOString(),
      },
    );
  }

  /**
   * Writes the `layout.json` that the look of `preset` makes into the folder of a look, and
   * nothing else (see `styleFolders.saveLayout`).
   */
  async saveLayout(
    id: string,
    preset: LayoutPreset,
    replace: boolean,
  ): Promise<StyleFolderSaveAnswer> {
    const link = this.#link(id);
    if (link.runner.model.kind !== 'look') {
      throw new OrdError('BAD_REQUEST', 'This folder holds one style, not a look.');
    }
    // The drafts of the link the preset uses are the folder's own styles.
    const held = new Map<string, FolderStyle>();
    for (const styleId of new Set(styleIdsByRole(preset).values())) {
      const draft = await this.#options.drafts.find(styleId);
      if (draft !== null && this.#isInFamily(link, styleId)) {
        held.set(styleId, {
          manifest: draft.pack.manifest,
          needs: draft.pack.needs,
          sha256: draft.pack.sha256,
        });
      }
    }
    // The newest version as it is after the waits above, not as it was when the call came in.
    const { latest } = link.runner.model;
    const current = link.runner.model.latestContent.layout;
    if (current === null) {
      throw new OrdError('BAD_REQUEST', 'This folder holds one style, not a look.');
    }
    const before = JSON.parse(current.text) as LayoutFile & { $schema?: string };
    const made = presetToLookFolder(preset, held);
    const unheld = [...made.unheld];
    const layout = this.#layoutKeeping(before, made.layout, unheld);
    const styles = new Map<string, FolderStyle>(
      [...link.folder.placesOf(latest.id)].map(([place, own]) => [
        place,
        { manifest: own.manifest, needs: own.needs, sha256: own.sha256 },
      ]),
    );
    const read = readLayoutFile(layout);
    const problems = [
      ...read.problems,
      ...(read.layout === null ? [] : checkFolderLayout(read.layout, styles, new Set())),
    ];
    if (problems.length > 0) {
      throw new OrdError(
        'BAD_REQUEST',
        `The look cannot be written as a layout.json: ${problems
          .slice(0, 3)
          .map((problem) => `${problem.path}: ${problem.message}`)
          .join('; ')}.`,
      );
    }
    const bytes = Buffer.from(`${JSON.stringify(layout, null, 2)}\n`, 'utf-8');
    const next = link.folder.prepareLayout(latest.id, bytes);
    let result: Awaited<ReturnType<LinkRunner<FolderPayload, Seen>['saveVersion']>>;
    try {
      const wait = link.runner.saveVersion(next.id, next.content, replace, true);
      link.wake();
      result = await wait;
    } finally {
      link.folder.forget(next.id);
    }
    switch (result.status) {
      case 'done':
        return { status: 'saved', state: this.#stateOf(link), unheld };
      case 'gone':
        return { status: 'notWritten' };
      case 'unsaved':
        return { status: 'unsaved' };
      case 'failed':
        throw new OrdError('WRITE_FAILED', result.message);
      case 'refused':
        throw new OrdError('BAD_REQUEST', 'The folder is busy; try again.');
    }
  }

  /** Whether the draft `styleId` is one the link made. */
  #isInFamily(link: Link, styleId: string): boolean {
    return Object.values(link.runner.model.snapshot().families).some((ids) =>
      ids.includes(styleId),
    );
  }

  /**
   * `made` (the `layout.json` a layout preset gives) with what a person keeps in the folder that
   * the preset does not have: the name, author, description and `$schema`; and for an entry that
   * names a style that is neither built in nor the folder's (one the folder cannot hold), the
   * entry of `before`, told in `unheld`. A line is added to `unheld` for each.
   */
  #layoutKeeping(
    before: LayoutFile & { $schema?: string },
    made: LayoutFile,
    unheld: string[],
  ): LayoutFile {
    const result: LayoutFile = {
      ...made,
      name: before.name,
      author: before.author,
      description: before.description,
    };
    const name = (where: string, key: string): string =>
      where === 'cards.' ? sceneName(key as SceneKind) : elementName(key);
    const keep = <K extends string>(
      entries: Partial<Record<K, { style?: string }>>,
      old: Partial<Record<K, { style?: string }>>,
      where: string,
    ): void => {
      for (const key of Object.keys(entries) as K[]) {
        const style = entries[key]?.style;
        if (style === undefined || BUILTIN_STYLES.get(style) !== undefined) continue;
        unheld.push(`the style of ${name(where, key)} (layout.json keeps what it had there)`);
        if (old[key] === undefined) delete entries[key];
        else entries[key] = old[key];
      }
    };
    keep(result.elements, before.elements, 'elements.');
    keep(result.cards, before.cards, 'cards.');
    if (
      result.thumbnail?.style !== undefined &&
      BUILTIN_STYLES.get(result.thumbnail.style) === undefined
    ) {
      unheld.push('the style of the thumbnail (layout.json keeps what it had there)');
      if (before.thumbnail === undefined) delete result.thumbnail;
      else result.thumbnail = before.thumbnail;
    }
    return before.$schema === undefined
      ? result
      : ({ $schema: before.$schema, ...result } as LayoutFile);
  }

  /** The drafts whose ids are not in `except` (and, when `want` is given, are in it). */
  drafts(except: readonly string[], want?: readonly string[]): Promise<InstalledStylePack[]> {
    return this.#options.drafts.list(
      new Set(except),
      want === undefined ? undefined : new Set(want),
    );
  }

  /** The library the links were made in is another one now: every link ends. */
  async endAll(): Promise<void> {
    // Everything that tells which links there are is changed before the first wait: a project the
    // page follows meanwhile is the page's, and is not undone by what is still being cleaned up.
    const ended = [...this.#links.values()];
    for (const link of ended) this.#detach(link);
    this.#current = null;
    for (const link of ended) await this.#clean(link);
  }

  async close(): Promise<void> {
    this.#closed = true;
    this.#resending?.cancel();
    await this.endAll();
  }

  // -- the loops ---------------------------------------------------------------------------------

  /** Starts the loop of `link` if it has none, and the periodic sending of the states if it is not going. */
  #begin(link: Link): void {
    link.start((started) => this.#drive(started));
    if (this.#resending === null) void this.#resend();
  }

  /** Sends the state of every watched link again and again, so that an event the page missed is late and not lost. */
  async #resend(): Promise<void> {
    while (!this.#closed) {
      const wait = this.#clock.delay(RESEND_MS);
      this.#resending = wait;
      await wait.done;
      if (this.#active.size === 0) break;
      for (const id of this.#active) this.#changed(this.#links.get(id)!);
    }
    this.#resending = null;
  }

  /** Keeps up with a link's folder for as long as it lives (while its project is not open it only waits). */
  async #drive(link: Link): Promise<void> {
    while (!this.#closed && this.#links.has(link.id)) {
      if ((await this.#options.suspended?.()) === true) {
        await link.waitFor(this.#clock.delay(500));
        continue;
      }
      try {
        await this.#keepRecord(link);
        const pause = await link.runner.step();
        if (pause.kind === 'until') {
          await link.waitFor(this.#clock.delay(Math.max(0, pause.at - this.#clock.now())));
        } else if (pause.kind === 'idle') {
          // Paused: nothing to do until the project is open again, which wakes the loop.
          await link.waitFor(this.#clock.delay(IDLE_MS));
        }
      } catch (error) {
        this.#options.warn('A watched folder of styles could not be followed.', error);
        await link.waitFor(this.#clock.delay(2000));
      }
    }
  }
}
