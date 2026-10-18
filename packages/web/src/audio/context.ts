/**
 * The slice of the Web Audio API the audio modules use, as structural types.
 * A real `AudioContext` satisfies {@link AudioContextLike}; unit tests pass a
 * fake. Nothing here touches globals.
 */

interface AudioParamLike {
  value: number;
  /**
   * Scheduled changes, at context times in seconds. Optional so that a plain
   * `{ value }` still is a param; a real `AudioParam` has them.
   */
  setValueAtTime?(value: number, time: number): unknown;
  linearRampToValueAtTime?(value: number, time: number): unknown;
  /** Drops the changes scheduled at or after `time`. */
  cancelScheduledValues?(time: number): unknown;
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
  createBufferSource(): AudioBufferSourceLike;
  createGain(): GainNodeLike;
  decodeAudioData(data: ArrayBuffer): Promise<AudioBufferLike>;
}

/** Fetches a URL as bytes; rejects on network errors and non-2xx responses. */
export type FetchBytes = (url: string) => Promise<ArrayBuffer>;

export const fetchBytes: FetchBytes = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response.arrayBuffer();
};

/** Clamps a volume to 0..1; NaN becomes 0. */
export function clampVolume(volume: number): number {
  if (!(volume > 0)) return 0;
  return volume > 1 ? 1 : volume;
}
