import type { OrdBridge } from '@ord/core';

/** State of the playback on screen, as the test build's hook reports it (see `play/test-hook.ts`). */
interface OrdPlaybackSnapshot {
  readonly status: 'idle' | 'running' | 'paused' | 'completed';
  /** Whether the clock runs. */
  readonly playing: boolean;
  /** Beatmap time in ms. */
  readonly time: number;
  /** The span of the timeline. */
  readonly range: { readonly start: number; readonly end: number };
  readonly objectCount: number;
  /** Objects that have their final judgement. */
  readonly judged: number;
  readonly counts: {
    readonly count300: number;
    readonly count100: number;
    readonly count50: number;
    readonly countMiss: number;
  };
  readonly combo: number;
  readonly maxCombo: number;
  readonly score: number;
  readonly accuracy: number;
  /** Playback speed, 1 = normal. */
  readonly speed: number;
}

declare global {
  interface Window {
    /** Provided by the desktop app's preload script; missing in a plain browser. */
    ord?: OrdBridge;
    /** Only in builds made with `ORD_TEST_HOOKS=1`: read-only state for the end-to-end tests. */
    __ordTest?: { playback(): OrdPlaybackSnapshot | null };
  }
}
