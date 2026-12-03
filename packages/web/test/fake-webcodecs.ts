/**
 * Stand-ins for the WebCodecs classes, for the built-in encoder's tests in Node: the encoders
 * "encode" each input into a small chunk whose bytes name it, asynchronously, and can hold their
 * queue to test back-pressure.
 */

import type { WebCodecsApi } from '../src/export/encode/webcodecs-encoder.ts';

export class FakeEncodedVideoChunk {
  readonly type: 'key' | 'delta';
  readonly timestamp: number;
  readonly duration: number | null;
  readonly #data: Uint8Array;

  constructor(init: {
    type: 'key' | 'delta';
    timestamp: number;
    duration?: number;
    data: Uint8Array;
  }) {
    this.type = init.type;
    this.timestamp = init.timestamp;
    this.duration = init.duration ?? null;
    this.#data = init.data;
  }

  get byteLength(): number {
    return this.#data.byteLength;
  }

  copyTo(destination: Uint8Array): void {
    destination.set(this.#data);
  }
}

export class FakeEncodedAudioChunk extends FakeEncodedVideoChunk {}

export class FakeVideoFrame {
  readonly source: unknown;
  readonly timestamp: number;
  readonly duration: number | null;
  closed = false;

  constructor(source: unknown, init: { timestamp: number; duration?: number }) {
    this.source = source;
    this.timestamp = init.timestamp;
    this.duration = init.duration ?? null;
  }

  close(): void {
    this.closed = true;
  }
}

export class FakeAudioData {
  readonly init: AudioDataInit;
  closed = false;

  constructor(init: AudioDataInit) {
    this.init = init;
  }

  get timestamp(): number {
    return this.init.timestamp;
  }

  get numberOfFrames(): number {
    return this.init.numberOfFrames;
  }

  close(): void {
    this.closed = true;
  }
}

/** A fake AVCDecoderConfigurationRecord / OpusHead: only its size matters to the muxer. */
const VIDEO_DESCRIPTION = new Uint8Array([1, 100, 0, 42, 255, 225, 0, 0, 1, 0, 0]);
const OPUS_HEAD = new Uint8Array([
  ...[0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64], // "OpusHead"
  1, // version
  2, // channels
  ...[0x38, 0x01], // pre-skip 312
  ...[0x80, 0xbb, 0, 0], // 48000 Hz
  ...[0, 0], // gain
  0, // mapping family
]);

interface EncoderInit<Chunk, Metadata> {
  output: (chunk: Chunk, metadata?: Metadata) => void;
  error: (error: DOMException) => void;
}

class FakeEncoder<Input extends { timestamp: number }, Chunk, Metadata> extends EventTarget {
  state: CodecState = 'unconfigured';
  encodeQueueSize = 0;
  config: unknown = null;
  /** Inputs handed to `encode`, with its options. */
  readonly inputs: { timestamp: number; duration: number | null; options: unknown }[] = [];
  /** While true, queued inputs wait for `release`. */
  hold = false;
  /**
   * While true the encoder is stalled like a driver at fault: it takes inputs, and neither
   * outputs anything, nor dequeues, nor fails, nor finishes a flush.
   */
  stalled = false;
  /** While true the encoder takes inputs off its queue (dequeues) and drops them: it never outputs. */
  swallow = false;
  readonly #init: EncoderInit<Chunk, Metadata>;
  readonly #queue: Input[] = [];
  #first = true;
  readonly #makeChunk: (input: Input, first: boolean) => [Chunk, Metadata | undefined];

  constructor(
    init: EncoderInit<Chunk, Metadata>,
    makeChunk: (input: Input, first: boolean) => [Chunk, Metadata | undefined],
  ) {
    super();
    this.#init = init;
    this.#makeChunk = makeChunk;
  }

  configure(config: unknown): void {
    this.config = config;
    this.state = 'configured';
  }

  encode(input: Input, options?: unknown): void {
    if (this.state !== 'configured') throw new Error(`encode() while ${this.state}`);
    const duration = (input as { duration?: number | null }).duration ?? null;
    this.inputs.push({ timestamp: input.timestamp, duration, options });
    this.#queue.push(input);
    this.encodeQueueSize++;
    if (!this.hold && !this.stalled) setTimeout(() => this.release(), 0);
  }

  /** Encodes what is queued. */
  release(): void {
    if (this.stalled) return;
    while (this.#queue.length > 0 && this.state === 'configured') {
      const input = this.#queue.shift() as Input;
      this.encodeQueueSize--;
      this.dispatchEvent(new Event('dequeue'));
      if (this.swallow) continue;
      const [chunk, metadata] = this.#makeChunk(input, this.#first);
      this.#first = false;
      this.#init.output(chunk, metadata);
    }
  }

  async flush(): Promise<void> {
    // Never answers, as a stalled encoder's flush.
    if (this.stalled) await new Promise<void>(() => {});
    this.release();
    if (this.state === 'closed') throw new Error('flush() after close()');
  }

  close(): void {
    this.state = 'closed';
  }

  /** Fails the encoder as a real one does (the error callback, then closed). */
  break(message: string): void {
    this.state = 'closed';
    this.#init.error(new DOMException(message, 'EncodingError'));
  }
}

export class FakeVideoEncoder extends FakeEncoder<
  FakeVideoFrame,
  FakeEncodedVideoChunk,
  EncodedVideoChunkMetadata
> {
  static supported = true;
  static readonly instances: FakeVideoEncoder[] = [];
  /** Decides, from the configuration, that an encoder stalls (a hardware encoder of a bad driver). */
  static stallPolicy: ((config: VideoEncoderConfig) => boolean) | null = null;
  /** Decides that an encoder takes frames and drops them without output (queue shrinking, nothing out). */
  static swallowPolicy: ((config: VideoEncoderConfig) => boolean) | null = null;
  /** The `hardwareAcceleration` of each encoder configured, in order. */
  static readonly accelerations: (string | undefined)[] = [];

  static async isConfigSupported(config: VideoEncoderConfig): Promise<VideoEncoderSupport> {
    return { supported: FakeVideoEncoder.supported, config };
  }

  constructor(init: EncoderInit<FakeEncodedVideoChunk, EncodedVideoChunkMetadata>) {
    super(init, (frame, first) => {
      const keyFrame = (
        this.inputs.find((input) => input.timestamp === frame.timestamp)?.options as
          VideoEncoderEncodeOptions | undefined
      )?.keyFrame;
      const chunk = new FakeEncodedVideoChunk({
        type: first || keyFrame ? 'key' : 'delta',
        timestamp: frame.timestamp,
        ...(frame.duration !== null ? { duration: frame.duration } : {}),
        data: new TextEncoder().encode(`frame@${frame.timestamp}`),
      });
      const config = this.config as VideoEncoderConfig;
      return [
        chunk,
        first
          ? { decoderConfig: { codec: config.codec, description: VIDEO_DESCRIPTION } }
          : undefined,
      ];
    });
    FakeVideoEncoder.instances.push(this);
  }

  override configure(config: unknown): void {
    super.configure(config);
    FakeVideoEncoder.accelerations.push((config as VideoEncoderConfig).hardwareAcceleration);
    if (FakeVideoEncoder.stallPolicy?.(config as VideoEncoderConfig)) this.stalled = true;
    if (FakeVideoEncoder.swallowPolicy?.(config as VideoEncoderConfig)) this.swallow = true;
  }
}

export class FakeAudioEncoder extends FakeEncoder<
  FakeAudioData,
  FakeEncodedAudioChunk,
  EncodedAudioChunkMetadata
> {
  static supported = true;
  static readonly instances: FakeAudioEncoder[] = [];

  static async isConfigSupported(config: AudioEncoderConfig): Promise<AudioEncoderSupport> {
    return { supported: FakeAudioEncoder.supported, config };
  }

  constructor(init: EncoderInit<FakeEncodedAudioChunk, EncodedAudioChunkMetadata>) {
    super(init, (data, first) => {
      const chunk = new FakeEncodedAudioChunk({
        type: 'key',
        timestamp: data.timestamp,
        duration: Math.round((data.numberOfFrames * 1_000_000) / 48_000),
        data: new TextEncoder().encode(`audio@${data.timestamp}`),
      });
      return [
        chunk,
        first
          ? {
              decoderConfig: {
                codec: 'opus',
                sampleRate: 48_000,
                numberOfChannels: 2,
                description: OPUS_HEAD,
              },
            }
          : undefined,
      ];
    });
    FakeAudioEncoder.instances.push(this);
  }
}

/** The fake classes as the encoder takes them; resets what the previous test left. */
export function fakeWebCodecs(): WebCodecsApi {
  FakeVideoEncoder.supported = true;
  FakeAudioEncoder.supported = true;
  FakeVideoEncoder.instances.length = 0;
  FakeVideoEncoder.accelerations.length = 0;
  FakeVideoEncoder.stallPolicy = null;
  FakeVideoEncoder.swallowPolicy = null;
  FakeAudioEncoder.instances.length = 0;
  return {
    VideoEncoder: FakeVideoEncoder as unknown as typeof VideoEncoder,
    AudioEncoder: FakeAudioEncoder as unknown as typeof AudioEncoder,
    VideoFrame: FakeVideoFrame as unknown as typeof VideoFrame,
    AudioData: FakeAudioData as unknown as typeof AudioData,
  };
}
