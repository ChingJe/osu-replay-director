/** The clock of the osu! API key animation. The manual site runs it too: it imports only the drawing. */

import {
  KEY_STEPS_LENGTH_MS,
  KEY_STEP_CAPTIONS,
  KEY_STEP_MS,
  keyStepStillMs,
} from './api-key-steps.ts';

export interface KeyStepsState {
  readonly timeMs: number;
  readonly playing: boolean;
}

/** Playing from the start; with reduced motion, the first step as a still picture. */
export function keyStepsStart(): KeyStepsState {
  return matchMedia('(prefers-reduced-motion: reduce)').matches
    ? { timeMs: keyStepStillMs(0), playing: false }
    : { timeMs: 0, playing: true };
}

/** The line of text under the picture. */
export function keyStepCaption(step: number): string {
  return `${step + 1}. ${KEY_STEP_CAPTIONS[step]}`;
}

/** The name of the button that goes to `step`. */
export function keyStepLabel(step: number): string {
  return `Step ${step + 1}: ${KEY_STEP_CAPTIONS[step]}`;
}

/** Runs the time while it plays, the page is visible and `inUse` says so, until `signal` ends it. */
export class KeyStepsPlayer {
  #state: KeyStepsState;
  #frame: number | null = null;
  /** The time of the last frame; null before the first one after a stop. */
  #last: number | null = null;
  readonly #changed: (state: KeyStepsState) => void;
  readonly #inUse: () => boolean;
  readonly #signal: AbortSignal;

  constructor(
    start: KeyStepsState,
    changed: (state: KeyStepsState) => void,
    signal: AbortSignal,
    inUse: () => boolean = () => true,
  ) {
    this.#state = start;
    this.#changed = changed;
    this.#signal = signal;
    this.#inUse = inUse;
    document.addEventListener('visibilitychange', () => this.#run(), { signal });
    signal.addEventListener('abort', () => this.#stop());
    this.#run();
  }

  toggle(): void {
    this.#set({ ...this.#state, playing: !this.#state.playing });
  }

  /** Goes to `step`: to its start while playing, to its still picture while paused. */
  show(step: number): void {
    const { playing } = this.#state;
    this.#set({ timeMs: playing ? step * KEY_STEP_MS : keyStepStillMs(step), playing });
  }

  #set(state: KeyStepsState): void {
    this.#state = state;
    this.#run();
    this.#changed(state);
  }

  #stop(): void {
    if (this.#frame !== null) cancelAnimationFrame(this.#frame);
    this.#frame = null;
    this.#last = null;
  }

  #run(): void {
    if (!this.#state.playing || document.hidden || this.#signal.aborted) this.#stop();
    else this.#frame ??= requestAnimationFrame(this.#tick);
  }

  readonly #tick = (now: number): void => {
    this.#frame = null;
    if (!this.#inUse()) return;
    const passed = this.#last === null ? 0 : now - this.#last;
    this.#last = now;
    const timeMs = (this.#state.timeMs + passed) % KEY_STEPS_LENGTH_MS;
    this.#set({ timeMs, playing: true });
  };
}
