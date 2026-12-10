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
  readonly gain = {
    value: 1,
    /** The automation set on the gain, in order. */
    events: [] as { kind: 'set' | 'ramp'; value: number; time: number }[],
    /** The times `cancelScheduledValues` was called with, in order. */
    cancels: [] as number[],
    cancelScheduledValues(time: number): void {
      this.cancels.push(time);
      this.events = this.events.filter((event) => event.time < time);
    },
    setValueAtTime(value: number, time: number): void {
      this.events.push({ kind: 'set', value, time });
    },
    linearRampToValueAtTime(value: number, time: number): void {
      this.events.push({ kind: 'ramp', value, time });
    },
  };
}

export class FakeSource extends FakeNode implements AudioBufferSourceLike {
  buffer: AudioBufferLike | null = null;
  loop = false;
  readonly playbackRate = {
    value: 1,
    setValueAtTime(): void {},
    linearRampToValueAtTime(): void {},
    cancelScheduledValues(): void {},
  };
  onended: ((this: never, event: never) => unknown) | null = null;
  /** Arguments of `start()`, null until started. */
  started: { when: number; offset: number } | null = null;
  stopped = false;
  /** The context time `stop` was asked for; undefined for at once. */
  stopAt: number | undefined = undefined;

  start(when = 0, offset = 0): void {
    if (this.started) throw new Error('start() called twice');
    this.started = { when, offset };
  }
  stop(when?: number): void {
    if (!this.started) throw new Error('stop() before start()');
    this.stopped = true;
    this.stopAt = when;
  }
  /** Simulates the natural end of playback. */
  finish(): void {
    (this.onended as (() => void) | null)?.();
  }
}

/**
 * An audio buffer with real sample arrays, allocated (as silence) when a
 * channel is first read.
 */
export class FakeBuffer implements AudioBufferLike {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  /** Size of the file it was decoded from; 0 when it was not decoded. */
  readonly bytes: number;
  private readonly data: (Float32Array | undefined)[];

  constructor(numberOfChannels: number, length: number, sampleRate: number, bytes = 0) {
    this.numberOfChannels = numberOfChannels;
    this.length = Math.round(length);
    this.sampleRate = sampleRate;
    this.bytes = bytes;
    this.data = Array.from({ length: numberOfChannels }, () => undefined);
  }

  get duration(): number {
    return this.length / this.sampleRate;
  }

  getChannelData(channel: number): Float32Array {
    if (channel < 0 || channel >= this.numberOfChannels) throw new RangeError('channel');
    this.data[channel] ??= new Float32Array(this.length);
    return this.data[channel];
  }
}

/** Sample rate of the fake buffers made from a duration. */
export const FAKE_SAMPLE_RATE = 8000;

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

  createBuffer(numberOfChannels: number, length: number, sampleRate: number): FakeBuffer {
    return new FakeBuffer(numberOfChannels, length, sampleRate);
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
    return Promise.resolve(
      new FakeBuffer(1, duration * FAKE_SAMPLE_RATE, FAKE_SAMPLE_RATE, data.byteLength),
    );
  }

  /** How often `resume()` and `suspend()` were called. */
  resumeCalls = 0;
  suspendCalls = 0;
  /** When set, `resume()` fails and the context stays as it is (the device is gone). */
  resumeFails = false;
  /** When set, `resume()` never settles (a device that does not answer); `answerResume()` settles it. */
  resumeHangs = false;
  private hungResume: (() => void) | null = null;
  private readonly stateListeners = new Set<() => void>();

  /** Like a real context, carries the request out later, after the requests before it. */
  resume(): Promise<void> {
    this.resumeCalls++;
    if (this.resumeHangs) {
      return new Promise((resolve) => {
        this.hungResume = () => {
          this.setState('running');
          resolve();
        };
      });
    }
    return Promise.resolve().then(() => {
      if (this.resumeFails) throw new Error('The audio device is not available.');
      this.setState('running');
    });
  }

  /** Carries out a resume that hung, late. */
  answerResume(): void {
    this.hungResume?.();
    this.hungResume = null;
  }

  suspend(): Promise<void> {
    this.suspendCalls++;
    return Promise.resolve().then(() => this.setState('suspended'));
  }

  addEventListener(type: 'statechange', listener: () => void): void {
    if (type === 'statechange') this.stateListeners.add(listener);
  }

  /**
   * Changes the state now and dispatches `statechange` (as the system stopping the audio
   * device does). The context time stands still while the context is not running and goes
   * on from there when it runs again.
   */
  setState(state: string): void {
    if (state === this.state) return;
    if (this.state === 'running') {
      this.frozenAt ??= this.currentTime;
    } else if (state === 'running' && this.frozenAt !== null) {
      this.origin = this.perf - this.frozenAt * 1000;
      this.frozenAt = null;
    }
    this.state = state;
    for (const listener of this.stateListeners) listener();
  }

  /** Sources that were started and not stopped. */
  get activeSources(): FakeSource[] {
    return this.sources.filter((source) => source.started !== null && !source.stopped);
  }
}

/** A silent mono buffer of the given length. */
export function buffer(durationSeconds: number): FakeBuffer {
  return new FakeBuffer(1, durationSeconds * FAKE_SAMPLE_RATE, FAKE_SAMPLE_RATE);
}
