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
import type { AppliedLook } from './applied-store.ts';
import type { KeepResult, Listing, ReadOutcome, UseStart, VersionContent } from './link-state.ts';

/** What reading the folder gave, with the files it read when they passed every check. */
export interface FolderRead<Payload> {
  outcome: ReadOutcome;
  /** The checked files of a `good` outcome; kept until the draft is. */
  payload: Payload | null;
}

/**
 * The outcome of writing a version into the folder. `changed`: the folder held something the
 * fresh read did not see, so nothing more was changed. `stopped`: the write was asked to stop
 * before it changed anything.
 */
export type WriteResult =
  | { ok: true }
  | { ok: false; reason: 'changed' }
  | { ok: false; reason: 'stopped' }
  | { ok: false; reason: 'failed'; message: string };

/**
 * What the file system gives the machine. `Proof` is whatever the fresh read before a put-back
 * saw of the folder, which the write is given back so that it can tell what changed since.
 */
export interface LinkEnvironment<Payload, Proof = unknown> {
  /** Lists the folder's files; never throws. */
  list(): Promise<Listing>;
  /** Reads and checks the folder; never throws. */
  read(): Promise<FolderRead<Payload>>;
  /** Keeps the version read as a draft; never throws. */
  keep(payload: Payload): Promise<KeepResult>;
  /**
   * Reads the folder afresh for a put-back, tries again when it changes under the read, and says
   * what it saw (`proof` is null when it could not be read); never throws.
   */
  reread(): Promise<{ outcome: ReadOutcome; proof: Proof | null }>;
  /**
   * Writes the version whose draft id is `id` into the folder, unless that loses what the folder
   * held beyond `proof`; `shouldStop` is asked before the first change; never throws. With
   * `layoutOnly` only the `layout.json` of a look is written (the studio's changes to a look).
   */
  writeBack(
    id: string,
    proof: Proof,
    shouldStop: () => boolean,
    layoutOnly: boolean,
  ): Promise<WriteResult>;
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
  /** The link was paused or stopped before anything was written. */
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
  /** The epoch of the put-back it waits for. */
  epoch: number;
  replace: boolean;
  /** Only the `layout.json` of a look is written. */
  layoutOnly: boolean;
  resolve(result: UseResult): void;
}

export class LinkRunner<Payload, Proof = unknown> {
  readonly #model: LinkModel;
  readonly #env: LinkEnvironment<Payload, Proof>;
  readonly #clock: () => number;
  readonly #changed: () => void;
  /** The checked files of the last good read, until they are kept. */
  #good: { id: string; payload: Payload } | null = null;
  #waiter: UseWaiter | null = null;
  /** What the fresh read of a put-back saw, until the write that follows it. */
  #proof: Proof | null = null;
  #revision = 0;

  /**
   * @param changed called after a step or a request changed what the page is told (the state to
   *   send is the model's snapshot).
   */
  constructor(
    model: LinkModel,
    env: LinkEnvironment<Payload, Proof>,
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
        const read = await this.#env.reread();
        const check = this.#model.checked(
          task.epoch,
          this.#clock(),
          read.outcome,
          this.#waiterOf(task.epoch)?.replace ?? false,
        );
        if (check.kind === 'write') this.#proof = read.proof;
        else if (check.kind === 'unsaved') this.#finish(task.epoch, { status: 'unsaved' });
        else if (check.kind === 'failed')
          this.#finish(task.epoch, { status: 'failed', message: check.message });
        else if (check.kind === 'gone') this.#finish(task.epoch, { status: 'gone' });
        break;
      }
      case 'write': {
        const proof = this.#proof as Proof;
        // The write answers its own waiter, even when the link is paused while it runs.
        const waiter = this.#waiterOf(task.epoch);
        if (waiter !== null) this.#waiter = null;
        let result: WriteResult;
        try {
          result = await this.#env.writeBack(
            task.id,
            proof,
            () => !this.#model.usingEpoch(task.epoch),
            waiter?.layoutOnly ?? false,
          );
        } catch (error) {
          if (waiter !== null) {
            if (this.#waiter === null && this.#model.usingEpoch(waiter.epoch))
              this.#waiter = waiter;
            else waiter.resolve({ status: 'gone' });
          }
          throw error;
        }
        this.#model.wrote(task.epoch, this.#clock(), result.ok);
        this.#proof = null;
        if (result.ok) waiter?.resolve({ status: 'done' });
        else if (result.reason === 'changed') waiter?.resolve({ status: 'unsaved' });
        else if (result.reason === 'stopped') waiter?.resolve({ status: 'gone' });
        else waiter?.resolve({ status: 'failed', message: result.message });
        break;
      }
    }
    this.#announce();
    return { kind: 'now' };
  }

  /**
   * Keeps the files of a good read for the draft that may be made from them, and only while that
   * is a version not made yet: what is kept is dropped as soon as a read says otherwise.
   */
  #remember(read: FolderRead<Payload>): void {
    this.#good =
      read.outcome.kind === 'good' &&
      read.payload !== null &&
      read.outcome.id !== this.#model.latest.id
        ? { id: read.outcome.id, payload: read.payload }
        : null;
  }

  /** The waiter of the put-back of `epoch`; null when there is none, or it waits for another. */
  #waiterOf(epoch: number): UseWaiter | null {
    return this.#waiter?.epoch === epoch ? this.#waiter : null;
  }

  /** Answers the waiter of the put-back of `epoch`, and no other. */
  #finish(epoch: number, result: UseResult): void {
    const waiter = this.#waiterOf(epoch);
    if (waiter === null) return;
    this.#waiter = null;
    waiter.resolve(result);
  }

  /** Answers the waiter that waits for a put-back not yet being written: it is gone. */
  #drop(): void {
    const waiter = this.#waiter;
    this.#waiter = null;
    waiter?.resolve({ status: 'gone' });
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
    return this.#putBack(this.#model.beginUse(number), replace);
  }

  /**
   * Writes a version that is not listed yet, `id` with the `content` it will hold, the way
   * {@link useVersion} puts one back (the environment has to know the files of `id`).
   */
  saveVersion(
    id: string,
    content: VersionContent,
    replace: boolean,
    layoutOnly = false,
  ): Promise<UseResult | { status: 'refused'; reason: string }> {
    return this.#putBack(this.#model.beginSave(id, content), replace, layoutOnly);
  }

  #putBack(
    start: UseStart,
    replace: boolean,
    layoutOnly = false,
  ): Promise<UseResult | { status: 'refused'; reason: string }> {
    if (start.kind === 'refused')
      return Promise.resolve({ status: 'refused', reason: start.reason });
    this.#good = null;
    this.#proof = null;
    this.#announce();
    return new Promise((resolve) => {
      this.#waiter = { epoch: start.epoch, replace, layoutOnly, resolve };
    });
  }

  /** Says the page applied the version `number` of a look; null when there is no such version listed (or the link is of one style). */
  markApplied(number: number, given: readonly string[], sha256?: string): AppliedLook | null {
    const applied = this.#model.markApplied(number, given, sha256);
    this.#announce();
    return applied;
  }

  pause(): void {
    this.#model.pause();
    // A write that has begun is finished and answers for itself.
    this.#drop();
    this.#good = null;
    this.#proof = null;
    this.#announce();
  }

  resume(): void {
    this.#model.resume(this.#clock());
    this.#announce();
  }

  stop(): void {
    this.#model.stop();
    this.#drop();
    this.#good = null;
    this.#proof = null;
    this.#announce();
  }
}
