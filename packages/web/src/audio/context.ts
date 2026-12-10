/**
 * The slice of the Web Audio API the audio modules use, as structural types.
 * A real `AudioContext` satisfies {@link AudioContextLike}; unit tests pass a
 * fake. Nothing here touches globals.
 */

interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  /** Removes the automation scheduled at `time` and after (an unfinished ramp too). */
  cancelScheduledValues(time: number): unknown;
}

export interface AudioNodeLike {
  // Method syntax on purpose: parameters are compared bivariantly, so the
  // overloaded `connect` of the real nodes is assignable.
  connect(destination: AudioNodeLike): unknown;
  disconnect(): void;
}

export interface AudioBufferLike {
  /** Length in seconds. */
  readonly duration: number;
  /** Length in sample frames. */
  readonly length: number;
  readonly sampleRate: number;
  readonly numberOfChannels: number;
  /** The samples of one channel; writing to the array changes the buffer. */
  getChannelData(channel: number): Float32Array;
}

export interface AudioBufferSourceLike extends AudioNodeLike {
  buffer: AudioBufferLike | null;
  loop: boolean;
  readonly playbackRate: AudioParamLike;
  onended: ((this: never, event: never) => unknown) | null;
  /** @param when Context time in seconds. @param offset Position in the buffer in seconds. */
  start(when?: number, offset?: number): void;
  stop(when?: number): void;
}

export interface GainNodeLike extends AudioNodeLike {
  readonly gain: AudioParamLike;
}

export interface AudioContextLike {
  /** Seconds since the context started; frozen while the context is suspended. */
  readonly currentTime: number;
  /** `'running'` when audio is being processed. Treated as running when absent. */
  readonly state?: string;
  readonly destination: AudioNodeLike;
  createBuffer(numberOfChannels: number, length: number, sampleRate: number): AudioBufferLike;
  createBufferSource(): AudioBufferSourceLike;
  createGain(): GainNodeLike;
  decodeAudioData(data: ArrayBuffer): Promise<AudioBufferLike>;
}

/** Fetches a URL as bytes; rejects on network errors and non-2xx responses. */
export type FetchBytes = (url: string) => Promise<ArrayBuffer>;

/** Clamps a volume to 0..1; NaN becomes 0. */
export function clampVolume(volume: number): number {
  if (!(volume > 0)) return 0;
  return Math.min(1, volume);
}
