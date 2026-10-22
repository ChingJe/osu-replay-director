/**
 * The song preview of the detail panel: the selected difficulty's audio, from its preview time
 * (40 % into the song when the beatmap sets none, as osu! does), at the music volume, for about
 * ten seconds and then faded out. Streamed straight from `ord://` (which serves ranges), not
 * decoded whole. Selecting a difficulty of the same song keeps it playing; another song takes
 * over while it plays.
 */

import type { VolumeSettings } from '../audio/volume.ts';
import { volumeGain } from '../audio/volume.ts';

/** How long a preview plays before it fades out, ms. */
export const PREVIEW_MS = 10_000;
const FADE_MS = 1_000;
const FADE_STEP_MS = 50;

export interface PreviewOptions {
  /** The volumes now (master × music applies). */
  volume(): VolumeSettings;
  /** The preview started or stopped. */
  onChange(playing: boolean): void;
  onError(error: unknown): void;
}

export class PreviewPlayer {
  private readonly options: PreviewOptions;
  private audio: HTMLAudioElement | null = null;
  private url: string | null = null;
  private timers: number[] = [];

  constructor(options: PreviewOptions) {
    this.options = options;
  }

  get playing(): boolean {
    return this.audio !== null;
  }

  /** Starts the preview of `url`, or stops it when it is the one playing. */
  toggle(url: string, previewTime: number): void {
    if (this.audio !== null && this.url === url) this.stop();
    else this.play(url, previewTime);
  }

  /** The selection changed: a preview that plays switches to its song (or goes on). */
  follow(url: string | null, previewTime: number): void {
    if (this.audio === null || url === this.url) return;
    if (url === null) this.stop();
    else this.play(url, previewTime);
  }

  /** Applies a volume change to the preview that plays. */
  updateVolume(): void {
    if (this.audio !== null) this.audio.volume = this.gain();
  }

  stop(): void {
    for (const timer of this.timers) window.clearTimeout(timer);
    this.timers = [];
    const audio = this.audio;
    this.audio = null;
    this.url = null;
    if (audio !== null) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      this.options.onChange(false);
    }
  }

  private gain(): number {
    const volume = this.options.volume();
    return volumeGain(volume.master) * volumeGain(volume.music);
  }

  private play(url: string, previewTime: number): void {
    this.stop();
    const audio = new Audio();
    audio.preload = 'auto';
    audio.volume = this.gain();
    this.audio = audio;
    this.url = url;
    audio.addEventListener(
      'loadedmetadata',
      () => {
        const start =
          previewTime >= 0
            ? previewTime / 1000
            : Number.isFinite(audio.duration)
              ? audio.duration * 0.4
              : 0;
        audio.currentTime = Math.min(start, Math.max(0, (audio.duration || start) - 1));
        audio.play().catch((error: unknown) => {
          if (this.audio === audio) {
            this.stop();
            this.options.onError(error);
          }
        });
      },
      { once: true },
    );
    audio.addEventListener('error', () => {
      if (this.audio === audio) this.stop();
    });
    audio.addEventListener('ended', () => {
      if (this.audio === audio) this.stop();
    });
    audio.src = url;
    this.options.onChange(true);
    this.timers.push(window.setTimeout(() => this.fadeOut(audio), PREVIEW_MS - FADE_MS));
  }

  private fadeOut(audio: HTMLAudioElement): void {
    const from = audio.volume;
    const steps = FADE_MS / FADE_STEP_MS;
    for (let step = 1; step <= steps; step++) {
      this.timers.push(
        window.setTimeout(() => {
          if (this.audio !== audio) return;
          if (step === steps) this.stop();
          else audio.volume = from * (1 - step / steps);
        }, step * FADE_STEP_MS),
      );
    }
  }
}
