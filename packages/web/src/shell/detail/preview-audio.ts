/**
 * The song preview of the library screen: the selected difficulty's audio, from its preview time
 * (40 % into the song when the beatmap sets none, as osu! does), at master x music volume.
 * Streamed straight from `ord://` (which serves ranges), not decoded whole.
 *
 * While the preview is switched on, selecting a beatmap plays it, and it goes on until another
 * song is selected or the switch is turned off: each round fades in, plays, fades out, rests a
 * moment and starts again from the preview time (`PLAY_MS`, `FADE_IN_MS`, `FADE_OUT_MS`,
 * `GAP_MS`). Selecting another difficulty of the same song keeps it going.
 */

import type { VolumeSettings } from '../../audio/volume.ts';
import { volumeGain } from '../../audio/volume.ts';

/** How long one round of a preview sounds, fades included, ms. */
export const PLAY_MS = 10_000;
/** The fade-in at the start of a round, ms. */
export const FADE_IN_MS = 800;
/** The fade-out at the end of a round, ms. */
export const FADE_OUT_MS = 1_500;
/** The silence between two rounds, ms. */
export const GAP_MS = 700;
/**
 * How long the selection must rest on a song before its preview starts, ms: going through the
 * list with a key held opens no stream for each song passed.
 */
export const SETTLE_MS = 150;
/** How often the volume follows the round's curve, ms. */
const TICK_MS = 50;

/** Where in its round a preview is. */
export type PreviewPhase = 'loading' | 'fade-in' | 'playing' | 'fade-out' | 'gap';

/** The phase `elapsed` ms into a round (the first `PLAY_MS` sound, then `GAP_MS` of silence). */
export function phaseAt(elapsed: number): Exclude<PreviewPhase, 'loading'> {
  if (elapsed >= PLAY_MS) return 'gap';
  if (elapsed >= PLAY_MS - FADE_OUT_MS) return 'fade-out';
  if (elapsed < FADE_IN_MS) return 'fade-in';
  return 'playing';
}

/** The share (0..1) of the volume a preview sounds at `elapsed` ms into its round. */
export function levelAt(elapsed: number): number {
  switch (phaseAt(elapsed)) {
    case 'fade-in':
      return Math.max(0, elapsed) / FADE_IN_MS;
    case 'fade-out':
      return (PLAY_MS - elapsed) / FADE_OUT_MS;
    case 'playing':
      return 1;
    case 'gap':
      return 0;
  }
}

/** What the player needs of an audio stream; `htmlPreviewAudio` is the page's. */
export interface PreviewAudio {
  /** 0..1. */
  volume: number;
  /** Seconds. */
  currentTime: number;
  /** Seconds; NaN until known. */
  readonly duration: number;
  /** Starts loading `url`; `ready` is called once the duration is known, `failed` on an error. */
  open(url: string, handlers: { ready(): void; failed(): void }): void;
  play(): Promise<void>;
  pause(): void;
  /** Lets the stream go (it keeps no file open). */
  close(): void;
}

/** A stream of the page's audio element. */
export function htmlPreviewAudio(): PreviewAudio {
  const audio = new Audio();
  audio.preload = 'auto';
  return {
    get volume() {
      return audio.volume;
    },
    set volume(value: number) {
      audio.volume = value;
    },
    get currentTime() {
      return audio.currentTime;
    },
    set currentTime(value: number) {
      audio.currentTime = value;
    },
    get duration() {
      return audio.duration;
    },
    open(url, handlers) {
      audio.addEventListener('loadedmetadata', handlers.ready, { once: true });
      audio.addEventListener('error', handlers.failed, { once: true });
      audio.src = url;
    },
    play: () => audio.play(),
    pause: () => audio.pause(),
    close() {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    },
  };
}

/** What a preview is doing. */
export interface PreviewStatus {
  readonly phase: PreviewPhase;
  /** The round, from 1. */
  readonly round: number;
}

export interface PreviewOptions {
  /** The volumes now (master x music applies). */
  volume(): VolumeSettings;
  /** The preview started, moved to another phase or round, or stopped (null). */
  onChange(status: PreviewStatus | null): void;
  /** Makes the stream of a preview; the page's audio element by default. */
  createAudio?: () => PreviewAudio;
  /** The clock, ms; `performance.now` by default. */
  now?: () => number;
}

/** The preview that plays. */
interface Run {
  readonly url: string;
  readonly audio: PreviewAudio;
  readonly previewTime: number;
  /** Where each round starts, seconds; known once the audio's length is. */
  startAt: number;
  round: number;
  phase: PreviewPhase;
  /** When the current round's sound began (ms on the clock); null until it plays. */
  roundStart: number | null;
  timer: number;
}

export class PreviewPlayer {
  private readonly options: PreviewOptions;
  private readonly now: () => number;
  private run: Run | null = null;
  private enabled = false;
  /** The song whose stream failed: not tried again until another is selected. */
  private failedUrl: string | null = null;
  /** The song waiting for the selection to rest on it. */
  private waiting: { url: string; timer: number } | null = null;

  constructor(options: PreviewOptions) {
    this.options = options;
    this.now = options.now ?? (() => performance.now());
  }

  /** Switches the preview on or off; off stops the one that plays. `follow` starts it on. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      // Off and on again tries a song that failed once more.
      this.failedUrl = null;
      this.stop();
    }
  }

  /**
   * The selection is on the song at `url` (null for none): with the preview on, it plays once the
   * selection has rested on it (`SETTLE_MS`) unless it already does, and goes on without a gap
   * when the song is the one that plays; otherwise nothing plays.
   */
  follow(url: string | null, previewTime: number): void {
    if (url === null || !this.enabled) {
      this.stop();
      return;
    }
    if (this.run?.url === url) {
      this.cancelWaiting();
      return;
    }
    if (this.failedUrl === url) return;
    this.failedUrl = null;
    if (this.waiting?.url === url) return;
    // Another song: the one that played is let go now, the new one starts once the selection rests.
    this.stop();
    const timer = window.setTimeout(() => {
      this.waiting = null;
      this.start(url, previewTime);
    }, SETTLE_MS);
    this.waiting = { url, timer };
  }

  stop(): void {
    this.cancelWaiting();
    const run = this.run;
    if (run === null) return;
    this.run = null;
    window.clearInterval(run.timer);
    run.audio.close();
    this.options.onChange(null);
  }

  private cancelWaiting(): void {
    if (this.waiting === null) return;
    window.clearTimeout(this.waiting.timer);
    this.waiting = null;
  }

  private start(url: string, previewTime: number): void {
    this.stop();
    const audio = (this.options.createAudio ?? htmlPreviewAudio)();
    audio.volume = 0;
    const run: Run = {
      url,
      audio,
      previewTime,
      startAt: 0,
      round: 1,
      phase: 'loading',
      roundStart: null,
      timer: window.setInterval(() => this.tick(run), TICK_MS),
    };
    this.run = run;
    audio.open(url, {
      ready: () => {
        if (this.run !== run) return;
        run.startAt = startOf(run);
        this.begin(run);
      },
      failed: () => {
        if (this.run !== run) return;
        this.fail(run);
      },
    });
    this.options.onChange({ phase: run.phase, round: run.round });
  }

  /** Starts the round `run` is in: from the preview time, silent, fading in once it plays. */
  private begin(run: Run): void {
    run.roundStart = null;
    run.phase = 'fade-in';
    this.options.onChange({ phase: run.phase, round: run.round });
    run.audio.volume = 0;
    run.audio.currentTime = run.startAt;
    run.audio.play().then(
      () => {
        if (this.run === run) run.roundStart = this.now();
      },
      () => {
        if (this.run === run) this.fail(run);
      },
    );
  }

  private tick(run: Run): void {
    if (this.run !== run || run.roundStart === null) return;
    const elapsed = this.now() - run.roundStart;
    if (elapsed >= PLAY_MS + GAP_MS) {
      run.round += 1;
      this.begin(run);
      return;
    }
    const phase = phaseAt(elapsed);
    if (phase === 'gap' && run.phase !== 'gap') run.audio.pause();
    run.audio.volume = this.gain() * levelAt(elapsed);
    if (phase !== run.phase) {
      run.phase = phase;
      this.options.onChange({ phase, round: run.round });
    }
  }

  private fail(run: Run): void {
    this.failedUrl = run.url;
    this.stop();
  }

  private gain(): number {
    const volume = this.options.volume();
    return volumeGain(volume.master) * volumeGain(volume.music);
  }
}

/** Where a preview starts, seconds: the preview time, or 40 % in when the beatmap sets none. */
function startOf(run: Run): number {
  const { duration } = run.audio;
  const start =
    run.previewTime >= 0 ? run.previewTime / 1000 : Number.isFinite(duration) ? duration * 0.4 : 0;
  return Math.min(start, Math.max(0, (duration || start) - 1));
}
