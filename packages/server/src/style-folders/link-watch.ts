/**
 * Keeping up with a folder: one step at a time, ask the machine (`link-state.ts`) what to do,
 * do it against the file system, and tell it what happened. The file system is reached through a
 * {@link LinkEnvironment}, and the time is given, so the same steps run against a real folder, in
 * the service, and against a made-up one with a clock the test turns.
 *
 * One step runs at a time; what a person asks (show a version, put one back, pause, stop) is
 * applied to the machine at once, between steps, and an answer to a step that was under way when
 * that happened is ignored by the machine (it carries the epoch it was asked in).
 */

import type { LinkModel } from './link-state.ts';
import type { KeepResult, Listing, ReadOutcome } from './link-state.ts';

/** What reading the folder gave, with the files it read when they passed every check. */
export interface FolderRead<Payload> {
  outcome: ReadOutcome;
  /** The checked files of a `good` outcome; kept until the draft is. */
  payload: Payload | null;
}

/** The outcome of writing a version into the folder. */
export type WriteResult = { ok: true } | { ok: false; message: string };

/** What the file system gives the machine. */
export interface LinkEnvironment<Payload> {
  /** Lists the folder's files; never throws. */
  list(): Promise<Listing>;
  /** Reads and checks the folder; never throws. */
  read(): Promise<FolderRead<Payload>>;
  /** Keeps the version read as a draft; never throws. */
  keep(payload: Payload): Promise<KeepResult>;
  /** Writes the version whose draft id is `id` into the folder; never throws. */
  writeBack(id: string): Promise<WriteResult>;
  /** The draft ids of the versions listed now: the rest may be forgotten. */
  retain(ids: readonly string[]): void;
}

/** What putting a version back came to. */
export type UseResult =
  | { status: 'done' }
  /** The folder has changes that are in no version, and `replace` was false. */
  | { status: 'unsaved' }
  /** Writing failed; what is in the folder is read like any change. */
  | { status: 'failed'; message: string }
  /** The link was paused or stopped meanwhile. */
  | { status: 'gone' };

/** What a step says about the next. */
export type Pause =
  /** Go on at once. */
  | { kind: 'now' }
  /** Nothing before this time (ms). */
  | { kind: 'until'; at: number }
  /** Nothing until something is asked (paused, stopped). */
  | { kind: 'idle' };

interface UseWaiter {
  replace: boolean;
  resolve(result: UseResult): void;
}

export class LinkRunner<Payload> {
  readonly #model: LinkModel;
  readonly #env: LinkEnvironment<Payload>;
  readonly #clock: () => number;
  readonly #changed: () => void;
  /** The checked files of the last good read, until they are kept. */
  #good: { id: string; payload: Payload } | null = null;
  #waiter: UseWaiter | null = null;
  #revision = 0;

  /**
   * @param changed called after a step or a request changed what the page is told (the state to
   *   send is the model's snapshot).
   */
  constructor(
    model: LinkModel,
    env: LinkEnvironment<Payload>,
    clock: () => number,
    changed: () => void,
  ) {
    this.#model = model;
    this.#env = env;
    this.#clock = clock;
    this.#changed = changed;
    this.#revision = model.snapshot().revision;
  }

  get model(): LinkModel {
    return this.#model;
  }

  /** Tells the owner when the model's snapshot is new. */
  #announce(): void {
    const { revision } = this.#model.snapshot();
    if (revision === this.#revision) return;
    this.#revision = revision;
    this.#changed();
    this.#env.retain(this.#model.versionIds());
  }

  /** Does the next thing the machine asks for. */
  async step(): Promise<Pause> {
    const task = this.#model.task(this.#clock());
    switch (task.kind) {
      case 'halt':
        return { kind: 'idle' };
      case 'wait':
        return { kind: 'until', at: task.until };
      case 'list': {
        const listing = await this.#env.list();
        this.#model.listed(task.epoch, this.#clock(), listing);
        break;
      }
      case 'read': {
        const read = await this.#env.read();
        const after = await this.#env.list();
        this.#remember(read);
        this.#model.readDone(
          task.epoch,
          this.#clock(),
          task.again,
          read.outcome,
          task.print,
          after,
        );
        break;
      }
      case 'keep': {
        const good = this.#good;
        const result: KeepResult =
          good !== null && good.id === task.id
            ? await this.#env.keep(good.payload)
            : { ok: false, message: 'The version could not be kept.' };
        this.#model.kept(task.epoch, this.#clock(), task.id, result);
        if (result.ok && this.#good?.id === task.id) this.#good = null;
        break;
      }
      case 'reread': {
        const read = await this.#env.read();
        const waiter = this.#waiter;
        const check = this.#model.checked(
          task.epoch,
          this.#clock(),
          read.outcome,
          waiter?.replace ?? false,
        );
        if (check.kind === 'unsaved') this.#finish({ status: 'unsaved' });
        else if (check.kind === 'gone') this.#finish({ status: 'gone' });
        break;
      }
      case 'write': {
        const result = await this.#env.writeBack(task.id);
        const applied = this.#model.wrote(task.epoch, this.#clock(), result.ok);
        if (!applied) this.#finish({ status: 'gone' });
        else
          this.#finish(
            result.ok ? { status: 'done' } : { status: 'failed', message: result.message },
          );
        break;
      }
    }
    this.#announce();
    return { kind: 'now' };
  }

  /** Keeps the files of a good read for the draft that may be made from them. */
  #remember(read: FolderRead<Payload>): void {
    if (read.outcome.kind === 'good' && read.payload !== null) {
      this.#good = { id: read.outcome.id, payload: read.payload };
    }
  }

  #finish(result: UseResult): void {
    const waiter = this.#waiter;
    this.#waiter = null;
    waiter?.resolve(result);
  }

  // -- what a person asks ----------------------------------------------------------------------

  /** Shows the version `number`; false when there is none of that number. */
  show(number: number): boolean {
    const shown = this.#model.show(number);
    this.#announce();
    return shown;
  }

  /**
   * Puts the version `number` back into the folder: resolves when the folder was written, or when
   * it was not and why. `refused` says the number is not listed or a put-back is under way.
   */
  useVersion(
    number: number,
    replace: boolean,
  ): Promise<UseResult | { status: 'refused'; reason: string }> {
    const start = this.#model.beginUse(number);
    if (start.kind === 'refused')
      return Promise.resolve({ status: 'refused', reason: start.reason });
    this.#good = null;
    this.#announce();
    return new Promise((resolve) => {
      this.#waiter = { replace, resolve };
    });
  }

  pause(): void {
    this.#model.pause();
    this.#finish({ status: 'gone' });
    this.#good = null;
    this.#announce();
  }

  resume(): void {
    this.#model.resume(this.#clock());
    this.#announce();
  }

  stop(): void {
    this.#model.stop();
    this.#finish({ status: 'gone' });
    this.#good = null;
    this.#announce();
  }
}
