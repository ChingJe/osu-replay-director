import type {
  AudioBufferLike,
  AudioBufferSourceLike,
  AudioContextLike,
  AudioNodeLike,
  GainNodeLike,
} from '../src/audio/context.ts';

class FakeNode implements AudioNodeLike {
  readonly outputs: AudioNodeLike[] = [];
  connect(destination: AudioNodeLike): void {
    this.outputs.push(destination);
  }
  disconnect(): void {
    this.outputs.length = 0;
  }
}

export class FakeGain extends FakeNode implements GainNodeLike {
  /** Scheduled changes of the gain, in call order. */
  readonly automation: { type: 'set' | 'ramp' | 'cancel'; value: number; time: number }[] = [];
  readonly gain = {
    value: 1,
    setValueAtTime: (value: number, time: number): void => {
      this.automation.push({ type: 'set', value, time });
    },
    linearRampToValueAtTime: (value: number, time: number): void => {
      this.automation.push({ type: 'ramp', value, time });
    },
    /** Recorded with a value of 0; what was scheduled before stays in the list. */
    cancelScheduledValues: (time: number): void => {
      this.automation.push({ type: 'cancel', value: 0, time });
    },
  };
}

export class FakeSource extends FakeNode implements AudioBufferSourceLike {
  buffer: AudioBufferLike | null = null;
  loop = false;
  readonly playbackRate = { value: 1 };
  onended: ((this: never, event: never) => unknown) | null = null;
  /** Arguments of `start()`, null until started. */
  started: { when: number; offset: number } | null = null;
  stopped = false;
  /** The `when` of `stop()`; undefined for "now". */
  stoppedAt: number | undefined = undefined;

  start(when = 0, offset = 0): void {
    if (this.started) throw new Error('start() called twice');
    this.started = { when, offset };
  }
  stop(when?: number): void {
    if (!this.started) throw new Error('stop() before start()');
    this.stopped = true;
    this.stoppedAt = when;
  }
  /** Simulates the natural end of playback. */
  finish(): void {
    (this.onended as (() => void) | null)?.();
  }
}

export interface FakeBuffer extends AudioBufferLike {
  readonly bytes: number;
}

/**
 * A fake `AudioContext` driven by a manual clock. `perf` is the
 * `performance.now()` stand-in (ms); `currentTime` follows it, optionally in
 * steps of `quantum` seconds like a real context.
 */
export class FakeContext implements AudioContextLike {
  perf = 5000;
  /** Performance time (ms) at which the context time was 0. */
  origin = 1000;
  /** Step of `currentTime` in seconds; 0 = continuous. */
  quantum = 0;
  state = 'running';
  /** When set, `currentTime` is this value (a suspended or stalled context). */
  frozenAt: number | null = null;

  readonly destination = new FakeNode();
  readonly sources: FakeSource[] = [];
  readonly gains: FakeGain[] = [];
  decodeCalls = 0;
  /** Duration given to decoded buffers, in seconds. */
  decodedDuration = 1;
  /** Optional per-file duration by byte length, overriding `decodedDuration`. */
  decodedDurationOf: ((byteLength: number) => number) | null = null;

  readonly now = (): number => this.perf;

  get trueTime(): number {
    return (this.perf - this.origin) / 1000;
  }

  get currentTime(): number {
    if (this.frozenAt !== null) return this.frozenAt;
    const time = this.trueTime;
    return this.quantum > 0 ? Math.floor(time / this.quantum + 1e-9) * this.quantum : time;
  }

  advance(ms: number): void {
    this.perf += ms;
  }

  createBufferSource(): FakeSource {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  }

  createGain(): FakeGain {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }

  decodeAudioData(data: ArrayBuffer): Promise<FakeBuffer> {
    this.decodeCalls++;
    if (new Uint8Array(data)[0] === 0xff) return Promise.reject(new Error('undecodable'));
    const duration = this.decodedDurationOf?.(data.byteLength) ?? this.decodedDuration;
    return Promise.resolve({ duration, bytes: data.byteLength });
  }

  /** Sources that were started and not stopped. */
  get activeSources(): FakeSource[] {
    return this.sources.filter((source) => source.started !== null && !source.stopped);
  }
}

export function buffer(durationSeconds: number): AudioBufferLike {
  return { duration: durationSeconds };
}
