/**
 * Waiting for the built-in encoder without waiting forever. A hardware encoder whose driver is at
 * fault can accept frames and never output anything or report an error, so every wait for it
 * (for room in its queue, for a flush) ends with an {@link EncoderStalledError} when it gives no
 * output for {@link ENCODER_STALL_MS}, and so does an encoder that takes frames in without ever
 * outputting while more than {@link BACKLOG_FRAMES} of them wait. The only sign of life is
 * output (a chunk coming out): a frame leaving the encoder's queue is not, since a driver can
 * drop what it takes. The encoder tells the watch of each output with `touch`.
 */

import { IpcCallError } from '../../ipc.ts';
import { testEncoderStallMs } from '../test-hook.ts';

/**
 * How long an encoder may go without output, while it is waited for or holds a backlog, before it
 * is called stalled, ms. A stalled hardware encoder never errors, so without this the export waits
 * for ever; a working one, even a slow software one, outputs a chunk long before this.
 */
export const ENCODER_STALL_MS = 10_000;

/**
 * How many frames may be given to the video encoder without one coming out before the quiet
 * time starts counting even when nobody waits for it (a driver that takes frames and drops them
 * would otherwise be found only at the end, after everything was drawn). More than any real
 * encoder holds back, so slow drawing with an encoder that delays its output is never a stall.
 */
export const BACKLOG_FRAMES = 16;

/** How often `onWait` is called during a wait, ms. */
const WAIT_TICK_MS = 1000;

/**
 * A quiet period that fires later than this past its time did not really pass: the computer was
 * suspended, or the page frozen, and the encoder had no time to answer. The period then starts
 * over, ms.
 */
const LATE_FIRE_MS = 5000;

/** The quiet time in use: {@link ENCODER_STALL_MS}, shortened in a test build that asks for it. */
function stallMs(): number {
  return (__ORD_TEST_HOOKS__ ? testEncoderStallMs() : null) ?? ENCODER_STALL_MS;
}

/** The built-in encoder gave no output for {@link ENCODER_STALL_MS}. */
export class EncoderStalledError extends IpcCallError {
  /** Whether the encoder that stalled was allowed to be the graphics card's. */
  readonly hardware: boolean;
  /** How long the encoder had been quiet, ms. */
  readonly timeoutMs: number;

  constructor(hardware: boolean, timeoutMs: number) {
    super(
      'ENCODER_UNAVAILABLE',
      hardware
        ? 'The hardware video encoder stopped responding.'
        : `The built-in encoder produced nothing for ${Math.round(timeoutMs / 1000)} seconds. ` +
            'Choose FFmpeg in Settings → Video export instead.',
    );
    this.name = 'EncoderStalledError';
    this.hardware = hardware;
    this.timeoutMs = timeoutMs;
  }
}

/** A quiet period of `ms` that starts over when it fires late (see {@link LATE_FIRE_MS}). */
class QuietTimer {
  readonly #ms: number;
  readonly #fire: () => void;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #startedAt = 0;
  #running = false;

  constructor(ms: number, fire: () => void) {
    this.#ms = ms;
    this.#fire = fire;
  }

  get running(): boolean {
    return this.#running;
  }

  /** Starts the period over. */
  start(): void {
    clearTimeout(this.#timer);
    this.#running = true;
    this.#startedAt = Date.now();
    this.#timer = setTimeout(() => {
      if (Date.now() - this.#startedAt > this.#ms + LATE_FIRE_MS) this.start();
      else {
        this.#running = false;
        this.#fire();
      }
    }, this.#ms);
  }

  stop(): void {
    clearTimeout(this.#timer);
    this.#running = false;
  }
}

export interface EncoderWatchOptions {
  /** Called about once a second while something waits (so the export can report progress and see a cancel). */
  onWait?: () => void;
  /**
   * Called when frames were given to the video encoder, more than {@link BACKLOG_FRAMES} of them
   * wait for output, and none came for the quiet time. `hardware`: whether the encoder may be the
   * graphics card's.
   */
  onBacklogStall?: (error: EncoderStalledError) => void;
  /** Whether the video encoder may be the graphics card's (what `onBacklogStall` says). */
  hardware?: boolean;
}

export class EncoderWatch {
  readonly #onWait: (() => void) | undefined;
  /** The waits' timers, started over at each output. */
  readonly #restarts = new Set<() => void>();
  /** The waits that end at the next output (or wake). */
  readonly #signs = new Set<() => void>();
  readonly #backlog: QuietTimer;

  constructor(options: EncoderWatchOptions = {}) {
    this.#onWait = options.onWait;
    const hardware = options.hardware ?? false;
    this.#backlog = new QuietTimer(stallMs(), () =>
      options.onBacklogStall?.(new EncoderStalledError(hardware, stallMs())),
    );
  }

  /** The encoder output a chunk: the one sign of life. Every wait looks again, its time started over. */
  touch(): void {
    for (const restart of [...this.#restarts]) restart();
    if (this.#backlog.running) this.#backlog.start();
    this.wake();
  }

  /** Ends the waits for a sign without counting one (the export was cancelled or failed: they look again). */
  wake(): void {
    const signs = [...this.#signs];
    this.#signs.clear();
    for (const sign of signs) sign();
  }

  /**
   * `waiting` frames were given to the video encoder and have not come out. From
   * {@link BACKLOG_FRAMES} on, the quiet time counts even when nobody waits; below it, it does not.
   */
  backlog(waiting: number): void {
    if (waiting < BACKLOG_FRAMES) this.#backlog.stop();
    else if (!this.#backlog.running) this.#backlog.start();
  }

  /** Stops watching (the encoder is closed). */
  stop(): void {
    this.#backlog.stop();
  }

  /**
   * Resolves at the next output (or wake); rejects with {@link EncoderStalledError} when none
   * comes in time. `hardware`: whether what is waited for may be the graphics card's encoder.
   */
  nextSign(hardware: boolean): Promise<void> {
    return this.guard(
      new Promise<void>((resolve) => {
        this.#signs.add(resolve);
      }),
      hardware,
    );
  }

  /**
   * `work`, unless the encoder gives no output for the time while it is waited for: then
   * {@link EncoderStalledError}. `hardware`: whether what is waited for may be the graphics
   * card's encoder (the audio's never is).
   */
  guard<T>(work: Promise<T>, hardware: boolean): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const quiet = new QuietTimer(stallMs(), () =>
        end(() => reject(new EncoderStalledError(hardware, stallMs()))),
      );
      const restart = (): void => quiet.start();
      const tick = this.#onWait ? setInterval(this.#onWait, WAIT_TICK_MS) : undefined;
      const end = (settle: () => void): void => {
        quiet.stop();
        clearInterval(tick);
        this.#restarts.delete(restart);
        settle();
      };
      this.#restarts.add(restart);
      quiet.start();
      work.then(
        (value) => end(() => resolve(value)),
        (error: unknown) => end(() => reject(error)),
      );
    });
  }
}
