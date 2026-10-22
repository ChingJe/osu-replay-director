import type { AudioContextLike } from './context.ts';

/**
 * A request to the context not carried out within this many ms is taken as
 * done (failed, if the context is not as asked): the device may never answer,
 * and the user must then hear that the output stopped rather than see the
 * playback stand still. Starting a device can take seconds (after the system
 * slept, when a Bluetooth device connects); one that starts later still is
 * simply running at the next play.
 */
export const REQUEST_TIMEOUT_MS = 5000;

/** What the output needs of the context, beyond what the players use. */
export interface ControllableContextLike extends AudioContextLike {
  readonly state: string;
  resume(): Promise<void>;
  suspend(): Promise<void>;
  // Method syntax on purpose: the overloads of the real context are assignable.
  addEventListener(type: 'statechange', listener: () => void): void;
}

/**
 * Keeps the page's audio context running while something plays, and says
 * when it stops by itself.
 *
 * The context's clock is the game clock, and it only advances while the
 * context runs. The context can stop without the page asking (the system
 * takes the audio device away, a device sleeps or is unplugged), and starting
 * it again needs a user gesture in some browsers, so every play command asks
 * for it to run (`ensureRunning`).
 *
 * Requests are remembered: `state` changes only after a request has been
 * carried out, so a resume asked for right after a suspend must be sent even
 * though the context still reads as running. Whatever was asked last wins.
 */
export class AudioOutput<C extends ControllableContextLike = ControllableContextLike> {
  readonly context: C;
  /** What was asked for last. */
  private wanted: 'running' | 'suspended' = 'running';
  /** Requests sent to the context and not yet carried out. */
  private pending = 0;
  /** The clock was seen standing still while the context read as running: see `markStalled`. */
  private stalled = false;
  private readonly stopListeners = new Set<() => void>();

  constructor(context: C) {
    this.context = context;
    // Changes while requests are under way are their doing; they are judged once all are done.
    context.addEventListener('statechange', () => {
      if (this.pending === 0) this.check();
    });
  }

  /** Whether the context runs (and its clock advances). */
  get running(): boolean {
    return this.context.state === 'running';
  }

  /**
   * Asks for the context to run. Call it from the user's gesture (a click, a
   * key) where there is one: some browsers only let a context start then.
   */
  ensureRunning(): void {
    const suspending = this.wanted === 'suspended';
    this.wanted = 'running';
    if (this.stalled) {
      // It reads as running, so only stopping it first makes the device start again.
      this.stalled = false;
      this.send(this.context.suspend());
      this.send(this.context.resume());
      return;
    }
    if (suspending || this.pending > 0 || !this.running) this.send(this.context.resume());
  }

  /**
   * The context's clock stands still although it reads as running (the device stopped
   * answering): the next `ensureRunning` stops and starts it again instead of trusting its
   * state.
   */
  markStalled(): void {
    this.stalled = true;
  }

  /** Stops the context (nothing plays): its thread stops running for nothing. */
  suspend(): void {
    this.wanted = 'suspended';
    this.send(this.context.suspend());
  }

  /**
   * Calls `listener` whenever the context stops although it was asked to
   * run, or does not start when asked, until `signal` aborts.
   */
  onStopped(listener: () => void, signal: AbortSignal): void {
    if (signal.aborted) return;
    this.stopListeners.add(listener);
    signal.addEventListener('abort', () => this.stopListeners.delete(listener), { once: true });
  }

  private send(request: Promise<void>): void {
    this.pending++;
    let settled = false;
    const done = (): void => {
      // A request that settles after its timeout was already counted as done.
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      this.pending--;
      if (this.pending === 0) this.check();
    };
    const timeout = setTimeout(done, REQUEST_TIMEOUT_MS);
    request.then(done, done);
  }

  /** Tells the listeners when the context is not running although it should. */
  private check(): void {
    if (this.wanted !== 'running' || this.running) return;
    for (const listener of [...this.stopListeners]) listener();
  }
}
