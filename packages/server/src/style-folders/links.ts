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
import { mkdtemp, readFile, readdir, rename, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { STYLE_PACK_JSON_NAME } from '@ord/core';
import type {
  InstalledStylePack,
  StyleFolderState,
  StyleFolderUseAnswer,
  StyledType,
} from '@ord/core';
import { OrdError } from '../errors.ts';
import { removeFailedWrite } from '../fs/zip.ts';
import type { DraftStore } from '../style-packs/drafts.ts';
import type { FolderPack } from '../style-packs/folder.ts';
import { listFolder, readFolder, realFolder } from './link-folder.ts';
import { LinkRunner } from './link-watch.ts';
import type { FolderRead, LinkEnvironment, WriteResult } from './link-watch.ts';
import { LinkModel } from './link-state.ts';
import type { KeepResult } from './link-state.ts';
import { writeArchiveOf } from '../style-packs/write-archive.ts';
import { WriteProblem, writeVersionInto } from './write-version.ts';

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
  /** Whether the library is being moved: nothing is kept meanwhile. */
  suspended?: () => boolean;
  warn(message: string, error?: unknown): void;
}

/** What linking a folder came to. */
export type LinkOutcome =
  | { status: 'linked'; state: StyleFolderState }
  | { status: 'refused'; name: string; problems: string[]; omitted: number }
  | { status: 'wrongType'; name: string; type: StyledType };

/** What a link keeps of a version, to write it back and to make a file of it. */
interface KeptVersion {
  sha256: string;
  /** The `style.json` as the person wrote it (the draft's has its id changed). */
  styleJson: Uint8Array;
}

/** The names of the files of the draft folder `directory`, but `style.json`, with their content. */
async function draftFiles(directory: string): Promise<Map<string, Uint8Array>> {
  const files = new Map<string, Uint8Array>();
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isFile() && entry.name !== STYLE_PACK_JSON_NAME) {
      files.set(entry.name, await readFile(path.join(directory, entry.name)));
    } else if (entry.isDirectory() && (entry.name === 'images' || entry.name === 'fonts')) {
      for (const inner of await readdir(path.join(directory, entry.name))) {
        files.set(
          `${entry.name}/${inner}`,
          await readFile(path.join(directory, entry.name, inner)),
        );
      }
    }
  }
  return files;
}

/** What a link does to its folder. */
class FolderLink implements LinkEnvironment<FolderPack> {
  readonly #root: string;
  readonly #drafts: DraftStore;
  /** What is kept of each version listed, by draft id. */
  readonly #kept = new Map<string, KeptVersion>();

  constructor(root: string, drafts: DraftStore) {
    this.#root = root;
    this.#drafts = drafts;
  }

  /** A version that was kept before the link was made (its first). */
  adopt(id: string, sha256: string, pack: FolderPack): void {
    this.#kept.set(id, { sha256, styleJson: pack.files.get(STYLE_PACK_JSON_NAME)! });
  }

  list() {
    return listFolder(this.#root);
  }

  read(): Promise<FolderRead<FolderPack>> {
    return readFolder(this.#root);
  }

  async keep(pack: FolderPack): Promise<KeepResult> {
    try {
      const kept = await this.#drafts.keep(pack, this.#root);
      this.#kept.set(kept.id, {
        sha256: kept.sha256,
        styleJson: pack.files.get(STYLE_PACK_JSON_NAME)!,
      });
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof OrdError ? error.message : 'The version could not be kept.',
      };
    }
  }

  /** The files of the version `id` as the person wrote them. */
  async filesOf(id: string): Promise<Map<string, Uint8Array>> {
    const kept = this.#kept.get(id);
    if (kept === undefined) throw new OrdError('NOT_FOUND', 'That version is no longer kept.');
    const files = await draftFiles(this.#drafts.directory(kept.sha256));
    files.set(STYLE_PACK_JSON_NAME, kept.styleJson);
    return files;
  }

  async writeBack(id: string): Promise<WriteResult> {
    try {
      await writeVersionInto(this.#root, await this.filesOf(id));
      return { ok: true };
    } catch (error) {
      if (error instanceof WriteProblem) return { ok: false, message: error.message };
      return {
        ok: false,
        message: error instanceof OrdError ? error.message : 'The folder could not be written.',
      };
    }
  }

  retain(ids: readonly string[]): void {
    const keep = new Set(ids);
    for (const id of this.#kept.keys()) if (!keep.has(id)) this.#kept.delete(id);
  }
}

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
  readonly runner: LinkRunner<FolderPack>;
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
   * Links the style folder `chosen`, which the person chose: it must hold one usable style (of
   * `type` when that is given). The folder is known by its real path from here on. A folder that
   * is linked to this project already is not linked twice.
   */
  async open(chosen: string, type: StyledType | null): Promise<LinkOutcome> {
    let root: string;
    try {
      root = await realFolder(chosen);
    } catch (error) {
      throw new OrdError('NOT_FOUND', 'That folder is not there.', error);
    }
    const name = path.basename(root);
    const same = [...this.#links.values()].find(
      (link) => link.root === root && link.project === this.#current,
    );
    if (same !== undefined) {
      if (type !== null && same.runner.model.type !== type) {
        return { status: 'wrongType', name, type: same.runner.model.type };
      }
      return { status: 'linked', state: this.#stateOf(same) };
    }
    const read = await readFolder(root);
    const { outcome } = read;
    if (outcome.kind === 'problems') {
      return { status: 'refused', name, problems: outcome.lines, omitted: outcome.omitted };
    }
    if (outcome.kind === 'unreadable') {
      return { status: 'refused', name, problems: [outcome.message], omitted: 0 };
    }
    if (type !== null && outcome.type !== type) {
      return { status: 'wrongType', name, type: outcome.type };
    }
    const pack = read.payload!;
    const kept = await this.#options.drafts.keep(pack, root);
    const folder = new FolderLink(root, this.#options.drafts);
    folder.adopt(kept.id, kept.sha256, pack);
    const model = new LinkModel(outcome.type, kept.id);
    const link: Link = new Link(
      root,
      this.#current,
      folder,
      model,
      () => this.#clock.now(),
      () => this.#changed(link),
    );
    this.#links.set(link.id, link);
    this.#active.add(link.id);
    this.#begin(link);
    return { status: 'linked', state: this.#stateOf(link) };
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
      for (const id of this.#active) this.#links.get(id)!.project = project;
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

  async useVersion(id: string, number: number, replace: boolean): Promise<StyleFolderUseAnswer> {
    const link = this.#link(id);
    const wait = link.runner.useVersion(number, replace);
    link.wake();
    const result = await wait;
    switch (result.status) {
      case 'done':
      case 'gone':
        return { status: 'done', state: this.#stateOf(link) };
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

  async #end(link: Link): Promise<void> {
    link.runner.stop();
    link.wake();
    this.#links.delete(link.id);
    this.#active.delete(link.id);
    if (link.offers !== null) {
      await rm(link.offers, { recursive: true, force: true }).catch((error: unknown) =>
        this.#options.warn('The file made for an install could not be removed.', error),
      );
    }
  }

  /** Writes the version shown, as it was written (its own id), as the `.ordstyle` file `file`. */
  async saveVersion(id: string, file: string): Promise<void> {
    const link = this.#link(id);
    const files = await link.folder.filesOf(link.runner.model.shown.id);
    const temporary = `${file}.ord-tmp-${randomBytes(6).toString('hex')}`;
    try {
      await writeArchiveOf(temporary, files);
      await rename(temporary, file);
    } catch (error) {
      await removeFailedWrite(temporary, (message, cause) => this.#options.warn(message, cause));
      throw error;
    }
  }

  /** Makes the version shown into a `.ordstyle` file for the install dialog; its path. */
  async offer(id: string): Promise<string> {
    const link = this.#link(id);
    link.offers ??= await mkdtemp(path.join(os.tmpdir(), 'ord-style-offer-'));
    const name = `${link.name.replace(/[^A-Za-z0-9._ -]/g, '_') || 'style'}.ordstyle`;
    const file = path.join(link.offers, name);
    await rm(file, { force: true });
    await writeArchiveOf(file, await link.folder.filesOf(link.runner.model.shown.id));
    return file;
  }

  /** The drafts whose ids are not in `except`. */
  drafts(except: readonly string[]): Promise<InstalledStylePack[]> {
    return this.#options.drafts.list(new Set(except));
  }

  /** The library the links were made in is another one now: every link ends. */
  async endAll(): Promise<void> {
    for (const link of [...this.#links.values()]) await this.#end(link);
    this.#current = null;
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
      if (this.#options.suspended?.() === true) {
        await link.waitFor(this.#clock.delay(500));
        continue;
      }
      try {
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
