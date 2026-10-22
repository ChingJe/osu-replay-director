/**
 * The application's side of the .NET helper: starts the helper process when it is first
 * needed, checks its protocol version, sends requests and routes the answers back, and
 * restarts it after a crash (a few times; after that it stays unavailable until
 * `resetAvailability`). Knows nothing about Electron: it is configured with the executable's
 * path, so command-line tools can use it too.
 */
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { HELPER_PROTOCOL_VERSION, parseHelperMessage } from './protocol.ts';
import type {
  HelperCancelNotification,
  HelperErrorCode,
  HelperMethod,
  HelperMethods,
  HelperProgressParams,
  HelperRequest,
} from './protocol.ts';

/** Why the helper cannot be used. */
export type HelperUnavailableReason =
  /** No executable at the configured path (not built, or removed). */
  | 'missing'
  /** The process did not start or did not answer the handshake. */
  | 'startFailed'
  /** The helper speaks another protocol version. */
  | 'versionMismatch'
  /** It crashed more often than the restart limit allows. */
  | 'crashed'
  /** `close` was called. */
  | 'closed';

export type HelperClientErrorCode =
  | HelperErrorCode
  /** The helper cannot be used (see `HelperClient.unavailableReason`). */
  | 'UNAVAILABLE'
  /**
   * The process ended (or was ended) while working on the request. Requests still waiting for
   * their turn never fail this way: they go to the restarted helper.
   */
  | 'EXITED'
  /**
   * No answer in time. The helper was told to stop the request, and stopped (killed) when it
   * did not answer that promptly either.
   */
  | 'TIMEOUT';

export class HelperError extends Error {
  readonly code: HelperClientErrorCode;
  /** The `data` of the helper's error, if any (for REALM_SCHEMA_UNSUPPORTED: `{ missing }`). */
  readonly data: unknown;

  constructor(code: HelperClientErrorCode, message: string, data?: unknown) {
    super(message);
    this.name = 'HelperError';
    this.code = code;
    this.data = data;
  }
}

export interface HelperClientOptions {
  /** The helper's executable, or null when there is none. */
  executable: string | null;
  /** Arguments for the executable (the real helper takes none; tests run a script). */
  args?: readonly string[];
  /** The folder the helper may write in (`helper.configure`). */
  cacheDir: string;
  /** Receives the helper's diagnostics (its standard error) and the client's own notes. */
  log?: (message: string) => void;
  /**
   * Default time a request may take, in milliseconds (30 s). The helper handles one request at
   * a time, so the client sends the next one only once the previous one is answered, and a
   * request's time starts when it is sent: waiting behind others does not count.
   */
  timeoutMs?: number;
  /** Time `lazer.readIndex` may take (180 s). */
  readIndexTimeoutMs?: number;
  /**
   * Time `pp.difficulty` and `pp.play` may take before the work they do (300 s). The difficulty
   * of every cut of a beatmap grows with the square of its objects (about 30 s for 10,000), so
   * a request whose object count is known gets `ppObjectSquaredTimeoutMs` per object squared
   * on top of it; one whose count is unknown gets `ppUnknownSizeTimeoutMs` instead.
   */
  ppTimeoutMs?: number;
  /** See `ppTimeoutMs` (0.0015 ms: about five times the measured time; 20,000 objects add 600 s). */
  ppObjectSquaredTimeoutMs?: number;
  /** See `ppTimeoutMs` (30 min). */
  ppUnknownSizeTimeoutMs?: number;
  /**
   * Time each item of `pp.stars` and `pp.scores` adds to `timeoutMs` (2 s), so a batch may take
   * longer the more items it has. Typical items take tens of milliseconds; the helper fails a
   * single item that takes over a minute on its own.
   */
  ppItemTimeoutMs?: number;
  /**
   * How long a request that timed out may take to answer `$/cancel` before the helper is
   * stopped (5 s). The helper's long work checks for cancellation often.
   */
  cancelGraceMs?: number;
  /** How long `close` waits for the process to end after `helper.shutdown` (2 s). */
  shutdownGraceMs?: number;
  /** Restarts allowed within `restartWindowMs` before the helper is given up (3). */
  maxRestarts?: number;
  restartWindowMs?: number;
  /** The clock, for tests. */
  now?: () => number;
  /** Starts the process (`child_process.spawn`); tests wrap it to reach the process. */
  spawnProcess?: typeof spawn;
}

export interface HelperRequestOptions {
  /** Cancels the request: it fails with CANCELLED at once and the helper is told to stop. */
  signal?: AbortSignal;
  timeoutMs?: number;
  onProgress?: (progress: HelperProgressParams) => void;
  /**
   * The request reads untrusted input (a copy of a database that may be torn or corrupt) that
   * can make the helper's native code abort. The process ending during it fails the request
   * with EXITED as usual, but does not count toward the restart limit: a bad file is not a
   * broken helper, and the caller handles it (by copying again, then reporting busy).
   */
  inputMayCrash?: boolean;
}

/** `pp.difficulty` and `pp.play`: their time limit follows the size of the beatmap. */
export interface PpRequestOptions extends HelperRequestOptions {
  /** The beatmap's number of hit objects, when the caller knows it (see `ppTimeoutMs`). */
  objectCount?: number;
}

/** The methods callers may send; the handshake and shutdown are the client's own. */
type CallableMethod = Exclude<
  HelperMethod,
  'helper.hello' | 'helper.configure' | 'helper.shutdown'
>;

interface Pending {
  method: string;
  resolve: (result: unknown) => void;
  reject: (error: HelperError) => void;
  onProgress: ((progress: HelperProgressParams) => void) | undefined;
  inputMayCrash: boolean;
}

interface Running {
  child: ChildProcess;
  pending: Map<number, Pending>;
  /** The request sent and not answered yet (null when none); the helper works on it. */
  active: number | null;
  /** Requests waiting for their turn, in order. */
  waiting: Waiting[];
  exited: Promise<void>;
  /** Set once the process ended or was killed: nothing more is sent to it. */
  dead: boolean;
  /** Set when the client itself ends the process, so the exit is not counted as a crash. */
  stopping: boolean;
}

/** A request waiting for its turn. */
interface Waiting {
  id: number;
  /** Sends it to the process it waits for. */
  send: () => void;
  /** Moves it to the next process, when this one ends before sending it. */
  redispatch: () => void;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_READ_INDEX_TIMEOUT_MS = 180_000;
const DEFAULT_PP_TIMEOUT_MS = 300_000;
const DEFAULT_PP_OBJECT_SQUARED_TIMEOUT_MS = 0.0015;
const DEFAULT_PP_UNKNOWN_SIZE_TIMEOUT_MS = 30 * 60_000;
const DEFAULT_CANCEL_GRACE_MS = 5_000;
const DEFAULT_PP_ITEM_TIMEOUT_MS = 2_000;
const DEFAULT_SHUTDOWN_GRACE_MS = 2_000;
const DEFAULT_MAX_RESTARTS = 3;
const DEFAULT_RESTART_WINDOW_MS = 5 * 60_000;
/** How long to wait for a killed process to end. */
const EXIT_WAIT_MS = 5_000;
/** `setTimeout` takes at most 2^31 - 1 ms (about 24.8 days); pp requests wait 24 h at most. */
const MAX_PP_TIMEOUT_MS = 24 * 60 * 60_000;

/**
 * The handshake and shutdown are sent at once, past the requests waiting: they come before
 * any other request, or must reach a helper that is still busy.
 */
const UNQUEUED_METHODS: ReadonlySet<HelperMethod> = new Set([
  'helper.hello',
  'helper.configure',
  'helper.shutdown',
]);

/** Waits for `promise`, but no longer than `ms`. */
async function settled(promise: Promise<void>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([promise, new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))]);
  clearTimeout(timer);
}

export class HelperClient {
  readonly #options: HelperClientOptions;
  readonly #log: (message: string) => void;
  readonly #now: () => number;
  #running: Running | null = null;
  #starting: Promise<Running> | null = null;
  #unavailable: HelperUnavailableReason | null = null;
  #crashes: number[] = [];
  #nextId = 1;

  constructor(options: HelperClientOptions) {
    this.#options = options;
    const log = options.log;
    // A failing log callback must not break the client.
    this.#log = (message) => {
      try {
        log?.(message);
      } catch {}
    };
    this.#now = options.now ?? Date.now;
  }

  /** Why the helper cannot be used, or null while it can (or may, once started). */
  get unavailableReason(): HelperUnavailableReason | null {
    return this.#unavailable;
  }

  /** Allows another start after the helper was given up (the user asked to rescan). */
  resetAvailability(): void {
    if (this.#unavailable === 'closed') return;
    this.#unavailable = null;
    this.#crashes = [];
  }

  /** Starts the helper now rather than at the first request. */
  async start(): Promise<void> {
    await this.#ensureRunning();
  }

  /** Reads a copy of lazer's database and writes its index (see `lazer.readIndex`). */
  readLazerIndex(
    params: HelperMethods['lazer.readIndex']['params'],
    options: HelperRequestOptions = {},
  ): Promise<HelperMethods['lazer.readIndex']['result']> {
    return this.request('lazer.readIndex', params, {
      ...options,
      timeoutMs:
        options.timeoutMs ?? this.#options.readIndexTimeoutMs ?? DEFAULT_READ_INDEX_TIMEOUT_MS,
    });
  }

  /** The calculator's version (see `pp.info`). */
  ppInfo(options: HelperRequestOptions = {}): Promise<HelperMethods['pp.info']['result']> {
    return this.request('pp.info', {}, options);
  }

  /** Star ratings of many difficulties (see `pp.stars`); the time allowed grows with their number. */
  ppStars(
    params: HelperMethods['pp.stars']['params'],
    options: HelperRequestOptions = {},
  ): Promise<HelperMethods['pp.stars']['result']> {
    return this.request('pp.stars', params, {
      ...options,
      timeoutMs: options.timeoutMs ?? this.#batchTimeout(params.beatmaps.length),
    });
  }

  /** pp of many finished plays (see `pp.scores`); the time allowed grows with their number. */
  ppScores(
    params: HelperMethods['pp.scores']['params'],
    options: HelperRequestOptions = {},
  ): Promise<HelperMethods['pp.scores']['result']> {
    return this.request('pp.scores', params, {
      ...options,
      timeoutMs: options.timeoutMs ?? this.#batchTimeout(params.scores.length),
    });
  }

  /** One difficulty under some mods (see `pp.difficulty`). */
  ppDifficulty(
    params: HelperMethods['pp.difficulty']['params'],
    options: PpRequestOptions = {},
  ): Promise<HelperMethods['pp.difficulty']['result']> {
    const { objectCount, ...rest } = options;
    return this.request('pp.difficulty', params, {
      ...rest,
      timeoutMs: rest.timeoutMs ?? this.#ppTimeout(objectCount),
    });
  }

  /** pp over time of one play (see `pp.play`). */
  ppPlay(
    params: HelperMethods['pp.play']['params'],
    options: PpRequestOptions = {},
  ): Promise<HelperMethods['pp.play']['result']> {
    const { objectCount, ...rest } = options;
    return this.request('pp.play', params, {
      ...rest,
      timeoutMs: rest.timeoutMs ?? this.#ppTimeout(objectCount),
    });
  }

  #ppTimeout(objectCount: number | undefined): number {
    const base = this.#options.ppTimeoutMs ?? DEFAULT_PP_TIMEOUT_MS;
    // A count of 0 is a library that does not know it (such entries still have objects).
    if (objectCount === undefined || !Number.isFinite(objectCount) || objectCount <= 0) {
      return Math.max(
        base,
        this.#options.ppUnknownSizeTimeoutMs ?? DEFAULT_PP_UNKNOWN_SIZE_TIMEOUT_MS,
      );
    }
    const perSquare =
      this.#options.ppObjectSquaredTimeoutMs ?? DEFAULT_PP_OBJECT_SQUARED_TIMEOUT_MS;
    return Math.min(base + objectCount * objectCount * perSquare, MAX_PP_TIMEOUT_MS);
  }

  #batchTimeout(items: number): number {
    const base = this.#options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    return base + items * (this.#options.ppItemTimeoutMs ?? DEFAULT_PP_ITEM_TIMEOUT_MS);
  }

  /** Sends a request, starting the helper first when needed. */
  async request<M extends CallableMethod>(
    method: M,
    params: HelperMethods[M]['params'],
    options: HelperRequestOptions = {},
  ): Promise<HelperMethods[M]['result']> {
    const running = await this.#ensureRunning();
    return (await this.#send(running, method, params, options)) as HelperMethods[M]['result'];
  }

  /**
   * Stops the helper: asks it to shut down, and kills it when it has not ended within the
   * grace period. The client cannot be used afterwards.
   */
  async close(): Promise<void> {
    this.#unavailable = 'closed';
    const running = this.#running ?? (await this.#starting?.catch(() => null)) ?? null;
    if (running === null) return;
    running.stopping = true;
    const grace = this.#options.shutdownGraceMs ?? DEFAULT_SHUTDOWN_GRACE_MS;
    this.#send(running, 'helper.shutdown', {}, { timeoutMs: grace }).catch(() => {});
    let ended = false;
    await settled(
      running.exited.then(() => {
        ended = true;
      }),
      grace,
    );
    if (!ended) {
      this.#log('The helper did not end after helper.shutdown; killing it');
      this.#kill(running);
      await settled(running.exited, EXIT_WAIT_MS);
    }
  }

  #ensureRunning(): Promise<Running> {
    if (this.#running) return Promise.resolve(this.#running);
    if (this.#unavailable !== null) {
      return Promise.reject(
        new HelperError('UNAVAILABLE', `The helper is unavailable (${this.#unavailable})`),
      );
    }
    this.#starting ??= this.#launch().finally(() => {
      this.#starting = null;
    });
    return this.#starting;
  }

  #giveUp(reason: HelperUnavailableReason, message: string): HelperError {
    // Once closed, the client stays closed, whatever a start in progress runs into.
    if (this.#unavailable !== 'closed') this.#unavailable = reason;
    this.#log(message);
    return new HelperError('UNAVAILABLE', message);
  }

  async #launch(): Promise<Running> {
    const executable = this.#options.executable;
    if (executable === null || !existsSync(executable)) {
      throw this.#giveUp(
        'missing',
        `The helper executable was not found (${executable ?? 'none'})`,
      );
    }
    let child: ChildProcess;
    try {
      child = (this.#options.spawnProcess ?? spawn)(executable, [...(this.#options.args ?? [])], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (error) {
      throw this.#giveUp('startFailed', `The helper could not be started: ${String(error)}`);
    }
    const running = this.#attach(child);
    try {
      // The result is not trusted to have the expected shape before its version is checked.
      const hello = (await this.#send(
        running,
        'helper.hello',
        { protocol: HELPER_PROTOCOL_VERSION },
        {},
      )) as Partial<HelperMethods['helper.hello']['result']> | null;
      if (hello?.protocol !== HELPER_PROTOCOL_VERSION) {
        throw this.#giveUp(
          'versionMismatch',
          `The helper speaks protocol ${String(hello?.protocol)}, not ${HELPER_PROTOCOL_VERSION}`,
        );
      }
      await this.#send(running, 'helper.configure', { cacheDir: this.#options.cacheDir }, {});
      this.#log(
        `Helper ${String(hello.helperVersion)} started (Realm ${String(hello.realmVersion)}, ${String(hello.runtime)})`,
      );
    } catch (error) {
      running.stopping = true;
      this.#kill(running);
      await settled(running.exited, EXIT_WAIT_MS);
      if (error instanceof HelperError && error.code === 'UNAVAILABLE') throw error;
      const detail = error instanceof Error ? error.message : String(error);
      throw this.#giveUp('startFailed', `The helper did not complete its handshake: ${detail}`);
    }
    this.#running = running;
    return running;
  }

  #attach(child: ChildProcess): Running {
    let markExited: () => void = () => {};
    const exited = new Promise<void>((resolve) => {
      markExited = resolve;
    });
    const running: Running = {
      child,
      pending: new Map(),
      active: null,
      waiting: [],
      exited,
      stopping: false,
      dead: false,
    };

    const stdout = createInterface({ input: child.stdout!, crlfDelay: Infinity });
    stdout.on('line', (line) => this.#receive(running, line));
    const stderr = createInterface({ input: child.stderr!, crlfDelay: Infinity });
    stderr.on('line', (line) => this.#log(`[helper] ${line}`));
    // Writing after the process ended fails asynchronously; the exit handler reports it.
    child.stdin!.on('error', () => {});

    let ended = false;
    const onEnd = (description: string): void => {
      if (ended) return;
      ended = true;
      this.#onExit(running, description);
      markExited();
    };
    child.on('error', (error) => {
      // Without a pid the process never started; otherwise the error is about something else
      // (a failed kill, for example) and the process may still run.
      if (child.pid === undefined) onEnd(`failed to start: ${error.message}`);
      else this.#log(`The helper process reported an error: ${error.message}`);
    });
    // 'close' comes after 'exit', once the output streams are closed too, so every answer the
    // helper wrote has been read before the requests still waiting are failed.
    // Between 'exit' and 'close' nothing more is sent: what waits goes to the next process.
    child.on('exit', () => {
      running.dead = true;
    });
    child.on('close', (code, signal) =>
      onEnd(signal ? `ended by ${signal}` : `exited with ${code}`),
    );
    return running;
  }

  /**
   * Fails the requests the process was working on (EXITED) and counts the exit toward the
   * restart limit, unless the client ended it or the request at work may crash on its input.
   * Requests still waiting for their turn never reached the process and are not its fault:
   * they go to the next process, which starts as it would for a new request (or they fail with
   * UNAVAILABLE when the client was closed or gave the helper up).
   */
  #onExit(running: Running, description: string): void {
    if (this.#running === running) this.#running = null;
    running.dead = true;
    const active = running.active === null ? undefined : running.pending.get(running.active);
    const waiting = running.waiting;
    const waitingIds = new Set(waiting.map((entry) => entry.id));
    // Cleared first, so that failing a request does not hand the turn to the next one.
    running.active = null;
    running.waiting = [];
    const failed = [...running.pending].filter(([id]) => !waitingIds.has(id));
    for (const [id] of failed) running.pending.delete(id);
    for (const [, request] of failed) {
      request.reject(new HelperError('EXITED', `The helper ${description} before answering`));
    }
    if (!running.stopping) {
      this.#log(`The helper ${description}`);
      if (!active?.inputMayCrash) this.#countCrash();
    }
    for (const entry of waiting) entry.redispatch();
  }

  #countCrash(): void {
    const now = this.#now();
    const window = this.#options.restartWindowMs ?? DEFAULT_RESTART_WINDOW_MS;
    this.#crashes = [...this.#crashes.filter((time) => now - time < window), now];
    if (this.#crashes.length > (this.#options.maxRestarts ?? DEFAULT_MAX_RESTARTS)) {
      this.#giveUp('crashed', 'The helper crashed too often; it stays off until the next rescan');
    }
  }

  /** Ends the process; nothing more is sent to it. */
  #kill(running: Running): void {
    running.dead = true;
    running.child.kill('SIGKILL');
  }

  #receive(running: Running, line: string): void {
    if (line.trim() === '') return;
    const message = parseHelperMessage(line);
    if (message === null) {
      // A helper that writes something else is broken: stop it rather than guess.
      this.#log(`The helper wrote an invalid message: ${line.slice(0, 200)}`);
      this.#kill(running);
      return;
    }
    if ('method' in message) {
      const onProgress = running.pending.get(message.params.requestId)?.onProgress;
      try {
        onProgress?.(message.params);
      } catch (error) {
        this.#log(`A progress callback failed: ${String(error)}`);
      }
      return;
    }
    const pending = running.pending.get(message.id);
    if (!pending) return; // cancelled or timed out earlier
    running.pending.delete(message.id);
    if ('error' in message) {
      const { code, message: text, data } = message.error;
      pending.reject(new HelperError(code, `${pending.method}: ${text}`, data));
    } else {
      pending.resolve(message.result);
    }
  }

  #write(running: Running, message: HelperRequest | HelperCancelNotification): void {
    running.child.stdin!.write(`${JSON.stringify(message)}\n`);
  }

  /** Sends `send` now when the helper is idle, else once the requests before it are answered. */
  #enqueue(running: Running, entry: Waiting): void {
    if (running.active === null && !running.dead) {
      running.active = entry.id;
      entry.send();
    } else {
      running.waiting.push(entry);
    }
  }

  /** Takes a request out of turn (answered, failed or cancelled) and sends the next one. */
  #release(running: Running, id: number): void {
    if (running.active !== id) {
      running.waiting = running.waiting.filter((entry) => entry.id !== id);
      return;
    }
    running.active = null;
    // A process that is ending gets nothing more; its exit moves the rest to the next one.
    if (running.dead) return;
    const next = running.waiting.shift();
    if (next) {
      running.active = next.id;
      next.send();
    }
  }

  #send(
    running: Running,
    method: HelperMethod,
    params: object,
    options: HelperRequestOptions,
  ): Promise<unknown> {
    const id = this.#nextId++;
    const timeoutMs = options.timeoutMs ?? this.#options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const inTurn = !UNQUEUED_METHODS.has(method);
    const { signal } = options;
    return new Promise<unknown>((resolve, reject) => {
      if (signal?.aborted) {
        reject(new HelperError('CANCELLED', `${method}: cancelled`));
        return;
      }
      // The process the request is for: a request still waiting when its process ends moves
      // to the next one.
      let target = running;
      let timer: NodeJS.Timeout | undefined;
      let sent = false;
      let done = false;
      const settle = (): void => {
        done = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        target.pending.delete(id);
        if (inTurn) this.#release(target, id);
      };
      const onAbort = (): void => {
        // Told before the next request goes out, which settling sends.
        if (sent) this.#write(target, { method: '$/cancel', params: { id } });
        settle();
        reject(new HelperError('CANCELLED', `${method}: cancelled`));
      };
      const pending: Pending = {
        method,
        resolve: (result) => {
          settle();
          resolve(result);
        },
        reject: (error) => {
          settle();
          reject(error);
        },
        onProgress: options.onProgress,
        inputMayCrash: options.inputMayCrash ?? false,
      };
      const fail = (): void =>
        reject(new HelperError('TIMEOUT', `${method}: no answer within ${timeoutMs} ms`));
      const stop = (): void => {
        // An unresponsive helper is stopped; the next request starts a new one. It is killed
        // before the request gives up its turn, so that the requests waiting are not sent to
        // it but to the next one. The request fails once the process has ended (or after a
        // bound), so that the caller does not touch files the helper may still hold open
        // (Windows refuses to remove them).
        this.#log(`${method} got no answer in time; stopping the helper`);
        const stopped = target;
        this.#kill(stopped);
        settle();
        void settled(stopped.exited, EXIT_WAIT_MS).then(fail);
      };
      const onTimeout = (): void => {
        // The handshake and shutdown have nothing to cancel: a helper that does not answer
        // them is stopped at once.
        if (!inTurn) {
          stop();
          return;
        }
        // Otherwise the helper is asked to stop the request first: it answers promptly
        // (CANCELLED, or the result if it was just done) and keeps running for the next one.
        signal?.removeEventListener('abort', onAbort);
        this.#log(`${method} timed out; cancelling it`);
        this.#write(target, { method: '$/cancel', params: { id } });
        pending.resolve = () => {
          settle();
          fail();
        };
        pending.reject = pending.resolve;
        pending.onProgress = undefined;
        timer = setTimeout(stop, this.#options.cancelGraceMs ?? DEFAULT_CANCEL_GRACE_MS);
      };
      const send = (): void => {
        sent = true;
        timer = setTimeout(onTimeout, timeoutMs);
        this.#write(target, { id, method, params } as HelperRequest);
      };
      const redispatch = (): void => {
        target.pending.delete(id);
        this.#ensureRunning().then(
          (next) => {
            if (done) return; // cancelled meanwhile
            target = next;
            next.pending.set(id, pending);
            this.#enqueue(next, { id, send, redispatch });
          },
          (error: unknown) => {
            if (done) return;
            pending.reject(
              error instanceof HelperError
                ? error
                : new HelperError('UNAVAILABLE', `${method}: ${String(error)}`),
            );
          },
        );
      };
      running.pending.set(id, pending);
      signal?.addEventListener('abort', onAbort, { once: true });
      if (inTurn) this.#enqueue(running, { id, send, redispatch });
      else send();
    });
  }
}
