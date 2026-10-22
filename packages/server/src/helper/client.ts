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
  /** The process ended (or was ended) before it answered. */
  | 'EXITED'
  /** No answer in time; the process was stopped. */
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
  /** Default time a request may take, in milliseconds (30 s). */
  timeoutMs?: number;
  /** Time `lazer.readIndex` may take (180 s). */
  readIndexTimeoutMs?: number;
  /** Time `pp.difficulty` and `pp.play` may take (120 s): long beatmaps, many snapshots. */
  ppTimeoutMs?: number;
  /**
   * Time each item of `pp.stars` and `pp.scores` adds to `timeoutMs` (2 s), so a batch may take
   * longer the more items it has. Typical items take tens of milliseconds; the helper fails a
   * single item that takes over a minute on its own.
   */
  ppItemTimeoutMs?: number;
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
  exited: Promise<void>;
  /** Set when the client itself ends the process, so the exit is not counted as a crash. */
  stopping: boolean;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_READ_INDEX_TIMEOUT_MS = 180_000;
const DEFAULT_PP_TIMEOUT_MS = 120_000;
const DEFAULT_PP_ITEM_TIMEOUT_MS = 2_000;
const DEFAULT_SHUTDOWN_GRACE_MS = 2_000;
const DEFAULT_MAX_RESTARTS = 3;
const DEFAULT_RESTART_WINDOW_MS = 5 * 60_000;
/** How long to wait for a killed process to end. */
const EXIT_WAIT_MS = 5_000;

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
    options: HelperRequestOptions = {},
  ): Promise<HelperMethods['pp.difficulty']['result']> {
    return this.request('pp.difficulty', params, {
      ...options,
      timeoutMs: options.timeoutMs ?? this.#options.ppTimeoutMs ?? DEFAULT_PP_TIMEOUT_MS,
    });
  }

  /** pp over time of one play (see `pp.play`). */
  ppPlay(
    params: HelperMethods['pp.play']['params'],
    options: HelperRequestOptions = {},
  ): Promise<HelperMethods['pp.play']['result']> {
    return this.request('pp.play', params, {
      ...options,
      timeoutMs: options.timeoutMs ?? this.#options.ppTimeoutMs ?? DEFAULT_PP_TIMEOUT_MS,
    });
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
      running.child.kill('SIGKILL');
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
      child.kill('SIGKILL');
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
    const running: Running = { child, pending: new Map(), exited, stopping: false };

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
    child.on('close', (code, signal) =>
      onEnd(signal ? `ended by ${signal}` : `exited with ${code}`),
    );
    return running;
  }

  #onExit(running: Running, description: string): void {
    if (this.#running === running) this.#running = null;
    const pending = [...running.pending.values()];
    const inputMayCrash = pending.some((request) => request.inputMayCrash);
    for (const request of pending) {
      request.reject(new HelperError('EXITED', `The helper ${description} before answering`));
    }
    running.pending.clear();
    if (running.stopping) return;
    this.#log(`The helper ${description}`);
    if (inputMayCrash) return;
    const now = this.#now();
    const window = this.#options.restartWindowMs ?? DEFAULT_RESTART_WINDOW_MS;
    this.#crashes = [...this.#crashes.filter((time) => now - time < window), now];
    if (this.#crashes.length > (this.#options.maxRestarts ?? DEFAULT_MAX_RESTARTS)) {
      this.#giveUp('crashed', 'The helper crashed too often; it stays off until the next rescan');
    }
  }

  #receive(running: Running, line: string): void {
    if (line.trim() === '') return;
    const message = parseHelperMessage(line);
    if (message === null) {
      // A helper that writes something else is broken: stop it rather than guess.
      this.#log(`The helper wrote an invalid message: ${line.slice(0, 200)}`);
      running.child.kill('SIGKILL');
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

  #send(
    running: Running,
    method: HelperMethod,
    params: object,
    options: HelperRequestOptions,
  ): Promise<unknown> {
    const id = this.#nextId++;
    const timeoutMs = options.timeoutMs ?? this.#options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const { signal } = options;
    return new Promise<unknown>((resolve, reject) => {
      if (signal?.aborted) {
        reject(new HelperError('CANCELLED', `${method}: cancelled`));
        return;
      }
      let timer: NodeJS.Timeout | undefined;
      const settle = (): void => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        running.pending.delete(id);
      };
      const onAbort = (): void => {
        settle();
        this.#write(running, { method: '$/cancel', params: { id } });
        reject(new HelperError('CANCELLED', `${method}: cancelled`));
      };
      running.pending.set(id, {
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
      });
      timer = setTimeout(() => {
        settle();
        // An unresponsive helper is stopped; the next request starts a new one. The request
        // fails once the process has ended (or after a bound), so that the caller does not
        // touch files the helper may still hold open (Windows refuses to remove them).
        this.#log(`${method} timed out; stopping the helper`);
        running.child.kill('SIGKILL');
        void settled(running.exited, EXIT_WAIT_MS).then(() =>
          reject(new HelperError('TIMEOUT', `${method}: no answer within ${timeoutMs} ms`)),
        );
      }, timeoutMs);
      signal?.addEventListener('abort', onAbort, { once: true });
      this.#write(running, { id, method, params } as HelperRequest);
    });
  }
}
