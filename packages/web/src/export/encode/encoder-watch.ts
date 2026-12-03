/**
 * Waiting for the built-in encoder without waiting forever. A hardware encoder whose driver is at
 * fault can accept frames and never output anything or report an error, so every wait for it
 * (for room in its queue, for a flush) ends with an {@link EncoderStalledError} when it shows no
 * sign of life for {@link ENCODER_STALL_MS}. A sign of life is a frame leaving the queue or a
 * chunk coming out; the encoder tells the watch with `touch`.
 */

import { IpcCallError } from '../../ipc.ts';

/**
 * How long a wait for the encoder may go without any sign of life before it is called stalled,
 * ms. A stalled hardware encoder never errors, so without this the export waits for ever; a
 * working one, even a slow software one, outputs a chunk long before this.
 */
export const ENCODER_STALL_MS = 10_000;

/** How often `onWait` is called during a wait, ms. */
const WAIT_TICK_MS = 1000;

/** The built-in encoder gave no sign of life for {@link ENCODER_STALL_MS}. */
export class EncoderStalledError extends IpcCallError {
  /** Whether the encoder that stalled was allowed to be the graphics card's. */
  readonly hardware: boolean;

  constructor(hardware: boolean, timeoutMs: number) {
    super(
      'ENCODER_UNAVAILABLE',
      hardware
        ? 'The hardware video encoder stopped responding.'
        : `The built-in video encoder produced nothing for ${Math.round(timeoutMs / 1000)} seconds. ` +
            'Choose FFmpeg in Settings → Video export instead.',
    );
    this.name = 'EncoderStalledError';
    this.hardware = hardware;
  }
}

export interface EncoderWatchOptions {
  /** Called about once a second while something waits (so the export can report progress and see a cancel). */
  onWait?: () => void;
  /** Overrides {@link ENCODER_STALL_MS} (tests). */
  timeoutMs?: number;
}

export class EncoderWatch {
  readonly #onWait: (() => void) | undefined;
  readonly #timeoutMs: number;
  /** The waits' timers, started over at each sign of life. */
  readonly #restarts = new Set<() => void>();
  /** The waits that end at the next sign of life. */
  readonly #signs = new Set<() => void>();

  constructor(options: EncoderWatchOptions) {
    this.#onWait = options.onWait;
    this.#timeoutMs = options.timeoutMs ?? ENCODER_STALL_MS;
  }

  /** The encoder showed a sign of life (or the export was stopped: the waits look again). */
  touch(): void {
    for (const restart of [...this.#restarts]) restart();
    const signs = [...this.#signs];
    this.#signs.clear();
    for (const sign of signs) sign();
  }

  /**
   * Resolves at the next sign of life; rejects with {@link EncoderStalledError} when none comes in
   * time. `hardware`: whether what is waited for may be the graphics card's encoder.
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
   * `work`, unless the encoder shows no sign of life for the time while it is waited for: then
   * {@link EncoderStalledError}. `hardware`: whether what is waited for may be the graphics
   * card's encoder (the audio's never is).
   */
  guard<T>(work: Promise<T>, hardware: boolean): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let stall: ReturnType<typeof setTimeout> | undefined;
      const start = (): void => {
        clearTimeout(stall);
        stall = setTimeout(
          () => end(() => reject(new EncoderStalledError(hardware, this.#timeoutMs))),
          this.#timeoutMs,
        );
      };
      const tick = this.#onWait ? setInterval(this.#onWait, WAIT_TICK_MS) : undefined;
      const end = (settle: () => void): void => {
        clearTimeout(stall);
        clearInterval(tick);
        this.#restarts.delete(start);
        settle();
      };
      this.#restarts.add(start);
      start();
      work.then(
        (value) => end(() => resolve(value)),
        (error: unknown) => end(() => reject(error)),
      );
    });
  }
}
