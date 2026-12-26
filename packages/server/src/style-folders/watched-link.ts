/** One folder the service links, with the project it belongs to and what it remembers. */
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import type { AppliedRecord } from './applied-store.ts';
import type { FolderLink } from './folder-link.ts';
import type { FolderPayload } from './link-folder.ts';
import type { LinkModel } from './link-state.ts';
import { LinkRunner } from './link-watch.ts';
import type { Seen } from './write-version.ts';

/** One watched folder. */
export class Link {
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
